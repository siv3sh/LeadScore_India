# LeadScore (formerly LeadAI)

Tells a small Indian business who to message today. Add enquiries from Excel, CSV or a Google Sheet and get a short daily list: likeliest people first, the WhatsApp message written, and follow-ups brought back on the right day.

## How it works

- **Today** shows up to 20 people (each business picks the number). Due follow-ups come first, then new people by rank.
- Tapping **WhatsApp** or **Call** records the contact and schedules a follow-up in 2 days. The answer (bought, not interested, no answer, later) changes that. After three tries without a reply, the person leaves the list. Opening the chat again on the same day is the same try.
- **Ranking** (`src/lib/ml.ts`) is a logistic regression on source and timing, anchored to a starting belief that referrals and walk-ins buy more often. Age, past purchases, earlier silence and the customer's own words (`src/lib/words.ts`: "need it this week", "just checking", in English, Hindi and Malayalam) adjust it. It runs after an import and once a day, so the order stays put while people work.
- One record per phone number per business. Importing a list again updates people and keeps work done in the app.
- Only people to contact count towards the plan. Past results (bought or not interested) are free. Someone from the enquiry form or an ad who is marked fake gives their place back.

## Stack

| Part | Where |
|---|---|
| Web app: React, TypeScript, Vite, Tailwind | `src/` |
| API: Hono on one Vercel function | `server/`, entry in `api/index.ts` |
| Database: MongoDB | collections and indexes in `server/db.ts` |
| Payments: Razorpay | `server/billing.ts` |
| Password and morning emails: Brevo (or Resend) | `server/mail.ts` |
| Google sign-in | `server/google.ts` |

The browser never talks to the database. Every query in `server/leads.ts` is limited to the signed-in account.

## Run it locally

Needs Node 22+ and MongoDB 7 or 8.

```bash
npm install
cp .env.example .env
npm run dev:api   # API on :8787
npm run dev       # app on :5173
```

## Tests

```bash
npm run typecheck && npm run lint
TEST_MONGODB_URI=mongodb://localhost:27017 npm test
```

API tests are skipped without `TEST_MONGODB_URI`. They empty a database called `leadscore_test`, so never point them at a server that holds real data under that name.

## Leads from Meta ads

Customers connect their Page in Settings, and `server/meta.ts` adds each new lead from their ad forms. It stays off until `META_APP_ID`, `META_APP_SECRET` and `META_VERIFY_TOKEN` (any long random text) are set. In the Meta app:

1. Add `https://<domain>/api/meta/callback` as a valid OAuth redirect address.
2. Under Webhooks, choose **Page**, enter `https://<domain>/api/meta/webhook` and the verify token, and subscribe to `leadgen`.
3. For Facebook Login for Business, save a configuration with the permissions in `SCOPES` and set `META_CONFIG_ID`.
4. In the same product's settings, enter `https://<domain>/api/meta/deauthorize` as the deauthorize callback, so owners are told when Facebook access is removed.
5. Until Meta approves the app, only people with a role in it can connect.

A Meta app has one webhook address for Pages, so develop and production need an app each.

## Test accounts

`SEED_PASSWORD=<your choice> npm run seed-dev` makes one account per role in the develop database (`admin@example.com`, `trial@example.com` and so on, listed in `server/seed.ts`), or resets them. It refuses to run against production. This repository is public, so keep the password out of it.

## Going live

1. **MongoDB Atlas**: create a cluster in Mumbai (`ap-south-1`), a database user with a strong password, and under Network Access allow `0.0.0.0/0` (Vercel has no fixed addresses). Turn on backups once customers depend on it.
2. **Vercel environment variables**: everything in `.env.example`. Use `MONGODB_DB=leadscore` for Production and `leadscore_dev` for Preview. The API refuses to run if the two are mixed up. Safer still, give each its own database user, so the Preview `MONGODB_URI` cannot open production data. `APP_URL` is the public address without a trailing slash.
3. **Brevo**: verify the sending domain, then set `BREVO_API_KEY` and `EMAIL_FROM`. Turn off Brevo's blocking of unknown IP addresses for the API, since Vercel has no fixed ones. The morning email goes out with the daily cron job, which Vercel runs for Production only.
   **Google sign-in**: make an OAuth client of type Web application, add `https://<domain>/api/auth/google/callback` as a redirect address, and set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. While the Google app is in Testing, only its listed test users can sign in.

   Vercel applies changed variables only to new deployments, so redeploy after setting any of these.
4. **Razorpay**: set the live keys, then add a webhook for `payment.captured` to `https://<domain>/api/billing/webhook` and put its secret in `RAZORPAY_WEBHOOK_SECRET`.
5. Merge to `main`. The function runs in Mumbai (`bom1` in `vercel.json`), next to the database.
6. Sign up with your own email, then make that account an admin: `npm run make-admin -- you@example.com` with `MONGODB_URI` and `MONGODB_DB` in `.env` pointing at production.

Accounts from the Supabase version are not carried over: passwords and data live in the old project. Those customers sign up again and add their list.
