// app/api/upload-ad-media/route.js - UPDATED WITH DURATION SUPPORT
import { NextResponse } from 'next/server';
import { getFirestoreDb } from '../../../lib/firebase-admin';
import { uploadToCloudinary, deleteFromCloudinary } from '../../../lib/cloudinary';
import { Timestamp } from 'firebase-admin/firestore';
import { authenticateRequest, hasPublisherApproval } from '../../../lib/serverAuth';

const MAX_MEDIA_SIZE_BYTES = 10 * 1024 * 1024;
const MAX_UPLOAD_REQUEST_SIZE_BYTES = MAX_MEDIA_SIZE_BYTES + 64 * 1024;
const IMAGE_SIGNATURES = {
  'image/jpeg': (buffer) => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  'image/png': (buffer) => buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  'image/gif': (buffer) => /^GIF8[79]a$/.test(buffer.toString('ascii', 0, 6)),
};

const VIDEO_SIGNATURES = {
  'video/mp4': (buffer) => buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp',
  'video/quicktime': (buffer) => buffer.length >= 12 && buffer.toString('ascii', 4, 8) === 'ftyp',
  'video/webm': (buffer) => buffer.length >= 4 && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
};

// Utility function to normalize publisher ID
function normalizePublisherId(publisherId) {
  if (!publisherId) return null;
  return publisherId.replace(/^publisher_/, '');
}

async function readBoundedFormRequest(request) {
  const contentLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_UPLOAD_REQUEST_SIZE_BYTES) {
    return { response: NextResponse.json({ success: false, error: 'File size must be less than 10 MB' }, { status: 413 }) };
  }

  const reader = request.body?.getReader();
  if (!reader) {
    return { response: NextResponse.json({ success: false, error: 'Invalid multipart request body' }, { status: 400 }) };
  }

  const chunks = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_UPLOAD_REQUEST_SIZE_BYTES) {
      try {
        await reader.cancel();
      } catch (error) {
        console.warn('Could not cancel oversized media upload:', error.message);
      }
      return { response: NextResponse.json({ success: false, error: 'File size must be less than 10 MB' }, { status: 413 }) };
    }
    chunks.push(Buffer.from(value));
  }

  const headers = new Headers(request.headers);
  headers.delete('content-length');
  headers.delete('transfer-encoding');
  return {
    request: new Request(request.url, {
      method: 'POST',
      headers,
      body: Buffer.concat(chunks),
    }),
  };
}

export async function POST(req) {
  try {
    const identity = await authenticateRequest(req, 'publisher');
    if (identity.response) return identity.response;
    if (!hasPublisherApproval(identity.profile)) {
      return NextResponse.json({ success: false, error: 'Publisher approval is required' }, { status: 403 });
    }

    const contentType = req.headers.get('content-type') || '';

    if (!contentType.includes('multipart/form-data')) {
      return NextResponse.json(
        { success: false, error: 'Content-Type must be multipart/form-data' },
        { status: 400 }
      );
    }

    const boundedRequest = await readBoundedFormRequest(req);
    if (boundedRequest.response) return boundedRequest.response;
    const formData = await boundedRequest.request.formData();
    const file = formData.get('file');
    const rawPublisherId = formData.get('publisherId');
    const rawTemplateId = formData.get('templateId');
    const deviceType = formData.get('deviceType');
    const destinationUrl = formData.get('destinationUrl');
    
    // NEW: Duration data
    const durationJson = formData.get('duration');
    const notes = formData.get('notes');

    console.log('📁 [UPLOAD-AD-MEDIA] Request:', {
      fileName: file?.name,
      fileSize: file?.size,
      fileType: file?.type,
      publisherId: rawPublisherId,
      templateId: rawTemplateId,
      deviceType,
      destinationUrl,
      hasDuration: !!durationJson,
      isVideo: file?.type?.startsWith('video/')
    });

    if (
      !file || typeof file.arrayBuffer !== 'function' ||
      typeof rawPublisherId !== 'string' || typeof rawTemplateId !== 'string' ||
      typeof deviceType !== 'string'
    ) {
      return NextResponse.json(
        { success: false, error: 'File, publisherId, templateId, and deviceType are required' },
        { status: 400 }
      );
    }

    // Validate destination URL
    if (typeof destinationUrl !== 'string' || !destinationUrl.trim() || destinationUrl.length > 2048) {
      return NextResponse.json({ success: false, error: 'Invalid destination URL format' }, { status: 400 });
    }
    if (destinationUrl) {
      try {
        new URL(destinationUrl);
        if (!destinationUrl.startsWith('http://') && !destinationUrl.startsWith('https://')) {
          return NextResponse.json(
            { success: false, error: 'Destination URL must start with http:// or https://' },
            { status: 400 }
          );
        }
      } catch (err) {
        return NextResponse.json(
          { success: false, error: 'Invalid destination URL format' },
          { status: 400 }
        );
      }
    }

    const publisherId = normalizePublisherId(rawPublisherId);
    if (![identity.uid, identity.roleDocumentId].includes(rawPublisherId) || publisherId !== identity.uid) {
      return NextResponse.json({ success: false, error: 'Publisher identity mismatch' }, { status: 403 });
    }
    const templateId = Number(rawTemplateId);
    if (!Number.isInteger(templateId) || templateId < 1 || templateId > 5) {
      return NextResponse.json({ success: false, error: 'Invalid ad template' }, { status: 400 });
    }

    if (file.size < 1 || file.size > MAX_MEDIA_SIZE_BYTES) {
      return NextResponse.json(
        { success: false, error: 'File size must be less than 10MB' },
        { status: 413 }
      );
    }

    // Validate file type
    const validTypes = [
      'image/jpeg',
      'image/png',
      'image/gif',
      'video/mp4',
      'video/quicktime',
      'video/webm',
    ];

    if (!validTypes.includes(file.type)) {
      return NextResponse.json(
        { success: false, error: 'Invalid file type. Supported: JPG, PNG, GIF, MP4, MOV, and WEBM' },
        { status: 400 }
      );
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const signatureCheck = (file.type.startsWith('video/') ? VIDEO_SIGNATURES : IMAGE_SIGNATURES)[file.type];
    if (!signatureCheck || !signatureCheck(bytes)) {
      return NextResponse.json({ success: false, error: 'File content does not match its file type' }, { status: 400 });
    }

    if (!['mobile', 'desktop'].includes(deviceType)) {
      return NextResponse.json(
        { success: false, error: 'deviceType must be "mobile" or "desktop"' },
        { status: 400 }
      );
    }

    // Parse duration data
    let duration = null;
    if (durationJson) {
      try {
        duration = JSON.parse(durationJson);
        const quantity = Number(duration?.quantity);
        if (!['day', 'week', 'month'].includes(duration?.type)) {
          return NextResponse.json({ success: false, error: 'Invalid ad duration' }, { status: 400 });
        }
        const maximumQuantity = { day: 365, week: 52, month: 12 }[duration?.type];
        if (
          !duration || !maximumQuantity ||
          !Number.isInteger(quantity) || quantity < 1 || quantity > maximumQuantity ||
          typeof duration.startDate !== 'string' || Number.isNaN(Date.parse(duration.startDate))
        ) {
          return NextResponse.json({ success: false, error: 'Invalid ad duration' }, { status: 400 });
        }
        const startDate = new Date(duration.startDate);
        const startDay = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate()));
        const today = new Date();
        today.setUTCHours(0, 0, 0, 0);
        if (startDay < today) {
          return NextResponse.json({ success: false, error: 'Ad start date cannot be in the past' }, { status: 400 });
        }
        const endDate = new Date(startDate);
        if (duration.type === 'day') endDate.setUTCDate(endDate.getUTCDate() + quantity);
        if (duration.type === 'week') endDate.setUTCDate(endDate.getUTCDate() + quantity * 7);
        if (duration.type === 'month') endDate.setUTCMonth(endDate.getUTCMonth() + quantity);
        duration = {
          type: duration.type,
          quantity,
          startDate: startDate.toISOString(),
          endDate: endDate.toISOString(),
        };
      } catch (err) {
        return NextResponse.json({ success: false, error: 'Invalid ad duration' }, { status: 400 });
      }
    }
    if (!duration) {
      return NextResponse.json({ success: false, error: 'Ad duration is required' }, { status: 400 });
    }
    if (notes != null && (typeof notes !== 'string' || notes.length > 2000)) {
      return NextResponse.json({ success: false, error: 'Notes must be 2000 characters or fewer' }, { status: 400 });
    }

    const isVideo = file.type.startsWith('video/');
    let imageSrc;
    let cloudinaryPublicId = null;

    // 🎥 CLOUDINARY: Handle both videos and images
    console.log(`${isVideo ? '🎥' : '🖼️'} [UPLOAD-AD-MEDIA] Uploading to Cloudinary...`);
    
    try {
      // Create unique public ID
      const timestamp = Date.now();
      const publicId = `${publisherId}_${deviceType}_${templateId}_${timestamp}`;
      
      // Upload to Cloudinary
      const uploadResult = await uploadToCloudinary(bytes, {
        folder: `ad-uploads/${publisherId}/${deviceType}`,
        public_id: publicId,
        resource_type: isVideo ? 'video' : 'image',
        // Video optimizations
        ...(isVideo && {
          eager: [
            { format: 'mp4', video_codec: 'h264' }, // Optimize for web
          ],
          eager_async: true,
        }),
        // Image optimizations
        ...(!isVideo && {
          quality: 'auto',
          fetch_format: 'auto',
        })
      });
      
      imageSrc = uploadResult.secure_url;
      cloudinaryPublicId = uploadResult.public_id;
      
      console.log('✅ [UPLOAD-AD-MEDIA] Uploaded to Cloudinary:', {
        url: imageSrc,
        publicId: cloudinaryPublicId,
        resourceType: uploadResult.resource_type
      });
      
    } catch (cloudinaryError) {
      console.error('❌ [UPLOAD-AD-MEDIA] Cloudinary upload failed:', cloudinaryError);
      return NextResponse.json(
        { 
          success: false, 
          error: 'Failed to upload to Cloudinary', 
          details: cloudinaryError.message 
        },
        { status: 500 }
      );
    }

    // Prepare document data
    const adMediaData = {
      publisherId,
      templateId,
      deviceType,
      fileName: file.name.replace(/[\\/\0-\x1f]/g, '_').slice(0, 180),
      fileSize: file.size,
      fileType: file.type,
      imageSrc, // Cloudinary URL
      cloudinaryPublicId, // Store for deletion later
      isVideo,
      destinationUrl: destinationUrl || null,
      uploadedAt: Timestamp.now(),
      ownerUid: identity.uid,
      status: 'pending_payment',
      paymentIntentId: null,
      paymentStatus: 'pending',
      impressions: 0,
      clicks: 0,
      activatedAt: null,
      
      // NEW: Duration data
      duration: duration ? {
        type: duration.type,
        quantity: parseInt(duration.quantity, 10),
        startDate: duration.startDate,
        endDate: duration.endDate
      } : null,
      
      // NEW: Notes
      notes: typeof notes === 'string' && notes.trim() ? notes.trim() : null
    };

    // Save to Firestore
    const db = getFirestoreDb();
    const collectionName = 'pendingAdUploads';
    const docRef = await db.collection(collectionName).add(adMediaData);

    console.log('✅ [UPLOAD-AD-MEDIA] Saved to Firestore:', {
      docId: docRef.id,
      collection: collectionName,
      isVideo,
      cloudinaryUrl: imageSrc,
      hasDuration: !!duration
    });

    return NextResponse.json({
      success: true,
      message: 'Ad media uploaded, pending payment',
      data: {
        docId: docRef.id,
        uploadId: docRef.id,
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type,
        isVideo,
        publisherId,
        deviceType,
        destinationUrl: adMediaData.destinationUrl,
        status: adMediaData.status,
        uploadedAt: adMediaData.uploadedAt.toDate().toISOString(),
        mediaUrl: imageSrc,
        duration: adMediaData.duration
      }
    });

  } catch (error) {
    console.error('💥 [UPLOAD-AD-MEDIA] Error:', {
      message: error.message,
      stack: error.stack
    });
    
    return NextResponse.json(
      {
        success: false,
        error: 'Failed to upload ad media',
        details: error.message
      },
      { status: 500 }
    );
  }
}

export async function PATCH(req) {
  return NextResponse.json(
    { success: false, error: 'Use /api/activate-ad-after-payment to activate an ad' },
    { status: 405 }
  );
}

// DELETE endpoint to remove ad and its media from Cloudinary
export async function DELETE(req) {
  try {
    const identity = await authenticateRequest(req, 'publisher');
    if (identity.response) return identity.response;

    const { searchParams } = new URL(req.url);
    const adId = searchParams.get('adId');

    if (!adId) {
      return NextResponse.json(
        { success: false, error: 'adId is required' },
        { status: 400 }
      );
    }

    const db = getFirestoreDb();
    
    // Try both collections
    let adDoc = await db.collection('adUploads').doc(adId).get();
    let collection = 'adUploads';
    
    if (!adDoc.exists) {
      adDoc = await db.collection('pendingAdUploads').doc(adId).get();
      collection = 'pendingAdUploads';
    }

    if (!adDoc.exists) {
      return NextResponse.json(
        { success: false, error: 'Ad not found' },
        { status: 404 }
      );
    }

    const adData = adDoc.data();
    if (adData.ownerUid !== identity.uid && normalizePublisherId(adData.publisherId) !== identity.uid) {
      return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
    }

    // Delete from Cloudinary if we have a public ID
    if (adData.cloudinaryPublicId) {
      try {
        const resourceType = adData.isVideo ? 'video' : 'image';
        await deleteFromCloudinary(adData.cloudinaryPublicId, resourceType);
        console.log('✅ Deleted from Cloudinary:', adData.cloudinaryPublicId);
      } catch (cloudinaryError) {
        console.error('⚠️ Cloudinary deletion failed:', cloudinaryError);
        // Continue with Firestore deletion even if Cloudinary fails
      }
    }

    // Delete from Firestore
    await db.collection(collection).doc(adId).delete();

    console.log('✅ [DELETE] Ad deleted:', adId);
    return NextResponse.json({ 
      success: true, 
      message: 'Ad deleted successfully' 
    });

  } catch (error) {
    console.error('💥 [DELETE] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to delete ad', details: error.message },
      { status: 500 }
    );
  }
}

export const dynamic = 'force-dynamic';