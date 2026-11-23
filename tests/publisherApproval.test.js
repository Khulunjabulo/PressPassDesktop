import test from 'node:test';
import assert from 'node:assert/strict';
import { hasPublisherApproval } from '../lib/publisherApproval.js';

test('requires a current approval and does not let a verification flag override pending or rejected status', () => {
  assert.equal(hasPublisherApproval({ isVerified: true, approvalStatus: 'pending' }), false);
  assert.equal(hasPublisherApproval({ isApproved: true, approvalStatus: 'rejected' }), false);
  assert.equal(hasPublisherApproval({ isApproved: true, approvalStatus: 'approved' }), true);
  assert.equal(hasPublisherApproval({ isVerified: true }), true);
  assert.equal(hasPublisherApproval({ isVerified: false, isApproved: false }), false);
});
