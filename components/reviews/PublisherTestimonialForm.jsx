'use client';

import { useEffect, useState } from 'react';
import { Star } from 'lucide-react';

export default function PublisherTestimonialForm({ user }) {
  const [rating, setRating] = useState(0);
  const [reviewText, setReviewText] = useState('');
  const [hasSubmitted, setHasSubmitted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    let active = true;

    async function loadTestimonial() {
      if (!user) {
        setLoading(false);
        return;
      }

      try {
        const response = await fetch('/api/reviews?type=publisher-testimonial', {
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
        });
        const data = await response.json();
        if (!response.ok || !data.success) {
          throw new Error(data.error || 'Unable to load your publisher review.');
        }

        const ownTestimonial = data.reviews.find((review) => review.isOwnReview);
        if (active && ownTestimonial) {
          setRating(ownTestimonial.rating);
          setReviewText(ownTestimonial.reviewText);
          setHasSubmitted(true);
        }
      } catch (loadError) {
        console.error('Unable to load publisher review:', loadError);
        if (active) setError(loadError.message || 'Unable to load your publisher review.');
      } finally {
        if (active) setLoading(false);
      }
    }

    loadTestimonial();
    return () => {
      active = false;
    };
  }, [user]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');
    setNotice('');

    if (!user) {
      setError('Sign in with a publisher account to leave a review.');
      return;
    }
    if (rating < 1 || reviewText.trim().length < 10) {
      setError('Choose a rating and write at least 10 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch('/api/reviews', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await user.getIdToken()}`,
        },
        body: JSON.stringify({
          type: 'publisher_testimonial',
          rating,
          reviewText,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.error || 'Unable to submit your publisher review.');
      }
      setHasSubmitted(true);
      setNotice('Your review is now visible on the publisher landing page.');
    } catch (submitError) {
      console.error('Unable to submit publisher review:', submitError);
      setError(submitError.message || 'Unable to submit your publisher review.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section aria-labelledby="publisher-testimonial-form" className="pb-6">
      <h2 id="publisher-testimonial-form" className="mb-2 text-2xl font-bold text-slate-800">
        Review Press Pass
      </h2>
      <p className="mb-5 text-slate-600">
        Share your experience with other publishers. Your review appears on the publisher landing page.
      </p>

      {loading ? (
        <p className="text-slate-600">Loading your review...</p>
      ) : (
        <form onSubmit={handleSubmit} className="max-w-2xl rounded-xl bg-slate-50 p-5">
          <label className="mb-2 block font-semibold text-slate-800" htmlFor="publisher-testimonial-rating">
            Your rating
          </label>
          <div
            id="publisher-testimonial-rating"
            className="mb-4 flex gap-1"
            role="group"
            aria-label="Select a rating"
          >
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
                  <Star className={value <= rating ? 'fill-yellow-400 text-yellow-400' : 'text-slate-300'} />
                </button>
              );
            })}
          </div>
          <label htmlFor="publisher-testimonial-text" className="mb-2 block font-semibold text-slate-800">
            Your review
          </label>
          <textarea
            id="publisher-testimonial-text"
            value={reviewText}
            onChange={(event) => setReviewText(event.target.value)}
            maxLength={1000}
            minLength={10}
            rows={4}
            required
            className="mb-3 w-full rounded-md border border-slate-300 bg-white p-3 text-slate-900 focus:border-blue-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={submitting || loading}
            className="rounded-full bg-[#329ae1] px-5 py-2 font-semibold text-white transition hover:bg-[#287dbf] disabled:opacity-60"
          >
            {submitting ? 'Saving...' : hasSubmitted ? 'Update review' : 'Submit review'}
          </button>
        </form>
      )}
      {notice && <p role="status" className="mt-3 text-sm text-green-700">{notice}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </section>
  );
}
