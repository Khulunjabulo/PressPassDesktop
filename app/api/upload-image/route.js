// app/api/upload-image/route.js
import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import { authenticateRequest } from '../../../lib/serverAuth';

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
const IMAGE_SIGNATURES = {
  'image/jpeg': (buffer) => buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff,
  'image/png': (buffer) => buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
  'image/gif': (buffer) => buffer.subarray(0, 6).toString('ascii').match(/^GIF8[79]a$/),
  'image/webp': (buffer) => buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP',
};

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

export async function POST(req) {
  try {
    const identity = await authenticateRequest(req, 'publisher');
    if (identity.response) return identity.response;

    const contentLength = Number(req.headers.get('content-length'));
    if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_SIZE_BYTES + 64 * 1024) {
      return NextResponse.json({ success: false, error: 'Image exceeds the 5 MB limit' }, { status: 413 });
    }

    const formData = await req.formData();
    const imageFile = formData.get('imageFile');

    if (!imageFile || typeof imageFile.arrayBuffer !== 'function') {
      return NextResponse.json({ success: false, error: 'No image file provided' }, { status: 400 });
    }
    if (imageFile.size < 1 || imageFile.size > MAX_IMAGE_SIZE_BYTES) {
      return NextResponse.json({ success: false, error: 'Image exceeds the 5 MB limit' }, { status: 413 });
    }
    const signatureCheck = IMAGE_SIGNATURES[imageFile.type];
    if (!signatureCheck) {
      return NextResponse.json({ success: false, error: 'Unsupported image type' }, { status: 400 });
    }

    const buffer = Buffer.from(await imageFile.arrayBuffer());
    if (!signatureCheck(buffer)) {
      return NextResponse.json({ success: false, error: 'Image content does not match its file type' }, { status: 400 });
    }

    const result = await new Promise((resolve, reject) => {
      cloudinary.uploader.upload_stream(
        {
          resource_type: 'image',
          folder: 'article_images',
          public_id: randomUUID(),
        },
        (error, result) => {
          if (error) reject(error);
          else resolve(result);
        }
      ).end(buffer);
    });

    return NextResponse.json({ success: true, url: result.secure_url });
  } catch (error) {
    console.error('Image upload failed:', error);
    return NextResponse.json({ success: false, error: 'Image upload failed' }, { status: 500 });
  }
}