import http from 'k6/http';
import { check, group, sleep } from 'k6';

const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:3000').replace(/\/+$/, '');

if (!/^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(BASE_URL)) {
  throw new Error('This load test is restricted to localhost or 127.0.0.1.');
}

export const options = {
  maxRedirects: 0,
  stages: [
    { duration: '5s', target: 1 },
    { duration: '10s', target: 3 },
    { duration: '10s', target: 3 },
    { duration: '5s', target: 0 },
  ],
  thresholds: {
    checks: ['rate>0.95'],
    http_req_duration: ['p(95)<5000'],
    http_req_failed: ['rate<0.01'],
  },
};

function parseJson(response) {
  try {
    return response.json();
  } catch {
    return null;
  }
}

export default function () {
  group('public landing pages', () => {
    const readerLanding = http.get(`${BASE_URL}/`, { tags: { route: 'reader-landing' } });
    check(readerLanding, {
      'reader landing responds with 200': (response) => response.status === 200,
    });

    const publisherLanding = http.get(`${BASE_URL}/print-media`, {
      tags: { route: 'publisher-landing' },
    });
    check(publisherLanding, {
      'publisher landing responds with 200': (response) => response.status === 200,
    });
  });

  group('public landing data APIs', () => {
    const newsSources = http.get(`${BASE_URL}/api/news-sources`, {
      tags: { route: 'news-sources' },
      timeout: '15s',
    });
    const newsSourcesData = parseJson(newsSources);
    check(newsSources, {
      'news sources API responds with 200': (response) => response.status === 200,
    });
    check(newsSourcesData, {
      'news sources API returns its expected payload': (data) =>
        data?.success === true && Array.isArray(data.newsources),
    });

    const publisherReviews = http.get(
      `${BASE_URL}/api/reviews?type=publisher-testimonial`,
      { tags: { route: 'publisher-testimonials' } }
    );
    const publisherReviewsData = parseJson(publisherReviews);
    check(publisherReviews, {
      'publisher testimonials API responds with 200': (response) => response.status === 200,
    });
    check(publisherReviewsData, {
      'publisher testimonials API returns its expected payload': (data) =>
        data?.success === true && Array.isArray(data.reviews),
    });
  });

  sleep(1);
}
