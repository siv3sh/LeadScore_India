# LeadScore (also LeadAI)

AI-powered lead scoring for D2C brands and local service businesses in India. Upload your leads as a CSV or Excel file, get conversion scores, and prioritize your outreach.

## What It Does

- **Upload CSV leads** — drag-and-drop your lead data, map columns to the expected schema
- **ML scoring** — a logistic regression model trained on your data scores each lead 0-100 by conversion probability
- **Prioritized dashboard** — filter by priority (High/Medium/Low) and source, sort by score
- **Suggested actions** — each lead gets a recommended next step ("Call today", "Send WhatsApp offer", etc.)
- **CSV export** — download the scored, filtered view
- **Subscription plans** — Starter (₹1,999/mo), Growth (₹4,999/mo), Pro (₹6,999/mo) via Razorpay

## Tech Stack

- **Frontend**: React + TypeScript + Vite + Tailwind CSS
- **Backend**: Supabase (PostgreSQL, Auth, Edge Functions)
- **ML**: Pure-TypeScript logistic regression with gradient descent (runs in-browser)
- **Payments**: Razorpay (INR) via Supabase Edge Functions

## Local Development

```bash
npm install
npm run dev
```

The Supabase URL and anon key are pre-configured in `.env`. The app runs at `http://localhost:5173`.

## Environment Variables

| Variable | Description |
|----------|-------------|
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase anon key |

For Razorpay (configured as edge function secrets, not in `.env`):
- `RAZORPAY_KEY_ID` — Your Razorpay key ID
- `RAZORPAY_KEY_SECRET` — Your Razorpay key secret

## Razorpay Setup (Test Mode)

1. Create a Razorpay account at [razorpay.com](https://razorpay.com)
2. Go to **Settings → API Keys** and generate test mode keys
3. Set the edge function secrets:
   ```
   supabase secrets set RAZORPAY_KEY_ID=rzp_test_xxx
   supabase secrets set RAZORPAY_KEY_SECRET=xxx
   ```
   (Or use the Supabase dashboard → Edge Functions → Secrets)
4. The checkout flow uses Razorpay's standard checkout.js — test with card number `4111 1111 1111 1111`, any future expiry, any CVV

## CSV Format

### Required Columns
| Column | Type | Description |
|--------|------|-------------|
| `name` | string | Lead/customer name |
| `phone` | string | Phone number |
| `source` | string | Facebook, Instagram, Google, Referral, Walk-in, WhatsApp, Website, Justdial, IndiaMART or other |
| `created_at` | date | When the lead came in. 15/08/2026 is read day-first |
| `order_value` | float | Total order value (can be 0) |
| `num_orders` | int | Number of orders placed |
| `status` | string | Outcome: converted / not converted / no response / open (CSV: `won`, `lost`, `no_response`, `unknown`) |

### Optional Columns
| Column | Type | Description |
|--------|------|-------------|
| `lead_id` | string | Unique lead ID (auto-generated if missing) |
| `last_contacted_at` | timestamp | Last contact date |

You can download a sample CSV template from the upload modal.

## Scoring Logic

- **Past results**: every settled lead (converted, not converted, no response) in the file and in the workspace's earlier uploads
- **Model**: logistic regression on source, weekday and time, anchored to a starting belief that referrals and walk-ins convert better. The anchor counts for about 15 past leads, so real results soon outweigh it
- **Lead age** adjusts open leads by a fixed amount and is never learned: settled leads are always older than the ones being ranked
- **Order value, order count and last contact** are never used: they are recorded because a lead converted
- **Too few results** (under 10, or under 2 of either outcome): ranked by source and age, and no prediction is shown
- **Priority**: among open leads, the top 20% are High and the next 30% Medium
- **Update ranking** scores a list again using the results marked in the app

## Subscription Plans

| Plan | Price | Lead Limit |
|------|-------|------------|
| Free Trial | ₹0 | 100/month |
| Starter | ₹1,999/mo | 1,000/month |
| Growth | ₹4,999/mo | 10,000/month |
| Pro | ₹6,999/mo | 50,000/month |

Each payment covers 30 days. New leads are refused 3 days after a plan ends; existing leads stay usable.

## Deployment

Deploy in this order. The app writes columns that the migration adds.

1. **Database**: `supabase db push`, or run any new file in `supabase/migrations/` in the SQL editor
2. **Functions**: `supabase functions deploy`
3. **Payment webhook**: in Razorpay, add a webhook for `payment.captured` pointing to
   `https://<project>.supabase.co/functions/v1/razorpay-webhook`, then
   `supabase secrets set RAZORPAY_WEBHOOK_SECRET=<the same secret>`
4. **App**: merge to `main`; Vercel builds it
5. **Email**: set up custom SMTP in Supabase Auth, or sign-up and password-reset emails may not reach customers

### Architecture

```
src/
  lib/
    supabase.ts     — Supabase client singleton
    auth.ts         — useAuth hook
    csvParser.ts    — CSV parsing, column mapping, sample generation
    ml.ts           — Logistic regression model (train, predict, score)
    api.ts          — Upload processing, lead fetching, CSV export
  contexts/
    AuthContext.tsx — Auth state, workspace/subscription loading
  pages/
    AuthPage.tsx    — Sign in / sign up
    Dashboard.tsx   — Main dashboard with upload, table, filters
    AdminPage.tsx   — Accounts and manual plan changes
  types/
    index.ts        — Shared types and plan definitions

supabase/
  functions/
    _shared/razorpay.ts — Payment rules shared by the functions below
    razorpay-checkout/  — Creates Razorpay order
    razorpay-verify/    — Activates the plan from the browser after payment
    razorpay-webhook/   — Activates it from Razorpay if the browser closed
    fetch-sheet-csv/    — Downloads a shared Google Sheet
```
