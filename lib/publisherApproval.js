export function hasPublisherApproval(profile) {
  if (profile?.approvalStatus === 'pending' || profile?.approvalStatus === 'rejected') {
    return false;
  }
  if (profile?.approvalStatus === 'approved' || profile?.isApproved === true) {
    return true;
  }
  return profile?.approvalStatus == null && profile?.isVerified === true;
}
