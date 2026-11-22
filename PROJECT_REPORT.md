# Press Pass Implementation and Test Report

**Report date:** 23 November 2026  
**Project:** Press Pass Desktop  
**Validation target:** Local application at `http://127.0.0.1:3000`

## Executive summary

The work in this checkout covers reader and publisher workflows, role-aware access checks, publishing and media upload, reviews, advertising/payment flows, and deployment hardening. The most recent publisher-page changes separated publisher testimonials from reader reviews, limited the publication table to five rotating entries, and removed publication-name links.

The production build and four focused unit tests passed. A bounded k6 run against the local application passed all checks with zero HTTP failures. This was a local smoke/load test, not a production-capacity or payment-transaction test.

## Changes and why they matter

### Authentication, authorization, and account handling

- Added shared server-side Firebase ID-token verification and reader/publisher role checks. Protected endpoints verify role documents and active-account state rather than relying on client-side navigation alone.
- Hardened email and Google sign-in flows and publisher profile operations.
- Added authenticated ownership checks to publishing, upload, draft, ad, and payment operations.
- Added role-aware navigation and sign-out behavior to the relevant profiles.

**Importance:** prevents a UI-only role restriction from being treated as an authorization boundary and ties server writes to the authenticated account.

### Reader and publisher experiences

- Restored the publisher landing page's requested headline, benefits, three process steps, and support tools.
- Aligned reader/publisher header navigation so role-specific sign-in, profile, and sign-out actions are shown in the appropriate context.
- Replaced the sample publication table with registered publication data and favourite-backed viewer counts. Earnings are private.
- Limited the table to five visible publications, advancing the window every ten seconds. Publication names are plain text, not navigation links.
- Separated reader reviews from publisher testimonials. Publisher testimonials are stored by publisher account and can be edited repeatedly without creating duplicates; reader review submission remains on the reader workflow.
- Moved the publisher-profile review area to the bottom, added the publisher testimonial editor, and added a sign-out control.
- Fixed the missing `next/image` import on the reader landing page that caused a runtime error.

**Importance:** removes misleading sample data, makes audience numbers reflect real favourites, keeps content specific to the correct user role, and makes publisher feedback maintainable.

### Publishing, PDF, and uploaded content

- Improved article/draft API ownership checks and added HTML sanitization for article content.
- The PDF processing flow extracts PDF text, uses AI story detection, falls back to pattern-based detection when AI is unavailable, and can render page images for Cloudinary upload.
- Added the signed-in user's Firebase authorization header to the PDF page-image upload request in [`lib/aiPdfProcessor.js`](./lib/aiPdfProcessor.js).
- Upload routes validate authenticated publisher context before storing media.

**Importance:** reduces unauthorized content changes and makes PDF ingestion more robust when AI processing is unavailable.

### Advertising and payments

- Added server-side ad-price calculation/validation and focused tests for valid, invalid, and malformed pricing inputs.
- Strengthened payment-intent creation with publisher authorization, ownership validation, idempotency, and server-side metadata/amount handling.
- Added/updated payment verification, Stripe webhook, ad-activation, and ad-extension flows.
- Added Stripe payment UI support for eligible Apple Pay and Google Pay devices/browsers and constrained payment return URLs to the same origin.

**Importance:** keeps prices and payment ownership checks on the server, reduces duplicate payment creation, and prevents untrusted return URLs from redirecting users off-site.

**Deployment dependency:** Stripe must have the intended payment methods enabled; Apple Pay requires domain registration and HTTPS. Wallet availability depends on the real device/browser and cannot be established by a build or k6 run.

### Application security and operations

- Added baseline response headers in Next.js configuration.
- Removed the tracked Firebase service-account key from the current worktree and updated ignore/security guidance. Previously exposed credentials still require rotation.
- Removed development-only test/debug routes from the current changes.
- Added clear project setup, environment-variable, route, and test documentation in [`README.md`](./README.md).

**Importance:** reduces accidental credential exposure, improves the security baseline, and documents the required server/client configuration.

## Test results

| Check | Result | Notes |
| --- | --- | --- |
| `npm run build` | Passed | Next.js production build and type-check completed. |
| `npm test` | Passed | 4 ad-pricing tests passed; 0 failed. |
| `npm run test:k6` | Passed | Local-only test, 30 seconds, maximum 3 VUs. |
| `git diff --check` | Passed | No whitespace errors in the patch. |

### k6 run details

The test script is [`loadtest/presspass.k6.js`](./loadtest/presspass.k6.js). It checks:

- `GET /`
- `GET /print-media`
- `GET /api/news-sources` and its response shape
- `GET /api/reviews?type=publisher-testimonial` and its response shape

Results from the run:

- **Virtual users:** ramped from 1 to 3; 30-second test
- **HTTP requests:** 116
- **Checks:** 174 passed, 0 failed
- **HTTP failures:** 0%
- **Request duration:** average 278.54 ms; p95 463.27 ms; maximum 4.76 s
- **Thresholds:** passed (`http_req_failed < 1%`, `p95 < 5 s`, checks >95%)

The test is intentionally restricted to `localhost` and `127.0.0.1` and uses read-only public routes. It does not submit reviews, create payments, test authenticated writes, or establish production capacity.

## Known deployment requirements and limitations

- Configure Firebase client and Admin credentials, Stripe, Cloudinary, email, and any optional Google/Anthropic/Paystack integrations used by the deployment. See the variable table in the README.
- Deploy restrictive Firestore security rules in addition to API authorization.
- Rotate Firebase service-account credentials if they were ever committed; deleting the old file does not invalidate historical keys.
- The worktree contains an untracked root file named `oldkey.txt`. Its contents were not inspected; verify it is not a credential and do not commit it if it contains sensitive material.
- The k6 result is a short local baseline with up to three virtual users. Run a separately planned, monitored test against a staging environment before making production-capacity claims.
- Real Stripe payment and wallet behavior still needs test-mode transaction checks on eligible browsers/devices and a properly configured Stripe domain.
