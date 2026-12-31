# Expense SaaS

[![CI](https://github.com/Subit8412/expense-saas/actions/workflows/ci.yml/badge.svg)](https://github.com/Subit8412/expense-saas/actions/workflows/ci.yml)

Multi-tenant expense approval. Employees photograph receipts on their phone, a background job reads them, and managers approve and track reimbursement on the web.

![Expenses dashboard](docs/screenshots/Expenses.PNG)

| Sign in | Reports | Activity log |
| --- | --- | --- |
| ![Sign in page](docs/screenshots/Login.PNG) | ![Reports page](docs/screenshots/Reports.PNG) | ![Activity log](docs/screenshots/Activity.PNG)  |

### Mobile app

<p>
  <img src="docs/screenshots/Mobile.jpg" alt="Mobile app" width="280">
  <img src="docs/screenshots/Mobile1.jpg" alt="Mobile app, second screen" width="280">
</p>

## Features

- Admin, manager and employee roles inside separate organizations
- Short-lived access tokens with rotating refresh tokens and reuse detection
- Approval workflow in which nobody can review their own expense
- Direct-to-storage receipt uploads using signed URLs
- Background receipt reading (Gemini) that the employee confirms before submitting
- Spending reports, CSV export and an audit log
- Free and Pro plans with a **simulated** payment provider (no money moves)

## Architecture

```mermaid
flowchart LR
  M[Mobile: Expo] --> A[API: Fastify]
  W[Web: React] --> A
  M -->|signed upload| S[(S3 storage)]
  W -->|signed view| S
  A --> P[(PostgreSQL)]
  A -->|job| R[(Redis)]
  R --> K[OCR worker]
  K --> S
  K --> G[Gemini]
  K --> P
```

TypeScript monorepo (pnpm and Turborepo). Zod schemas in `packages/shared` are used for validation by the API and mobile app.

## Design decisions

- **Tenant isolation:** the organization comes from the signed token, never from the request body. Other organizations' expenses return 404.
- **Concurrency:** status changes are conditional updates, so two reviewers cannot both approve.
- **Audit trail:** each change and its log entry share one transaction.
- **Money:** stored as integer minor units. Currencies are never added together.
- **Webhooks:** HMAC signature over the raw body, a time limit, and idempotent event handling.

## Run it locally

Needs Node 24, pnpm and Docker.

```bash
pnpm install
cp apps/api/.env.example apps/api/.env   # Windows: copy apps\api\.env.example apps\api\.env
```

Fill in `apps/api/.env`:

```
DATABASE_URL=postgres://postgres:postgres@localhost:5433/expense
JWT_SECRET=any-long-random-string
MOCKPAY_WEBHOOK_SECRET=another-long-random-string
GEMINI_API_KEY=your-key   # only needed for receipt reading
```

```bash
docker compose up -d
pnpm --filter api exec drizzle-kit migrate
pnpm --filter api seed
pnpm turbo dev --filter=api --filter=web
```

Open http://localhost:5173. Demo accounts are `admin@demo.test`, `manager@demo.test` and `employee@demo.test`, all with password `Password123!` (local use only).

For the mobile app, run `pnpm --filter mobile start` and open it in Expo Go on the same network.

## Tests

```bash
pnpm --filter api test
```

Covers tenant isolation, approval rules, refresh token reuse and forged webhooks.

## Known limitations

- Not deployed yet
- Tenant isolation is enforced in application code, without database row-level security
- The OCR worker runs inside the API process
- Lists show the latest 100 records
- Amounts assume two decimal places
