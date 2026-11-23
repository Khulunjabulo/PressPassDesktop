import sharp from 'sharp';

export const MAX_AD_IMAGE_BYTES = 300 * 1024;
const MAX_AD_IMAGE_DIMENSION = 2000;
const MAX_AD_IMAGE_PIXELS = MAX_AD_IMAGE_DIMENSION * MAX_AD_IMAGE_DIMENSION;

export function parseBase64Image(base64String) {
  if (typeof base64String !== 'string') return null;
  const match = base64String.match(/^data:image\/(jpeg|jpg|png|gif|webp);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match) return null;

  try {
    const encoded = match[2];
    const bytes = Buffer.from(encoded, 'base64');
    if (
      bytes.length === 0 ||
      encoded.replace(/=+$/, '') !== bytes.toString('base64').replace(/=+$/, '')
    ) {
      return null;
    }
    return {
      format: match[1] === 'jpg' ? 'jpeg' : match[1],
      bytes,
    };
  } catch {
    return null;
  }
}

export async function validateImage(parsedImage) {
  if (!parsedImage || parsedImage.bytes.length > MAX_AD_IMAGE_BYTES) return false;
  try {
    const image = sharp(parsedImage.bytes, {
      animated: true,
      failOn: 'error',
      limitInputPixels: MAX_AD_IMAGE_PIXELS,
    });
    const metadata = await image.metadata();
    const pages = Math.max(1, Number(metadata.pages) || 1);
    if (
      metadata.format !== parsedImage.format ||
      !Number.isInteger(metadata.width) || metadata.width < 1 || metadata.width > MAX_AD_IMAGE_DIMENSION ||
      !Number.isInteger(metadata.height) || metadata.height < 1 || metadata.height > MAX_AD_IMAGE_DIMENSION ||
      metadata.width * metadata.height * pages > MAX_AD_IMAGE_PIXELS
    ) {
      return false;
    }
    await image.raw().toBuffer();
    return true;
  } catch {
    return false;
  }
}

export async function validateBase64Image(base64String) {
  return validateImage(parseBase64Image(base64String));
}
