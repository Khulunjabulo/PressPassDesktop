import DOMPurify from 'isomorphic-dompurify';

const ARTICLE_HTML_CONFIG = {
  ALLOWED_TAGS: [
    'a', 'b', 'blockquote', 'br', 'caption', 'dd', 'div', 'dl', 'dt', 'em',
    'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i',
    'img', 'li', 'ol', 'p', 's', 'span', 'strong', 'sub', 'sup', 'table',
    'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'u', 'ul',
  ],
  ALLOWED_ATTR: ['alt', 'colspan', 'height', 'href', 'rowspan', 'src', 'title', 'width'],
  ALLOW_DATA_ATTR: false,
};

export function sanitizeArticleHtml(value) {
  return typeof value === 'string' ? DOMPurify.sanitize(value, ARTICLE_HTML_CONFIG) : '';
}
