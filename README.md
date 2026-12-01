# Press Pass Desktop

Press Pass is a Next.js web application connecting South African community-news readers with local publishers. It provides separate reader and publisher experiences for discovering news, publishing stories, managing audiences, and monetizing content.

## Product areas

- **News reader:** news landing page, publisher/publication pages, article reading, search, categories, favourites, and reader profiles.
- **Publisher:** publication landing page, publisher profile and dashboard, article and RSS workflows, audience/subscriber tools, analytics, wallet, and advertising.
- **Shared services:** Firebase authentication and Firestore-backed APIs, Stripe payments, media uploads, email, Google sign-in, and AI-assisted PDF processing.

## Technology

- Next.js 16 App Router and React 19
- Tailwind CSS 4 and Lucide icons
- Firebase Authentication, Firestore, and Firebase Admin SDK
- Stripe Payment Element and Payment Intents
- Cloudinary for uploaded media
- Anthropic API for AI-assisted PDF story extraction
- Nodemailer for application email
- k6 for bounded local HTTP load testing

## Repository map

| Path | Purpose |
| --- | --- |
| `app/` | App Router pages, layouts, error/loading states, and API routes |
| `app/news-reader/` | Reader pages, profiles, favourites, article and publication views |
| `app/print-media/` | Publisher landing, profile, dashboard, analytics, wallet, publishing, and monetization pages |
| `app/api/` | Authentication, profiles, news, publishing, reviews, favourites, uploads, ads, payments, and support endpoints |
| `components/` | Shared, reader, publisher, authentication, and review UI |
| `Firebase/` and `lib/firebase-client.js` | Firebase client initialization used by the UI |
| `lib/firebase-admin.js` and `lib/serverAuth.js` | Server-side Firebase Admin initialization and role-aware ID-token verification |
| `lib/` | Pricing, Google authentication, HTML sanitization, PDF processing, and other shared utilities |
| `hooks/`, `services/`, `utils/` | Reusable client logic, service code, and utilities |
| `public/` | Static images, icons, and legal documents |
| `tests/` | Node test-runner unit tests |
| `loadtest/` | Local-only k6 smoke/load test |

## Main routes

| Route | Description |
| --- | --- |
| `/` | Reader-facing landing page |
| `/news-reader` | News-reader application |
| `/news-reader/article/[articleId]` | Article view |
| `/news-reader/publisher/[publisherId]` | Publication page and reader reviews |
| `/news-reader/favorites` | Reader's saved publications |
| `/news-reader/profile` | Reader profile and reader-authored review |
| `/print-media` | Publisher landing page with live publication data and publisher testimonials |
| `/print-media/profile` | Publisher profile, testimonial editor, publication reviews, and sign-out |
| `/print-media/dashboard` | Publisher dashboard |
| `/print-media/wallet` | Publisher wallet and payment tools |
| `/print-media/monetization` | Advertising and monetization workflows |
| `/payment` | Stripe payment flow, including eligible Apple Pay/Google Pay options |
| `/signin`, `/signup`, `/ForgotPassword` | Authentication and account recovery |

## Server APIs

The API is organized by feature rather than by a separate server project:

- **Accounts:** `/api/signup`, `/api/signin`, `/api/google-signin`, `/api/google-signup`, `/api/forgot-password`, and profile endpoints.
- **News and publishing:** `/api/news-sources`, `/api/articles`, `/api/publish-article`, `/api/manage-drafts`, `/api/rss-feeds`, and `/api/migrate-articles`.
- **Reviews and favourites:** `/api/reviews` and `/api/favorites/*`. Reader reviews and publisher testimonials use separate data sets.
- **Payments and ads:** `/api/create-payment-intent`, `/api/verify-payment`, `/api/webhooks/stripe`, `/api/activate-ad-after-payment`, and ad-management endpoints. Paystack endpoints are also present.
- **Media and AI:** `/api/upload-image`, `/api/upload-pdf`, `/api/upload-ad-media`, and `/api/ai-analyze`.
- **Operations:** analytics, subscribers, support, invoices, and administrative endpoints.

## Authentication and data boundaries

Firebase Auth provides email/password and Google sign-in. Protected API routes verify Firebase ID tokens on the server. The shared server auth helper checks the corresponding active Firestore profile for the requested role:

- `reader_<firebase-uid>` documents in `readers`
- `publisher_<firebase-uid>` documents in `publishers`

Role checks are enforced at API boundaries; hiding a page link is not treated as authorization. The current review data separation is:

- `reviews`: reader-authored reviews, including reviews of a publication.
- `publisherTestimonials`: one Press Pass testimonial per publisher account. Publishers can edit that record repeatedly; it is not shown in reader review results.

Other central Firestore data includes publishers and their nested articles/subscribers, readers and their nested favourite publications, payment records, and pending ad uploads. Review and payment writes are validated server-side.

## Publisher and reader workflows

- Reader favourites are mirrored to publisher subscriber records; the publisher landing table uses those records for its viewer count.
- The reader favorites page supports publication/date and saved-story category filters, sharing, and live paid-ad placements. Ad slots load active campaigns through `/api/ads`, honor the schedule in `lib/displayAdSchedule.js`, and record impressions/clicks through `/api/ads/analytics`; the favorites page does not display mock ads.
- Publisher landing page displays live registered publication names, at most five at a time, rotating the visible window every ten seconds. Publication names are display-only, and earnings are shown as private.
- Publisher testimonials are submitted from the publisher profile. The API keys the record by publisher ID, so a publisher edits one testimonial rather than creating duplicates.
- PDF publishing extracts text, asks the AI endpoint to identify stories, falls back to pattern-based detection if AI processing fails, and can render and upload page images through Cloudinary.
- Article HTML is sanitized before rendering in supported content views.

## Payments and wallets

Stripe Payment Intents are created server-side. Ad prices and payment metadata are validated on the server, and payment verification/webhook routes update payment and ad state. Return URLs are constrained to the current origin.

Apple Pay and Google Pay are exposed through Stripe's supported payment elements. Their buttons appear only when Stripe, the browser, and device report wallet availability. For deployment, enable the methods in Stripe, register the Apple Pay domain, and serve the site over HTTPS. A local build or k6 test does not verify a real wallet charge.

## Setup

### Requirements

- Node.js 24.15.0 or later in the Node 24 major line (required by the installed `isomorphic-dompurify` 4.8.0)
- npm
- Access to a configured Firebase project
- k6 only if you intend to run the load test

### Install and run

```powershell
npm install
npm run dev
```

Open `http://localhost:3000`.

Create `.env.local` in the project root and configure the variables needed by the features you enable. Never commit `.env.local`, service-account JSON, API secrets, or private keys.

The repository pins Node 24.15.0 in `.nvmrc` and constrains `package.json` to `>=24.15.0 <25`. Configure the deployment's Node runtime to Node 24.x at 24.15.0 or newer as well; do not override it with an older Next.js-compatible runtime.

### Environment variables

| Variable | Used for |
| --- | --- |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Firebase client configuration |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Firebase client configuration |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Firebase client configuration |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Firebase client configuration |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Firebase client configuration |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Firebase client configuration |
| `FIREBASE_PROJECT_ID` | Firebase Admin SDK |
| `FIREBASE_CLIENT_EMAIL` | Firebase Admin service-account identity |
| `FIREBASE_PRIVATE_KEY` | Firebase Admin service-account private key; preserve escaped `\n` sequences in `.env.local` |
| `FIREBASE_STORAGE_BUCKET` | Firebase Admin storage configuration |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Google sign-in credential verification |
| `NEXT_PUBLIC_APP_URL` | App links in authentication and email flows |
| `STRIPE_SECRET_KEY` | Server-side Stripe operations |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Client-side Stripe.js |
| `STRIPE_WEBHOOK_SECRET` | Stripe webhook signature verification |
| `CLOUDINARY_CLOUD_NAME` | Image/PDF page-image uploads |
| `CLOUDINARY_API_KEY` | Image/PDF page-image uploads |
| `CLOUDINARY_API_SECRET` | Image/PDF page-image uploads |
| `ANTHROPIC_API_KEY` | AI-assisted PDF story analysis |
| `EMAIL_USER` | Outgoing application email |
| `EMAIL_APP_PASSWORD` | SMTP/app-password credential |
| `PAYSTACK_SECRET_KEY` | Paystack API routes, if used |
| `ADMIN_UIDS` | Comma-separated Firebase UIDs allowed to use admin-only workflows |
| `ADMIN_EMAIL` | Optional support/operations email destination |
| `ADMIN_DASHBOARD_URL` | Optional support-ticket link target |

Only variables prefixed with `NEXT_PUBLIC_` are intended for browser exposure. Keep all other values server-side.

## Validation and tests

```powershell
npm run build
npm test
npm run test:k6
```

`npm test` runs the focused Node test suite, including server-side ad-price validation. `npm run test:k6` runs `loadtest/presspass.k6.js` against the local app, ramping to three virtual users for 30 seconds. The script checks the reader and publisher landing routes plus the public news-source and publisher-testimonial APIs. It rejects non-loopback `BASE_URL` values to avoid sending test traffic to a remote host.

Start the app before the k6 test. The default target is `http://127.0.0.1:3000`. Install k6 using the [official installation guide](https://grafana.com/docs/k6/latest/set-up/install-k6/) if it is not already available.

## Deployment and security notes

- Configure production Firebase credentials as hosting secrets; never put service-account private keys in source control.
- Rotate any service-account key that was ever committed. Deleting a key from the current checkout does not revoke it.
- Configure Firestore security rules for all direct client SDK access; server-side API checks do not replace database rules.
- Serve production traffic over HTTPS. The Next.js configuration adds HSTS, `X-Content-Type-Options`, `X-Frame-Options`, and a strict referrer policy.
- Configure Stripe webhook secrets and payment methods in the correct Stripe environment (test or live).
- A successful local build or k6 run is not a substitute for Firebase/Stripe integration testing, production load testing, or device-specific Apple Pay/Google Pay checks.

## Further documentation

- [Implementation and test report](./PROJECT_REPORT.md)
- [Email setup guide](./EMAIL_SETUP.md)
- [Legacy technical notes](./TECHNICAL_DOCUMENT.md) (verify version-specific details against this README and the current source)
