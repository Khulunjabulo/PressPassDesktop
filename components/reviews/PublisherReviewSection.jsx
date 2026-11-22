'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { onAuthStateChanged } from 'firebase/auth';
import { Star } from 'lucide-react';
import { auth } from '@/Firebase/firebase';

export default function PublisherReviewSection({ publisherId }) {
  const [user, setUser] = useState(null);
  const [canReview, setCanReview] = useState(false);
  const [reviews, setReviews] = useState([]);
  const [hasReviewed, setHasReviewed] = useState(false);
  const [rating, setRating] = useState(0);
  const [reviewText, setReviewText] = useState('');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const loadReviews = useCallback(async () => {
    if (!publisherId) return;
    const headers = user
      ? { Authorization: `Bearer ${await user.getIdToken()}` }
      : {};
    const response = await fetch(`/api/reviews?publisherId=${encodeURIComponent(publisherId)}`, { headers });
    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Unable to load publication reviews.');
    }
    setReviews(data.reviews);
    setHasReviewed(data.reviews.some((review) => review.isOwnReview));
  }, [publisherId, user]);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      if (!active) return;
      setUser(currentUser);
      setCanReview(false);
      if (!currentUser) return;

      try {
        const response = await fetch('/api/user-profile', {
          headers: { Authorization: `Bearer ${await currentUser.getIdToken()}` },
        });
        if (response.status === 404) return;
        if (!response.ok) throw new Error('Unable to verify your reader account.');
        if (active) setCanReview(true);
      } catch (loadError) {
        console.error('Unable to verify reader account:', loadError);
        if (active) setError(loadError.message || 'Unable to verify your reader account. Please try again.');
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    loadReviews()
      .catch((loadError) => {
        console.error('Unable to load publication reviews:', loadError);
        if (active) setError(loadError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadReviews]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!user || !canReview) {
      setError('Sign in with a news-reader account to leave a review.');
      return;
    }
    if (rating < 1 || !reviewText.trim()) {
      setError('Choose a rating and enter your review.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const response = await fetch('/api/reviews', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await user.getIdToken()}`,
        },
        body: JSON.stringify({ publisherId, rating, reviewText }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Unable to submit your review.');
      }
      setRating(0);
      setReviewText('');
      await loadReviews();
    } catch (submitError) {
      console.error('Unable to submit publication review:', submitError);
      setError(submitError.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="mt-8 border-t-2 border-black pt-6" aria-labelledby="publication-reviews">
      <h2 id="publication-reviews" className="mb-5 text-2xl font-bold">Publication Reviews</h2>
      {loading ? (
        <p className="text-gray-600">Loading reviews...</p>
      ) : reviews.length ? (
        <div className="mb-8 grid gap-4 md:grid-cols-2">
          {reviews.map((review) => (
            <article key={review.id} className="rounded-lg border border-gray-200 bg-white p-4">
              <div className="mb-2 flex items-center gap-1" aria-label={`${review.rating} out of 5 stars`}>
                {Array.from({ length: 5 }, (_, index) => (
                  <Star
                    key={index}
                    size={18}
                    className={index < review.rating ? 'fill-yellow-400 text-yellow-400' : 'text-gray-300'}
                  />
                ))}
              </div>
              <p className="mb-3 text-gray-700">{review.reviewText}</p>
              <p className="text-sm font-medium text-gray-600">{review.userName}</p>
            </article>
          ))}
        </div>
      ) : (
        <p className="mb-6 text-gray-600">No reviews yet.</p>
      )}

      {user && canReview && !hasReviewed ? (
        <form onSubmit={handleSubmit} className="max-w-2xl rounded-lg bg-gray-50 p-4">
          <label className="mb-2 block font-semibold" htmlFor="publication-review-rating">
            Your rating
          </label>
          <div id="publication-review-rating" className="mb-4 flex gap-1" role="group" aria-label="Select a rating">
            {Array.from({ length: 5 }, (_, index) => {
              const value = index + 1;
              return (
                <button
                  key={value}
                  type="button"
                  aria-label={`${value} star${value === 1 ? '' : 's'}`}
                  aria-pressed={rating === value}
                  onClick={() => setRating(value)}
                >
                  <Star className={value <= rating ? 'fill-yellow-400 text-yellow-400' : 'text-gray-300'} />
                </button>
              );
            })}
          </div>
          <label htmlFor="publication-review-text" className="mb-2 block font-semibold">
            Your review
          </label>
          <textarea
            id="publication-review-text"
            value={reviewText}
            onChange={(event) => setReviewText(event.target.value)}
            maxLength={1000}
            rows={4}
            required
            className="mb-3 w-full rounded-md border border-gray-300 p-3"
          />
          <button
            type="submit"
            disabled={submitting}
            className="rounded-md bg-[#329ae1] px-5 py-2 font-medium text-white hover:bg-[#287dbf] disabled:opacity-60"
          >
            {submitting ? 'Submitting...' : 'Submit review'}
          </button>
        </form>
      ) : (
        <p className="text-gray-600">
          {user && hasReviewed ? 'Thank you for reviewing this publication.' : user ? 'Sign in with a news-reader account to leave a review.' : (
            <Link href="/signin?role=reader" className="text-[#287dbf] underline">
              Sign in as a news reader to leave a review
            </Link>
          )}
        </p>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}
