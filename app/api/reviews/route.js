// app/api/reviews/route.js
import { NextResponse } from 'next/server';
import { getFirestoreDb } from '../../../lib/firebase-admin';
import { authenticateRequest } from '@/lib/serverAuth';

function getPublisherDocumentId(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const id = value.trim();
  return id.startsWith('publisher_') ? id : `publisher_${id}`;
}

// GET all reviews (public)
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    if (searchParams.get('type') === 'publisher-testimonial') {
      const identity = await authenticateRequest(request, 'publisher');
      if (identity.response && ![401, 403].includes(identity.response.status)) {
        return identity.response;
      }
      const viewerId = identity.response ? null : identity.roleDocumentId;
      const db = getFirestoreDb();
      const testimonialsSnapshot = await db.collection('publisherTestimonials').get();
      const reviews = testimonialsSnapshot.docs.map((doc) => {
        const testimonial = doc.data();
        return {
          id: doc.id,
          isOwnReview: Boolean(viewerId && testimonial.publisherId === viewerId),
          publisherName: testimonial.publisherName || 'Publisher',
          publisherLogo: testimonial.publisherLogo || null,
          rating: testimonial.rating,
          reviewText: testimonial.reviewText,
          createdAt: testimonial.createdAt,
          updatedAt: testimonial.updatedAt,
        };
      });
      reviews.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const totalRating = reviews.reduce((sum, review) => sum + review.rating, 0);

      return NextResponse.json({
        success: true,
        reviews,
        totalReviews: reviews.length,
        averageRating: reviews.length ? Number((totalRating / reviews.length).toFixed(1)) : 0,
      });
    }

    const identity = await authenticateRequest(request, 'reader');
    if (identity.response && ![401, 403].includes(identity.response.status)) {
      return identity.response;
    }
    const viewerId = identity.response ? null : identity.roleDocumentId;
    const db = getFirestoreDb();
    const publisherId = new URL(request.url).searchParams.get('publisherId');
    let reviewsQuery = db.collection('reviews');
    let publisherDocumentId = null;
    if (publisherId) {
      publisherDocumentId = getPublisherDocumentId(publisherId);
      if (!publisherDocumentId) {
        return NextResponse.json({ success: false, error: 'Invalid publisher ID' }, { status: 400 });
      }
      reviewsQuery = reviewsQuery.where('publisherId', '==', publisherDocumentId);
    }
    const reviewsSnapshot = await reviewsQuery.get();
    const reviewDocuments = reviewsSnapshot.docs.filter((doc) => {
      const review = doc.data();
      const publisherAuthored = review.reviewerRole === 'publisher'
        || review.userRole === 'publisher'
        || review.role === 'publisher'
        || (typeof review.userId === 'string' && review.userId.startsWith('publisher_'));

      return !publisherAuthored
        && (publisherDocumentId
          ? review.publisherId === publisherDocumentId
          : !review.publisherId);
    });
    
    const reviews = reviewDocuments.map((doc) => {
      const review = doc.data();
      return {
        id: doc.id,
        isOwnReview: Boolean(viewerId && review.userId === viewerId),
        userName: review.userName || 'Reader',
        userProfilePicture: review.userProfilePicture || null,
        rating: review.rating,
        reviewText: review.reviewText,
        createdAt: review.createdAt,
        updatedAt: review.updatedAt,
      };
    });
    reviews.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const totalRating = reviews.reduce((sum, review) => sum + review.rating, 0);
    const averageRating = reviews.length > 0 ? (totalRating / reviews.length).toFixed(1) : 0;

    return NextResponse.json({
      success: true,
      reviews,
      totalReviews: reviews.length,
      averageRating: parseFloat(averageRating)
    });

  } catch (error) {
    console.error('Error getting reviews:', error);
    return NextResponse.json({
      success: false,
      error: error.message || 'Failed to get reviews'
    }, { status: 500 });
  }
}

// POST - Create new review (authenticated users only)
export async function POST(request) {
  try {
    const body = await request.json();
    if (body?.type === 'publisher_testimonial') {
      const identity = await authenticateRequest(request, 'publisher');
      if (identity.response) return identity.response;

      const parsedRating = Number(body.rating);
      const trimmedReviewText = typeof body.reviewText === 'string' ? body.reviewText.trim() : '';
      if (!Number.isInteger(parsedRating) || parsedRating < 1 || parsedRating > 5) {
        return NextResponse.json({ success: false, error: 'Rating must be between 1 and 5' }, { status: 400 });
      }
      if (trimmedReviewText.length < 10 || trimmedReviewText.length > 1000) {
        return NextResponse.json({
          success: false,
          error: 'Review must be between 10 and 1000 characters',
        }, { status: 400 });
      }

      const db = getFirestoreDb();
      const publisherId = identity.roleDocumentId;
      const testimonialRef = db.collection('publisherTestimonials').doc(publisherId);
      const existingTestimonial = await testimonialRef.get();
      const now = new Date().toISOString();
      const testimonial = {
        publisherId,
        publisherName: identity.profile.companyName || 'Publisher',
        publisherLogo: identity.profile.companyLogo || null,
        rating: parsedRating,
        reviewText: trimmedReviewText,
        createdAt: existingTestimonial.exists ? existingTestimonial.data().createdAt : now,
        updatedAt: now,
      };
      await testimonialRef.set(testimonial);

      return NextResponse.json({
        success: true,
        message: 'Publisher review submitted successfully',
        reviewId: testimonialRef.id,
        review: { id: testimonialRef.id, ...testimonial },
      }, { status: existingTestimonial.exists ? 200 : 201 });
    }

    const identity = await authenticateRequest(request, 'reader');
    if (identity.response) return identity.response;
    const { rating, reviewText, publisherId } = body;
    const parsedRating = Number(rating);
    const trimmedReviewText = typeof reviewText === 'string' ? reviewText.trim() : '';

    if (!Number.isInteger(parsedRating) || parsedRating < 1 || parsedRating > 5) {
      return NextResponse.json({
        success: false,
        error: 'Rating must be between 1 and 5'
      }, { status: 400 });
    }

    if (trimmedReviewText.length < 10 || trimmedReviewText.length > 1000) {
      return NextResponse.json({
        success: false,
        error: 'Review must be between 10 and 1000 characters'
      }, { status: 400 });
    }

    const db = getFirestoreDb();
    const readerUid = identity.roleDocumentId;
    const publisherDocumentId = publisherId ? getPublisherDocumentId(publisherId) : null;
    if (publisherId && !publisherDocumentId) {
      return NextResponse.json({ success: false, error: 'Invalid publisher ID' }, { status: 400 });
    }

    if (publisherDocumentId) {
      const publisherSnapshot = await db.collection('publishers').doc(publisherDocumentId).get();
      if (!publisherSnapshot.exists || publisherSnapshot.data().isActive === false) {
        return NextResponse.json({ success: false, error: 'Publication not found' }, { status: 404 });
      }
    }

    const existingReviewSnapshot = await db.collection('reviews')
      .where('userId', '==', readerUid)
      .get();
    const alreadyReviewed = existingReviewSnapshot.docs.some((doc) => {
      const existingPublisherId = doc.data().publisherId || null;
      return existingPublisherId === publisherDocumentId;
    });
    if (alreadyReviewed) {
      return NextResponse.json({
        success: false,
        error: 'You have already reviewed this publication.'
      }, { status: 400 });
    }

    const userData = identity.profile;
    const now = new Date().toISOString();
    const reviewData = {
      userId: readerUid,
      reviewerRole: 'reader',
      userName: `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || 'Anonymous User',
      userProfilePicture: userData.profilePicture || null,
      rating: parsedRating,
      reviewText: trimmedReviewText,
      ...(publisherDocumentId ? { publisherId: publisherDocumentId } : {}),
      createdAt: now,
      updatedAt: now
    };

    const reviewRef = await db.collection('reviews').add(reviewData);

    return NextResponse.json({
      success: true,
      message: 'Review submitted successfully',
      reviewId: reviewRef.id,
      review: {
        id: reviewRef.id,
        ...reviewData
      }
    }, { status: 201 });

  } catch (error) {
    console.error('Error creating review:', error);
    return NextResponse.json({
      success: false,
      error: error.message || 'Failed to create review'
    }, { status: 500 });
  }
}

// PUT - Update existing review (authenticated users only)
export async function PUT(request) {
  try {
    const identity = await authenticateRequest(request, 'reader');
    if (identity.response) return identity.response;
    const { reviewId, rating, reviewText } = await request.json();

    if (!reviewId) {
      return NextResponse.json({
        success: false,
        error: 'Review ID is required'
      }, { status: 400 });
    }

    // Validate input
    if (rating !== undefined && (!Number.isInteger(Number(rating)) || Number(rating) < 1 || Number(rating) > 5)) {
      return NextResponse.json({
        success: false,
        error: 'Rating must be between 1 and 5'
      }, { status: 400 });
    }

    const db = getFirestoreDb();
    const readerUid = identity.roleDocumentId;
    
    // Get the review
    const reviewDoc = await db.collection('reviews').doc(reviewId).get();
    
    if (!reviewDoc.exists) {
      return NextResponse.json({
        success: false,
        error: 'Review not found'
      }, { status: 404 });
    }

    const reviewData = reviewDoc.data();

    // Check if the user owns this review
    if (reviewData.userId !== readerUid) {
      return NextResponse.json({
        success: false,
        error: 'You can only edit your own reviews'
      }, { status: 403 });
    }

    // Prepare update data
    const updateData = {
      updatedAt: new Date().toISOString()
    };

    if (rating !== undefined) {
      updateData.rating = Number(rating);
    }

    if (reviewText !== undefined) {
      if (typeof reviewText !== 'string' || reviewText.trim().length < 10 || reviewText.trim().length > 1000) {
        return NextResponse.json({ success: false, error: 'Review must be between 10 and 1000 characters' }, { status: 400 });
      }
      updateData.reviewText = reviewText.trim();
    }

    // Update the review
    await db.collection('reviews').doc(reviewId).update(updateData);
    
    // Get updated review
    const updatedDoc = await db.collection('reviews').doc(reviewId).get();
    const updatedReview = updatedDoc.data();

    console.log('✅ Review updated successfully');

    return NextResponse.json({
      success: true,
      message: 'Review updated successfully',
      review: {
        id: reviewId,
        ...updatedReview
      }
    });

  } catch (error) {
    console.error('❌ Error updating review:', error);
    return NextResponse.json({
      success: false,
      error: error.message || 'Failed to update review'
    }, { status: 500 });
  }
}

// DELETE - Delete review (authenticated users only)
export async function DELETE(request) {
  try {
    const identity = await authenticateRequest(request, 'reader');
    if (identity.response) return identity.response;

    // Get reviewId from URL search params
    const { searchParams } = new URL(request.url);
    const reviewId = searchParams.get('reviewId');

    if (!reviewId) {
      return NextResponse.json({
        success: false,
        error: 'Review ID is required'
      }, { status: 400 });
    }

    const db = getFirestoreDb();
    const readerUid = identity.roleDocumentId;
    
    // Get the review
    const reviewDoc = await db.collection('reviews').doc(reviewId).get();
    
    if (!reviewDoc.exists) {
      return NextResponse.json({
        success: false,
        error: 'Review not found'
      }, { status: 404 });
    }

    const reviewData = reviewDoc.data();

    // Check if the user owns this review
    if (reviewData.userId !== readerUid) {
      return NextResponse.json({
        success: false,
        error: 'You can only delete your own reviews'
      }, { status: 403 });
    }

    // Delete the review
    await db.collection('reviews').doc(reviewId).delete();
    
    console.log('✅ Review deleted successfully');

    return NextResponse.json({
      success: true,
      message: 'Review deleted successfully'
    });

  } catch (error) {
    console.error('❌ Error deleting review:', error);
    return NextResponse.json({
      success: false,
      error: error.message || 'Failed to delete review'
    }, { status: 500 });
  }
}