const ADULT_DOMAIN_ROOTS = [
  'pornhub.com',
  'xvideos.com',
  'xnxx.com',
  'xhamster.com',
  'redtube.com',
  'youporn.com',
  'tube8.com',
  'spankbang.com',
  'chaturbate.com',
  'stripchat.com',
  'livejasmin.com',
  'onlyfans.com',
  'fansly.com',
  'brazzers.com',
  'manyvids.com',
  'cam4.com',
  'eporner.com',
];

const ADULT_DOMAIN_LABELS = new Set([
  'adult',
  'xxx',
  'porn',
  'porno',
  'hentai',
  'erotic',
  'escort',
  'sex',
  'camgirl',
  'camsex',
  'sexcam',
  'sexvideos',
]);

export function normalizeAdDestinationUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;

  const input = value.trim();
  const candidate = /^https?:\/\//i.test(input) ? input : `https://${input}`;

  try {
    const url = new URL(candidate);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      !url.hostname.includes('.') ||
      url.username ||
      url.password
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

export function isAdultAdUrl(url) {
  if (!(url instanceof URL)) return false;

  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (ADULT_DOMAIN_ROOTS.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`))) {
    return true;
  }

  return hostname
    .split('.')
    .some((label) => label.split('-').some((part) => ADULT_DOMAIN_LABELS.has(part)));
}
