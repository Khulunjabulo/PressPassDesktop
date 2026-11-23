// app/api/articles/route.js
//
// Same response shape as before: { success, articles, count }.
// What changed:
//   - ONE collection-group query instead of (1 publishers read + 1 sequential query per publisher)
//   - publisher names fetched once with a field mask, only for publishers that have articles
//   - 60s in-memory cache + one shared in-flight refresh (1000 users = 1 Firestore refresh, not 1000)
//   - CDN cache headers so Vercel serves most requests without running this function at all
//   - optional ?publisherId=... and ?limit=... filters
//   - ?refresh=1 forces a fresh read (allowed at most once every 5s), e.g. right after publishing
import { NextResponse } from 'next/server';
import { getFirestoreDb } from '../../../lib/firebase-admin';

export const runtime = 'nodejs';

const CACHE_TTL_MS = 60 * 1000; // normal freshness
const REFRESH_MIN_AGE_MS = 5 * 1000; // ?refresh=1 can't bypass the cache more often than this
const STALE_MAX_MS = 10 * 60 * 1000; // if Firestore fails, serve data up to this old

let cache = { articles: null, fetchedAt: 0 };
let inflight = null;

function toIso(value) {
  return value && typeof value.toDate === 'function' ? value.toDate().toISOString() : value;
}

function getPublisherIdFromArticlePath(path) {
  const parts = path.split('/');
  if (
    parts.length !== 4 ||
    parts[0] !== 'publishers' ||
    !parts[1] ||
    parts[2] !== 'articles' ||
    !parts[3]
  ) {
    return null;
  }
  return parts[1];
}

async function loadArticles() {
  const db = getFirestoreDb();

  // Every document in any subcollection named "articles", then keep only the exact publisher article structure
  const snap = await db.collectionGroup('articles').get();
  const articleEntries = snap.docs
    .map((doc) => ({
      doc,
      publisherId: getPublisherIdFromArticlePath(doc.ref.path),
    }))
    .filter((entry) => entry.publisherId !== null);

  const publisherIds = [...new Set(articleEntries.map((entry) => entry.publisherId))];

  // Fetch each publisher's companyName once (field mask keeps the payload small)
  const publisherNames = new Map();
  for (let i = 0; i < publisherIds.length; i += 300) {
    const refs = publisherIds.slice(i, i + 300).map((id) => db.collection('publishers').doc(id));
    const docs = await db.getAll(...refs, { fieldMask: ['companyName'] });
    docs.forEach((d) => {
      if (d.exists) publisherNames.set(d.id, d.get('companyName') || 'Unknown Publisher');
    });
  }

  const articles = [];
  for (const { doc: articleDoc, publisherId } of articleEntries) {
    if (!publisherNames.has(publisherId)) continue; // article under a deleted publisher: skip, like before

    const data = articleDoc.data();
    const hasNonPublicStatus = data.status != null && data.status !== '' && data.status !== 'published';
    if (data.isDraft === true || data.isDraft === 'true' || hasNonPublicStatus) continue;
    const author = data.author || data.authorName || 'Unknown Author';

    articles.push({
      id: articleDoc.id,
      ...data,
      publisherId,
      publisherName: publisherNames.get(publisherId),
      author,
      authorName: author,
      createdAt: toIso(data.createdAt),
      updatedAt: toIso(data.updatedAt),
      views: parseInt(data.views) || 0,
      engagement: parseFloat(data.engagement) || 0,
      likes: parseInt(data.likes) || 0,
      comments: parseInt(data.comments) || 0,
      shares: parseInt(data.shares) || 0,
    });
  }

  // Newest first
  articles.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  return articles;
}

async function getArticles(maxAgeMs) {
  const now = Date.now();
  if (cache.articles && now - cache.fetchedAt < maxAgeMs) {
    return {
      articles: cache.articles,
      fallback: false,
      remainingMs: STALE_MAX_MS - (now - cache.fetchedAt),
    };
  }

  // Everyone who arrives during a refresh waits for the same single refresh
  if (!inflight) {
    inflight = loadArticles()
      .then((articles) => {
        cache = { articles, fetchedAt: Date.now() };
        return { articles, fallback: false, remainingMs: STALE_MAX_MS };
      })
      .finally(() => {
        inflight = null;
      });
  }

  try {
    return await inflight;
  } catch (error) {
    const failedAt = Date.now();
    if (cache.articles && failedAt - cache.fetchedAt < STALE_MAX_MS) {
      console.error('Articles refresh failed, serving stale cache:', error.message);
      return {
        articles: cache.articles,
        fallback: true,
        remainingMs: STALE_MAX_MS - (failedAt - cache.fetchedAt),
      };
    }
    throw error;
  }
}

export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    const refresh = searchParams.get('refresh') === '1';
    const publisherId = searchParams.get('publisherId');
    const limit = parseInt(searchParams.get('limit'), 10);

    const result = await getArticles(refresh ? REFRESH_MIN_AGE_MS : CACHE_TTL_MS);
    const all = result.articles;
    const remainingSeconds = Math.max(0, Math.ceil(result.remainingMs / 1000));
    const cdnFreshSeconds = Math.min(60, remainingSeconds);
    const staleReuseSeconds = Math.min(300, remainingSeconds);

    let articles = publisherId ? all.filter((a) => a.publisherId === publisherId) : all;
    const total = articles.length;
    if (limit > 0) articles = articles.slice(0, limit);

    return NextResponse.json(
      { success: true, articles, count: articles.length, total },
      {
        headers: {
          'Cache-Control': refresh || result.fallback
            ? 'no-store'
            : `public, s-maxage=${cdnFreshSeconds}, stale-while-revalidate=${staleReuseSeconds}`,
        },
      }
    );
  } catch (error) {
    console.error('Error fetching articles:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch articles' },
      { status: 500 }
    );
  }
}