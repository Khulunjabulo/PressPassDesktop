// app/api/upload-pdf/route.js
import { NextResponse } from 'next/server';
import { getFirestoreDb } from '../../../lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { v2 as cloudinary } from 'cloudinary';
import { authenticateRequest } from '../../../lib/serverAuth';

const MAX_PDF_SIZE_BYTES = 20 * 1024 * 1024;
const PDF_SIGNATURE = Buffer.from('%PDF-');

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

/**
 * Uploads a PDF buffer to Cloudinary and returns the secure URL.
 */
async function uploadToCloudinary(buffer, fileName) {
  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        resource_type: 'raw',         // Required for PDFs and non-image files
        folder: 'pdf_articles',       // Organises uploads in a folder
        public_id: `${Date.now()}_${fileName.replace(/\s+/g, '_')}`,
        overwrite: false,
      },
      (error, result) => {
        if (error) reject(error);
        else resolve(result);
      }
    );
    uploadStream.end(buffer);
  });
}

export async function POST(req) {
  try {
    const identity = await authenticateRequest(req, 'publisher');
    if (identity.response) return identity.response;

    const contentType = req.headers.get('content-type') || '';
    console.log('📄 PDF Upload request received');

    if (!contentType.includes('multipart/form-data')) {
      return NextResponse.json(
        { success: false, error: 'Content must be multipart/form-data' },
        { status: 400 }
      );
    }

    const contentLength = Number(req.headers.get('content-length'));
    if (Number.isFinite(contentLength) && contentLength > MAX_PDF_SIZE_BYTES + 64 * 1024) {
      return NextResponse.json({ success: false, error: 'PDF exceeds the 20 MB limit' }, { status: 413 });
    }

    const formData = await req.formData();
    const pdfFile = formData.get('pdfFile');
    const submittedPublisherId = formData.get('publisherId');
    const title = formData.get('title');
    const category = formData.get('category');
    const description = formData.get('description');
    const author = formData.get('author');
    const isDraftValue = formData.get('isDraft');
    const isDraft = isDraftValue === 'true';
    if (!isDraft && identity.profile.isVerified !== true && identity.profile.isApproved !== true) {
      return NextResponse.json({ success: false, error: 'Publisher approval is required to publish' }, { status: 403 });
    }

    // Validation
    if (!pdfFile || typeof pdfFile.arrayBuffer !== 'function' || !submittedPublisherId) {
      return NextResponse.json(
        { success: false, error: 'PDF file and Publisher ID are required' },
        { status: 400 }
      );
    }
    if (![identity.uid, identity.roleDocumentId].includes(submittedPublisherId)) {
      return NextResponse.json({ success: false, error: 'Publisher identity mismatch' }, { status: 403 });
    }

    if (
      typeof title !== 'string' || !title.trim() || title.length > 200 ||
      typeof category !== 'string' || !category.trim() || category.length > 80 ||
      (description && (typeof description !== 'string' || description.length > 5000)) ||
      (author && (typeof author !== 'string' || author.length > 120))
    ) {
      return NextResponse.json(
        { success: false, error: 'Invalid title, category, description, or author' },
        { status: 400 }
      );
    }
    if (pdfFile.size < 1 || pdfFile.size > MAX_PDF_SIZE_BYTES || pdfFile.type !== 'application/pdf') {
      return NextResponse.json({ success: false, error: 'Only PDF files up to 20 MB are allowed' }, { status: 400 });
    }

    // Convert file to buffer for Cloudinary upload
    const bytes = await pdfFile.arrayBuffer();
    const buffer = Buffer.from(bytes);
    if (!buffer.subarray(0, PDF_SIGNATURE.length).equals(PDF_SIGNATURE)) {
      return NextResponse.json({ success: false, error: 'File content is not a valid PDF' }, { status: 400 });
    }

    // Upload to Cloudinary — get back a secure HTTPS URL
    console.log('☁️ Uploading PDF to Cloudinary...');
    const cloudinaryResult = await uploadToCloudinary(buffer, pdfFile.name);
    const pdfUrl = cloudinaryResult.secure_url;
    console.log('✅ Cloudinary upload successful:', pdfUrl);

    // Build Firestore document — store only the URL, NOT base64
    const articleData = {
      title: title.trim(),
      subtitle: '',
      author: typeof author === 'string' && author.trim() ? author.trim() : 'Unknown',
      authorTitle: '',
      category: category.trim().toLowerCase(),
      description: typeof description === 'string' ? description.trim() : '',
      metaDescription: typeof description === 'string' ? description.trim() : '',
      tags: [],

      // PDF-specific fields
      isPdfArticle: true,
      pdfUrl,                          // ✅ Cloudinary HTTPS URL (tiny string)
      pdfFileName: pdfFile.name.replace(/[\\/\0-\x1f]/g, '_').slice(0, 180),
      pdfSize: pdfFile.size,
      pdfType: pdfFile.type,
      cloudinaryPublicId: cloudinaryResult.public_id, // Useful if you want to delete later

      // Standard fields
      content: typeof description === 'string' && description.trim()
        ? description.trim()
        : `PDF Document: ${pdfFile.name.replace(/[\\/\0-\x1f]/g, '_').slice(0, 180)}`,
      style: 'pdf',
      publishNow: !isDraft,
      isDraft,
      status: isDraft ? 'draft' : 'published',

      // Metadata
      publisherId: identity.roleDocumentId,
      publisherName: typeof identity.profile.companyName === 'string' ? identity.profile.companyName : '',
      wordCount: 0,
      readingTime: 5,

      // Timestamps
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      publishedAt: isDraft ? null : Timestamp.now(),

      // Engagement
      views: 0,
      likes: 0,
      comments: 0,
      allowComments: false,
    };

    // Save lightweight document to Firestore
    const db = getFirestoreDb();
    const publisherRef = db.collection('publishers').doc(identity.roleDocumentId);
    const collectionName = isDraft ? 'drafts' : 'articles';

    const docRef = await publisherRef.collection(collectionName).add(articleData);
    console.log('✅ PDF article saved to Firestore with ID:', docRef.id);

    return NextResponse.json({
      success: true,
      message: `PDF ${isDraft ? 'draft' : 'article'} created successfully`,
      articleId: docRef.id,
      status: articleData.status,
      collection: collectionName,
      pdfFileName: pdfFile.name,
      pdfUrl,                          // Return URL to the client too
    });

  } catch (error) {
    console.error('💥 Error uploading PDF:', error);
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}