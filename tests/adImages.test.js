import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { MAX_AD_IMAGE_BYTES, validateBase64Image } from '../lib/adImages.js';

async function createPng(width, height) {
  const bytes = await sharp({
    create: { width, height, channels: 3, background: '#ffffff' },
  }).png().toBuffer();
  return `data:image/png;base64,${bytes.toString('base64')}`;
}

test('validates complete image content rather than accepting a PNG signature', async () => {
  const validImage = await createPng(1, 1);
  const truncatedSignature = `data:image/png;base64,${Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString('base64')}`;

  assert.equal(await validateBase64Image(validImage), true);
  assert.equal(await validateBase64Image(truncatedSignature), false);
});

test('rejects images outside the dimension and byte limits', async () => {
  const oversizedDimensions = await createPng(2001, 1);
  const validImage = await createPng(1, 1);
  const validBytes = Buffer.from(validImage.split(',')[1], 'base64');
  const oversizedBytes = `data:image/png;base64,${Buffer.concat([
    validBytes,
    Buffer.alloc(MAX_AD_IMAGE_BYTES + 1),
  ]).toString('base64')}`;

  assert.equal(await validateBase64Image(oversizedDimensions), false);
  assert.equal(await validateBase64Image(oversizedBytes), false);
});
