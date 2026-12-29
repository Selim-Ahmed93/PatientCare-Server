# PatientCare Backend

Express 5 + MongoDB REST API for the PatientCare Healthcare Appointment Platform. It provides BetterAuth authentication, public doctor discovery, doctor verification, availability slots, appointment booking with payment holds, Stripe Checkout and webhooks, Gemini AI chat, dashboards/analytics, and administrator operations with audit logging.

This documentation describes the current source code in this directory. It is the backend-specific companion to the root [README](../README.md) and the [frontend README](../frontend/README.md). Some older design notes in [`../documentation/`](../documentation/) describe planned features or older environment-variable names; the source code and these READMEs are authoritative for current behavior.

## Stack and structure

- Node.js `>=20`, ES modules (`"type": "module"`)
- Express `5`, MongoDB Node driver `7`
- BetterAuth `1.7` with MongoDB adapter (`@better-auth/mongo-adapter`)
- Stripe SDK, `@google/genai`, AWS SDK v3 S3 client/presigner
- Helmet, CORS, Morgan (development request logging), Multer, `file-type`, `express-rate-limit`
- `nodemon` for development

```text
Backend/
├── scripts/                 # Manual verification/integration scripts (no npm test script)
├── src/
│   ├── config/              # env validation, MongoDB, BetterAuth, Stripe, S3, Gemini
│   ├── constants/           # USER_ROLES and ACCOUNT_STATUS
│   ├── controllers/         # Express route handlers
│   ├── database/            # collection names, initialization, indexes/migrations, seeds
│   ├── middlewares/         # authentication, role checks, upload, AI rate limit, errors
│   ├── routes/              # Route groups mounted in src/app.js
│   ├── services/            # Business logic and integrations
│   ├── utils/               # Shared helpers
│   ├── validators/          # Request-body and query validation
│   ├── workers/             # Appointment hold expiration worker
│   ├── app.js               # Express app, middleware order, route mounts
│   └── server.js            # Startup and graceful shutdown lifecycle
├── .env.example             # Variable names and non-secret local defaults/placeholders
└── package.json
```

## Prerequisites

- Node.js `>=20` and npm.
- A MongoDB deployment that supports transactions: a replica set or sharded cluster. Startup deliberately verifies transaction/topology support and fails if the deployment cannot support it (a standalone `mongod` is not sufficient).
- Google OAuth credentials. `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are required by environment validation even if you mainly test email/password auth.
- Optional integrations:
  - Stripe secret key and webhook signing secret for checkout, payment confirmation, and refunds.
  - Google Gemini API key for the AI assistant.
  - AWS region/bucket plus credentials (explicit or from the AWS provider chain) for verification-document uploads.

## Setup and running

1. Install dependencies:

   ```bash
   cd Backend
   npm install
   ```

2. Create `Backend/.env` from `Backend/.env.example` and fill in values. Never commit `.env` or real secrets. The example file contains only placeholders/defaults.

3. Start development mode (nodemon):

   ```bash
   npm run dev
   ```

   Or production start:

   ```bash
   npm start
   ```

   `npm start` runs `node src/server.js`. There is no build step.

4. Verify the API:

   - `GET http://localhost:5000/` returns a welcome JSON response.
   - `GET http://localhost:5000/api/v1/health` pings MongoDB and returns server/database status.

### Startup sequence

`src/server.js` loads and validates environment variables, then:

1. Connects to MongoDB and verifies that the deployment supports transactions (replica set/sharded topology).
2. Initializes the custom collections and runs index/migration setup.
3. Seeds the initial departments if they are absent: **Cardiology, Neurology, Pediatrics, Dermatology, Orthopedics, General Medicine**.
4. Initializes BetterAuth with the MongoDB adapter.
5. Starts the Express HTTP server on `PORT` (default `5000`).
6. Starts the appointment-expiration worker (runs immediately, then every 60 seconds).
7. Registers `SIGINT`/`SIGTERM` handlers for graceful shutdown (stops the worker, closes the HTTP server, and closes MongoDB connections).

## Environment variables

Variable names and behavior come from `src/config/env.js` and `.env.example`.

| Variable | Required | Default / behavior |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB connection string for a replica set/sharded cluster. Treat as a secret. |
| `DB_NAME` | Yes | Database name used by the app and BetterAuth. |
| `BETTER_AUTH_SECRET` | Yes | BetterAuth signing secret; validation requires at least 32 characters. Treat as a secret. |
| `BETTER_AUTH_URL` | Yes | Public backend origin used by BetterAuth (e.g. scheme, host, and port; no `/api/v1` path). |
| `GOOGLE_CLIENT_ID` | Yes | Google OAuth client ID. |
| `GOOGLE_CLIENT_SECRET` | Yes | Google OAuth client secret. Treat as a secret. |
| `PORT` | No | `5000`. |
| `NODE_ENV` | No | `development`. Production enables secure BetterAuth cookies and hides detailed 500 error messages. |
| `FRONTEND_URL` | No | `http://localhost:3000`. Used as the single allowed CORS origin, BetterAuth trusted origin, and base for Stripe success/cancel redirect URLs. |
| `GEMINI_API_KEY` | No | Empty by default. If empty, `POST /api/v1/ai/chat` returns `503` with code `GEMINI_NOT_CONFIGURED`. Treat as a secret. |
| `GEMINI_MODEL` | No | `gemini-3.8-flash` as defined in source. |
| `STRIPE_SECRET_KEY` | No | Empty by default. Stripe operations report that Stripe is not configured when empty. Treat as a secret. |
| `STRIPE_WEBHOOK_SECRET` | No | Empty by default. When empty, `POST /api/v1/payments/webhook` returns `503`. Treat as a secret. |
| `STRIPE_CURRENCY` | No | `bdt`. Intended to be a lowercase currency code for Stripe. |
| `AWS_REGION` | No | S3 is enabled only when both `AWS_REGION` and `AWS_S3_BUCKET` are set. |
| `AWS_S3_BUCKET` | No | Private bucket for verification documents. |
| `AWS_ACCESS_KEY_ID` | No | Optional explicit AWS access key ID; if access key + secret key are not both provided, the AWS SDK default credential provider chain is used. Treat as a secret. |
| `AWS_SECRET_ACCESS_KEY` | No | Optional explicit AWS secret access key. Treat as a secret. |
| `AWS_SESSION_TOKEN` | No | Optional AWS session token for temporary credentials. Treat as a secret. |

> Note: older notes in `documentation/10-environment-configuration.md` mention `MONGODB_DATABASE`, `CLIENT_URL`, and ImgBB variables. Current source does **not** use those names; it uses `DB_NAME`, `FRONTEND_URL`, and AWS S3 settings.

## Data model and initialization

Custom application collections (from `src/database/collection-names.js`):

- `doctorProfiles`
- `departments`
- `availabilitySlots`
- `appointments`
- `payments`
- `stripeWebhookEvents`
- `prescriptions`
- `ratings`
- `supportTickets`
- `adminAuditLogs`

BetterAuth stores its users and sessions in the same `DB_NAME` database (including the `user` collection). The startup initialization creates the custom collections, indexes, and any migrations; the six seed departments are inserted only when missing.

Key status values used by the API:

- User roles: `USER`, `OPERATOR`, `ADMIN`
- Account statuses: `ACTIVE`, `SUSPENDED`
- Doctor verification statuses: `PENDING`, `APPROVED`, `REJECTED`
- Doctor account statuses: `ACTIVE`, `SUSPENDED`
- Slot statuses: `AVAILABLE`, `HELD`, `BOOKED`, `CANCELLED`
- Consultation modes: `ONLINE`, `IN_PERSON`
- Appointment statuses: `PENDING_PAYMENT`, `CONFIRMED`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`, `EXPIRED`
- Payment statuses: `PENDING`, `PAID`, `FAILED`, `REFUNDED`
- Refund statuses: `PENDING`, `SUCCEEDED`, `FAILED`

## Authentication, authorization, and security

- **BetterAuth** handles registration, email/password login, Google OAuth, sessions, and sign-out under `/api/auth/*`; the Node handler is mounted before body parsers. Email/password requires 6–128 characters with at least one uppercase and one lowercase letter. Google OAuth is configured from `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`. Sessions last 7 days and update at most once per day. Cookies are secure when `NODE_ENV=production`.
- **User records** include custom fields `role` (default `USER`), `status` (default `ACTIVE`), `phone`, and `bio`. Only an administrator or direct database bootstrap changes roles; public registration cannot choose a role.
- **API authentication** uses a middleware that resolves the BetterAuth session from request headers and attaches `req.auth.user`. Protected routes then use role authorization (`USER`, `OPERATOR`, or `ADMIN`). Suspended/inactive accounts are rejected by the auth middleware.
- **Own profile** endpoints `GET/PATCH /api/v1/auth/me` allow the authenticated user to read their profile and update only `name` (2–80 chars), `phone` (optional, 7–15 digits, common formatting allowed), and `bio` (max 500 chars). Role/status/email cannot be updated through this endpoint.
- **CORS** allows only `FRONTEND_URL` with credentials enabled. **Helmet** sets security headers. JSON and URL-encoded bodies are limited to `1 MB`; the Stripe webhook route receives the raw JSON body before these parsers.
- **Error format**: successful responses generally use `{ success: true, message, data }`; errors use `{ success: false, message }` and, where applicable, a `code`. Validation errors return `400`, unauthenticated `401`, forbidden `403`, missing `404`, state conflicts `409`, rate limit `429`, and unexpected failures `500` (generic message in production).

### Bootstrapping accounts

- No users or administrators are seeded. New accounts default to `USER` / `ACTIVE`.
- To create the first administrator: register normally, then set the `role` field of that document in the MongoDB `user` collection to `ADMIN` (for example through Atlas Data Explorer or Compass). Subsequent admin management is available through `/api/v1/admin/users`.
- To create a doctor/operator: register normally, then as that user `POST /api/v1/doctors/me` to create a doctor profile, upload at least one verification document via `POST /api/v1/doctors/me/verification-documents`, and have an administrator approve the application through the admin verification endpoints. Approval sets the profile to approved/verified and updates the linked user to `OPERATOR`.

## API overview

Base path for REST APIs: `/api/v1`. BetterAuth is mounted at `/api/auth/*`. All endpoints below are prefixed with `/api/v1` unless noted.

### Auth, health, profile

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /` (no prefix) | Public | API welcome message |
| `GET /health` | Public | MongoDB ping health check |
| `GET/PATCH /auth/me` | Authenticated | Read/update own profile (`name`, `phone`, `bio`) |
| `/api/auth/*` | Public/session | BetterAuth email/password + Google OAuth, session, sign-out |

### Departments

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /departments` | Public | List departments (active public listings) |
| `GET /departments/:departmentId` | Public | Department details |
| `POST /departments` | `ADMIN` | Create department |
| `PATCH /departments/:departmentId` | `ADMIN` | Edit department |
| `DELETE /departments/:departmentId` | `ADMIN` | Soft-deactivate department (`isActive: false`); hidden from public listings |

### Doctors and verification

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /doctors` | Public | Approved/active doctor catalog. Query: `departmentId`, `minFee`, `maxFee`, `city`, `state`, `country`, `search`, `sort` (`fee_asc`, `fee_desc`, `rating`, `experience`, `newest`), `page`, `limit`. Only approved/active doctors whose linked user is an active `OPERATOR` and whose department is active are returned. |
| `GET /doctors/:doctorId` | Public | Approved/active doctor detail; accepts profile `_id` or linked `userId`. |
| `GET/POST/PATCH /doctors/me` | `USER`, `OPERATOR` | Get/create/update own doctor profile. Create/update fields: `professionalTitle`, `specialization`, `departmentId`, `qualifications[]`, `experienceYears`, `licenseNumber`, optional `clinicName`, `consultationFee`, `consultationModes[]` (`ONLINE`/`IN_PERSON`), and `location` (`city`, optional `state`, `country`). |
| `POST /doctors/me/verification-documents` | `USER`, `OPERATOR` | Multipart upload (`document` file, `documentType` text field). Accepted only while the profile is `PENDING` and `ACTIVE`. Max 5 MB; PDF/JPEG/PNG MIME and binary signature must match. Stored privately in S3 under `doctor-verification/<sha256-user-prefix>/<uuid>.<ext>` with AES256 encryption; metadata is added to the profile. Requires S3 configuration. |
| `GET /doctors/me/verification-status` | `USER`, `OPERATOR` | Own verification/account status without exposing private S3 references. |

### Slots

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /slots/available` | Public | Browse future `AVAILABLE` slots for active approved doctors. Filters: `date`, `departmentId`, `consultationMode`, `doctorId`; pagination `page`/`limit` (limit 1–50, default 10). |
| `GET /slots/doctor/:doctorId` | Public | Available future slots for a doctor; accepts the doctor profile `_id` or linked user id. |
| `GET /slots/me` | `OPERATOR` | List own slots (requires approved/active doctor profile). |
| `POST /slots` | `OPERATOR` | Create slot. Body accepts only `startAt`, `endAt`, `timeZone` (valid IANA zone), `consultationFee` (positive), and `consultationMode` (`ONLINE`/`IN_PERSON`). |
| `PATCH /slots/:slotId` | `OPERATOR` | Update own future `AVAILABLE` slot. |
| `DELETE /slots/:slotId` | `OPERATOR` | Cancel own `AVAILABLE` slot (sets status to `CANCELLED`). |

Slot create and update operations run in MongoDB transactions with a per-doctor write lock and reject past/invalid times, overlaps, or non-editable states. Slot cancellation also runs in a transaction and changes an own `AVAILABLE` slot to `CANCELLED`; it does not enforce the future-time check.

### Appointments

| Method and path | Access | Purpose |
| --- | --- | --- |
| `POST /appointments` | `USER` | Book an available slot. Atomically creates a `PENDING_PAYMENT` appointment and moves the slot to `HELD` for 10 minutes. |
| `GET /appointments/me` | `USER` | List own appointments. Query: `page`, `limit` (1–100), optional `status`. |
| `PATCH /appointments/:appointmentId/cancel` | `USER` | Cancel own reservation that is still `PENDING_PAYMENT`; releases the held slot. |
| `GET /appointments/:appointmentId` | `USER`, `OPERATOR`, `ADMIN` | Appointment details for the owning patient, assigned doctor, or admin. |
| `GET /appointments/doctor/me` | `OPERATOR` | List the doctor's appointments (statuses include queue statuses `CONFIRMED`, `IN_PROGRESS`). |
| `PATCH /appointments/:appointmentId/start` | `OPERATOR` | Move assigned appointment `CONFIRMED` → `IN_PROGRESS`. |
| `PATCH /appointments/:appointmentId/complete` | `OPERATOR` | Move assigned appointment `IN_PROGRESS` → `COMPLETED`. |

A background worker (`src/services/appointment-expiration.service.js`) runs at startup and every 60 seconds, processing batches of up to 100. In a transaction, expired `PENDING_PAYMENT` appointments become `EXPIRED` and their `HELD` slots return to `AVAILABLE`.

### Payments and webhooks

| Method and path | Access | Purpose |
| --- | --- | --- |
| `POST /payments/checkout-session` | `USER` | Create or reuse a Stripe Checkout Session for the authenticated patient's pending-payment appointment. Uses payment mode, the consultation fee line item, metadata (`paymentId`, `appointmentId`, `patientId`), `client_reference_id=paymentId`, 30-minute session expiry, and an idempotency key. Redirect URLs are `${FRONTEND_URL}/payment/success?session_id={CHECKOUT_SESSION_ID}` and `${FRONTEND_URL}/payment/cancel`. Stripe failures do not mark the payment failed; the appointment hold still governs expiration. |
| `GET /payments/me` | `USER` | List the patient's payment records/attempts and refunds. |
| `POST /payments/webhook` | Public, signature-verified | Raw-body Stripe webhook with signature verification. Returns `503` if Stripe/webhook secret is unset, `400` for invalid signature/request, and `500` on processing failure. |

Webhook behavior:

- Events are deduplicated in `stripeWebhookEvents` inside the same MongoDB transaction that processes state changes.
- Handled events: `checkout.session.completed` and `checkout.session.async_payment_succeeded` (only when `payment_status === "paid"`), `checkout.session.expired` and `checkout.session.async_payment_failed`, `refund.created`, `refund.updated`, `refund.failed`, and `charge.refunded`.
- A verified paid checkout marks the payment `PAID` and confirms the appointment/slot. Failed/expired checkout moves a still-pending payment to `FAILED` and clears the appointment's active payment lock; the expiration worker remains responsible for expired appointment hold and slot cleanup. Refund events reconcile refund state, including marking payments that require manual reconciliation when data conflicts.

Payment/refund state can be updated both by these verified Stripe webhooks and by the synchronous admin refund flow (`POST /api/v1/admin/payments/:paymentId/refund`), which records the immediate Stripe refund result while later refund state changes are reconciled through webhooks.

### Patient and operator dashboards

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /patients/dashboard` | `USER` | Patient appointment summary/statistics |
| `GET /patients/appointments/upcoming` | `USER` | Upcoming/current appointments |
| `GET /patients/appointments/history` | `USER` | Appointment history |
| `GET /operators/dashboard` | `OPERATOR` | Doctor/operator dashboard summary |
| `GET /operators/analytics` | `OPERATOR` | Doctor/operator analytics |

Analytics endpoints accept optional `startDate` and `endDate` only; they must be provided together and the range cannot exceed 366 days.

### AI assistant

| Method and path | Access | Purpose |
| --- | --- | --- |
| `POST /ai/chat` | `USER` | Gemini health-information chat with safety-focused prompt/output, active-department suggestion, recommended available doctors/slots, and a fixed medical disclaimer. Rate-limited to 10 requests per 15 minutes per authenticated user ID. Body requires `message`, max 2000 chars; control characters are rejected. Returns `conversationId: null` (stateless). Returns `503` code `GEMINI_NOT_CONFIGURED` when `GEMINI_API_KEY` is unset. |

### Admin APIs

All admin routes require an authenticated active `ADMIN`.

| Method and path | Purpose |
| --- | --- |
| `GET /admin/stats` | Platform totals: users, doctors, appointments, payment totals |
| `GET /admin/analytics` | Appointment/payment trends and breakdowns (optional paired date range, max 366 days) |
| `GET /admin/users`, `GET /admin/users/:userId` | List/filter/detail users |
| `PATCH /admin/users/:userId/role` | Body `{ role, reason? }`. Safeguards: cannot modify own account; last active admin cannot be demoted; assigning `OPERATOR` requires an approved active doctor profile. |
| `PATCH /admin/users/:userId/status` | Body `{ status, reason? }`. Safeguards: cannot modify own account; last active admin cannot be suspended. |
| `GET /admin/doctors/pending`, `GET /admin/doctors/:doctorId` | Pending applications and application details/short-lived signed document URLs |
| `PATCH /admin/doctors/:doctorId/approve` | Approve pending application; enables profile/verification and sets linked user to `OPERATOR`/`ACTIVE` |
| `PATCH /admin/doctors/:doctorId/reject` | Reject application with required reason |
| `PATCH /admin/doctors/:doctorId/suspend` | Suspend approved doctor and linked user account; optional reason |
| `PATCH /admin/doctors/:doctorId/reactivate` | Reactivate suspended doctor and linked user when state allows |
| `GET /admin/appointments` | List appointments with pagination/status/doctor/patient filters |
| `GET /admin/payments`, `GET /admin/payments/:paymentId` | List/detail payments including refund and reconciliation fields |
| `POST /admin/payments/:paymentId/refund` | Full Stripe refund for an eligible paid payment; optional `reason` |
| `GET /admin/audit-logs` | Paginated audit logs. Filters: `action`, `targetType` (`USER`, `DOCTOR_PROFILE`, `PAYMENT`), `adminId`, `targetId`, `startDate`, `endDate`; `page` default 1, `limit` default 20 (max 100). |

Admin doctor actions and user role/status changes write records to `adminAuditLogs` with before/after state and optional reason. Refund audit records (`PAYMENT_REFUNDED`) are written only for confirmed successful refunds; pending, failed, or unconfirmed refund attempts do not create audit records.

### Doctor verification storage details

- `POST /api/v1/doctors/me/verification-documents` uses Multer memory storage with a 5 MB limit and a single file field `document` plus text field `documentType` (2–80 chars).
- Allowed types are PDF, JPEG, and PNG; the declared MIME type must match the detected binary signature.
- Objects are stored in S3 with key `doctor-verification/<sha256-user-prefix>/<uuid>.<ext>`, AES256 server-side encryption, private cache control, and attachment content disposition.
- Admin document views use signed GET URLs that expire after 300 seconds. Private S3 keys are not returned by the doctor's verification-status endpoint.

## Manual verification scripts

There is no automated test script in `package.json`. `scripts/` contains ad-hoc Node.js verification scripts. Review each script before running; they use environment variables from `.env`/the process and may connect to the configured MongoDB cluster. Some use isolated temporary database names, while others create/clean up test records in the configured database. **Never run them against production data.** Some require a running backend, valid Stripe/Gemini configuration, or seeded test data.

| Script | Focus |
| --- | --- |
| `test-transactions.js` | MongoDB transaction support |
| `test-doctor-catalog.js` | Public doctor catalog filtering/sorting/pagination |
| `test-slot-concurrency.js` | Concurrent overlapping-slot protection |
| `test-slot-consultation-mode.js` | Slot consultation-mode validation/filtering |
| `test-slot-public-doctor-filter.js` | Public slots for approved doctors |
| `test-appointment-expiration.js` | Hold expiration/release behavior |
| `test-payment-webhook.js` | Payment webhook processing |
| `test-signed-webhook.js` | Signed webhook handling (requires running server and webhook secret) |
| `test-admin-id-mismatch.js` | Admin identifier consistency checks |
| `test-admin-payment-reconciliation.js` | Admin payment reconciliation |
| `test-admin-user-status-sync.js` | Admin user/doctor status synchronization |
| `test-ai-integration.js` | AI chat integration behavior |
| `test-gemini-connection.js` | Gemini connectivity (requires API key) |
| `test-analytics.js` | Analytics endpoints/date-range validation |

Example:

```bash
cd Backend
node scripts/test-transactions.js
node scripts/test-doctor-catalog.js
node scripts/test-appointment-expiration.js
```

## Deployment notes

No production URLs or credentials are stored in this repository; use placeholders such as `https://<backend-domain>` and `https://<frontend-domain>` in deployment configuration.

1. Provision a MongoDB replica set or sharded cluster and create the application database/user.
2. Deploy this directory to a Node.js host that keeps the process running behind HTTPS. Install production dependencies (`npm ci --omit=dev`) and start with `npm start`.
3. Set all required variables (`MONGODB_URI`, `DB_NAME`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`), plus `NODE_ENV=production`, `FRONTEND_URL=https://<frontend-domain>`, and optional Stripe/Gemini/S3 variables. Set `PORT` if the host requires it.
4. Set `BETTER_AUTH_URL` to the public backend origin and register the Google OAuth authorized origin/redirect URIs for that origin. `FRONTEND_URL` must match the deployed frontend origin exactly (CORS, BetterAuth trusted origin, and Stripe redirects all use it).
5. In Stripe, configure the webhook endpoint as `https://<backend-domain>/api/v1/payments/webhook` with the eight handled events listed above, and set `STRIPE_WEBHOOK_SECRET` to its signing secret.
6. For verification uploads, use a private S3 bucket and either explicit AWS credentials or an instance/task role. Grant only the required object permissions in the verification-document prefix.
7. Use `GET https://<backend-domain>/api/v1/health` as a health check.

## Known backend gaps / operational notes

- No automated unit/integration test framework or `npm test` script is configured; verification is via startup/health checks, frontend checks, and the manual scripts above.
- The seed data includes departments only. There are no seeded users, doctors, slots, appointments, or demo credentials.
- The checkout, webhook, refund, verification-upload, and AI chat paths depend on external services configured through the optional variables above; without them those endpoints are unavailable or return configuration/validation errors rather than fake success.
- `prescriptions`, `ratings`, and `supportTickets` collections are initialized, but no API routes for those features are mounted in the current source. This matches the current frontend as well.
