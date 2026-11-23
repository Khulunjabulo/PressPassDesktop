// app/api/news-sources/route.js — Optimized + cached version
//
// Same response shape and sorting as before: { success, newsources }.
// What changed:
//   - 60s in-memory cache, with one shared in-flight refresh (1000 visitors = 1 refresh, not 1000)
//   - CDN cache headers so Vercel can serve most requests without running this function
//   - if Firestore fails, stale data (up to 10 min old) is served instead of an error
//   - error responses no longer include internal error text
import { NextResponse } from 'next/server';
import { getFirestoreDb } from '@/lib/firebase-admin.js';

export const runtime = 'nodejs';

const CACHE_TTL_MS = 60 * 1000;
const STALE_MAX_MS = 10 * 60 * 1000;

let cache = { newsources: null, fetchedAt: 0 };
let inflight = null;

// ── Image resolver ───────────────────────────────────────────────────────────
function resolveImageUrl(data) {
  const candidates = [
    data.featuredImageUrl,
    data.imageUrl,
    data.image,
    data.featuredImage,
  ];
  for (const c of candidates) {
    if (!c) continue;
    if (typeof c === 'string' && c.startsWith('data:')) continue;
    if (typeof c === 'string' && c.startsWith('http')) return c;
  }
  if (typeof data.content === 'string') {
    const m = data.content.match(/https?:\/\/[^\s"'<>]+\.(?:jpg|jpeg|png|gif|webp|svg)/i);
    if (m) return m[0];
  }
  return null;
}

// ── Strip HTML tags (server-safe, no DOM) ───────────────────────────────────
function stripHtml(html) {
  if (typeof html !== 'string' || !html) return '';
  return html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

// ── Time-ago formatter ───────────────────────────────────────────────────────
function formatTimeAgo(date) {
  try {
    const diff = Math.floor((Date.now() - date) / 1000);
    if (diff < 60)       return 'Just now';
    if (diff < 3600)     return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400)    return `${Math.floor(diff / 3600)}h ago`;
    if (diff < 2592000)  return `${Math.floor(diff / 86400)}d ago`;
    if (diff < 31536000) return `${Math.floor(diff / 2592000)}mo ago`;
    return `${Math.floor(diff / 31536000)}y ago`;
  } catch {
    return 'Recently';
  }
}

// ── Build the full list from Firestore (the expensive part) ─────────────────
async function buildNewsSources() {
  const db = getFirestoreDb();

  // 1️⃣  Fetch all active publishers in ONE read
  const publishersSnap = await db
    .collection('publishers')
    .where('isActive', '==', true)
    .get();

  if (publishersSnap.empty) return [];

  // 2️⃣  For every publisher, fetch the latest 1 article in parallel.
  //     No status filter — articles may not have a 'status' field set.
  //     Try createdAt ordering first, fall back to updatedAt, then unordered.
  const failedPublishers = [];
  const publishers = await Promise.all(
    publishersSnap.docs.map(async (pubDoc) => {
      const pub = pubDoc.data();

      // Skip explicitly inactive publishers that slipped past the query
      if (pub.hasOwnProperty('isActive') && !pub.isActive) return null;

      let recentStory  = null;
      let articleCount = 0;
      let viewerCount  = Number.isFinite(pub.subscriberCount)
        ? Math.max(0, pub.subscriberCount)
        : null;
      let lastPosted   = 'Just registered';

      try {
        const favoritesSnapshot = await db
          .collection('publishers')
          .doc(pubDoc.id)
          .collection('subscribers')
          .count()
          .get();
        viewerCount = favoritesSnapshot.data().count ?? viewerCount;
      } catch (err) {
        console.warn(`[news-sources] viewer count failed for ${pubDoc.id}:`, err.message);
      }

      try {
        const articlesRef = db
          .collection('publishers')
          .doc(pubDoc.id)
          .collection('articles');

        // Get latest article — try createdAt, fall back to updatedAt, then plain limit
        const latestSnap = await articlesRef
          .orderBy('createdAt', 'desc')
          .limit(1)
          .get()
          .catch(() =>
            articlesRef
              .orderBy('updatedAt', 'desc')
              .limit(1)
              .get()
              .catch(() => articlesRef.limit(1).get())
          );

        // Count total articles (Admin SDK .count())
        const countSnap = await articlesRef
          .count()
          .get()
          .catch(() => null);

        if (countSnap && typeof countSnap.data === 'function') {
          articleCount = countSnap.data().count ?? latestSnap.size;
        } else {
          articleCount = latestSnap.size; // at least 0 or 1
        }

        // Build recentStory from the latest article doc
        if (!latestSnap.empty) {
          const doc      = latestSnap.docs[0];
          const data     = doc.data();
          const imageUrl = resolveImageUrl(data);

          // Prefer createdAt, fall back to updatedAt for the "last posted" label
          const articleDate =
            data.createdAt?.toDate ? data.createdAt.toDate() :
            data.updatedAt?.toDate ? data.updatedAt.toDate() :
            null;

          if (articleDate) lastPosted = formatTimeAgo(articleDate);

          const rawTitle   = stripHtml(typeof data.title === 'string' && data.title ? data.title : 'Untitled');
          const rawSummary = stripHtml(
            typeof data.summary === 'string' && data.summary
              ? data.summary
              : typeof data.metaDescription === 'string' && data.metaDescription
                ? data.metaDescription
                : typeof data.content === 'string' ? data.content : ''
          );

          recentStory = {
            id:          doc.id,
            title:       rawTitle,
            excerpt:     rawSummary.length > 150
                           ? rawSummary.substring(0, 150).trim() + '...'
                           : rawSummary || 'No preview available.',
            url:         `/news-reader/article/${doc.id}?publisherId=${pubDoc.id}`,
            imageUrl,
            category:    data.category || 'General',
            publishedAt: data.createdAt || data.updatedAt || null,
          };
        }
      } catch (err) {
        console.warn(`[news-sources] article fetch failed for ${pubDoc.id}:`, err.message);
        failedPublishers.push(pubDoc.id);
      }

      return {
        id:              pubDoc.id,
        name:            pub.companyName    || 'Unnamed Publisher',
        viewerCount,
        city:            pub.city           || '',
        logo:            pub.companyLogo    || null,
        industry:        pub.industry       || 'General',
        publicationType: pub.publicationType|| 'News',
        audienceType:    pub.audienceType   || 'General',
        website:         pub.companyWebsite || null,
        description:     pub.description   || '',
        articleCount,
        lastPosted,
        hasArticles: articleCount > 0,
        recentStory,
        createdAt: pub.createdAt || null,
        isActive:  pub.isActive !== undefined ? pub.isActive : true,
      };
    })
  );

  if (failedPublishers.length > 0) {
    throw new Error(`Article refresh failed for ${failedPublishers.length} publisher(s)`);
  }
  // 3️⃣  Remove nulls (inactive).
  //     Sort: publishers with articles first, ordered by most-recent article date desc.
  //     Publishers with no articles go last (they appear in Recommended, not the grid).
  return publishers
    .filter(Boolean)
    .sort((a, b) => {
      // No articles → always after publishers that have articles
      if (a.hasArticles && !b.hasArticles) return -1;
      if (!a.hasArticles && b.hasArticles)  return  1;

      // Both have articles → sort by most recent article date
      if (a.hasArticles && b.hasArticles) {
        const getDate = (pub) => {
          const p = pub.recentStory?.publishedAt;
          if (!p) return new Date(0);
          if (p.toDate) return p.toDate();
          if (typeof p === 'string') return new Date(p);
          return new Date(0);
        };
        return getDate(b) - getDate(a);
      }

      // Both have no articles → sort by publisher registration date
      const dA = a.createdAt?.toDate ? a.createdAt.toDate() : new Date(0);
      const dB = b.createdAt?.toDate ? b.createdAt.toDate() : new Date(0);
      return dB - dA;
    });
}

// ── Cache wrapper ────────────────────────────────────────────────────────────
async function getNewsSources() {
  const now = Date.now();
  if (cache.newsources && now - cache.fetchedAt < CACHE_TTL_MS) {
    return {
      newsources: cache.newsources,
      fallback: false,
      remainingMs: STALE_MAX_MS - (now - cache.fetchedAt),
    };
  }

  // Everyone who arrives during a refresh waits for the same single refresh
  if (!inflight) {
    inflight = buildNewsSources()
      .then((newsources) => {
        cache = { newsources, fetchedAt: Date.now() };
        return { newsources, fallback: false, remainingMs: STALE_MAX_MS };
      })
      .finally(() => {
        inflight = null;
      });
  }

  try {
    return await inflight;
  } catch (error) {
    const failedAt = Date.now();
    if (cache.newsources && failedAt - cache.fetchedAt < STALE_MAX_MS) {
      console.error('[news-sources] refresh failed, serving stale cache:', error.message);
      return {
        newsources: cache.newsources,
        fallback: true,
        remainingMs: STALE_MAX_MS - (failedAt - cache.fetchedAt),
      };
    }
    throw error;
  }
}

export async function GET() {
  try {
    const result = await getNewsSources();
    const remainingSeconds = Math.max(0, Math.ceil(result.remainingMs / 1000));
    const cdnFreshSeconds = Math.min(60, remainingSeconds);
    const staleReuseSeconds = Math.min(300, remainingSeconds);

    return NextResponse.json(
      { success: true, newsources: result.newsources },
      {
        headers: {
          'Cache-Control': result.fallback
            ? 'no-store'
            : `public, s-maxage=${cdnFreshSeconds}, stale-while-revalidate=${staleReuseSeconds}`,
        },
      }
    );
  } catch (error) {
    console.error('[news-sources] fatal error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to fetch news sources' },
      { status: 500 }
    );
  }
}