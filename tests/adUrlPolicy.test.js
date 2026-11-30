import test from 'node:test';
import assert from 'node:assert/strict';
import { isAdultAdUrl, normalizeAdDestinationUrl } from '../lib/adUrlPolicy.js';

test('normalizes a bare domain to HTTPS', () => {
  assert.equal(normalizeAdDestinationUrl('presspass.africa').href, 'https://presspass.africa/');
});

test('accepts explicit HTTP(S) addresses and rejects invalid destinations', () => {
  assert.equal(normalizeAdDestinationUrl('http://presspass.africa').protocol, 'http:');
  assert.equal(normalizeAdDestinationUrl('https://presspass.africa').protocol, 'https:');
  assert.equal(normalizeAdDestinationUrl('javascript:alert(1)'), null);
  assert.equal(normalizeAdDestinationUrl('not a website'), null);
});

test('rejects known adult domains and adult category host labels', () => {
  assert.equal(isAdultAdUrl(normalizeAdDestinationUrl('pornhub.com')), true);
  assert.equal(isAdultAdUrl(normalizeAdDestinationUrl('videos.example.xxx')), true);
  assert.equal(isAdultAdUrl(normalizeAdDestinationUrl('subdomain.onlyfans.com')), true);
});

test('does not reject ordinary domains or adult-related words in a path', () => {
  assert.equal(isAdultAdUrl(normalizeAdDestinationUrl('presspass.africa/adult-education')), false);
  assert.equal(isAdultAdUrl(normalizeAdDestinationUrl('news.example')), false);
});
