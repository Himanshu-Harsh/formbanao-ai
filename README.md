# FormBanao AI

**Form banao, bas bolke.** India-first AI form builder for coaching institutes and event organisers.
Describe a form in English or Hinglish, review the fields and publish it in this browser.

**Local pilot.** Form links resolve in the browser profile where they were created. Checkout and refunds are simulated. Only connect a real Google account on a private, single-owner installation. All destinations retain a local copy.

Read the [community research and acceptance checks](docs/research.md), [baseline Ponytail audit](docs/audit.md), [product context](PRODUCT.md) and [interface guide](DESIGN.md).

## Architecture (two workspaces)

```
Form ──► (1) Directly integrated Google Sheet   [PRIMARY destination]
     └─► (2) FormBanao dashboard                [SECOND workspace]
              └─► formatted .xlsx export (Responses / Summary / Payments)
```

1. **Google Sheets, directly integrated with each form.** Every form can create/link its own
   spreadsheet with tabs *Responses, Summary, Charts, Payments, Settings*. On connect/publish the
   headers are written from the form schema with frozen/filtered/protected header row, column
   widths, number/date/currency formats, conditional formatting, a Status data-validation
   dropdown, named ranges (`Responses_Data`, `Payments_Data`, `StatusRange`), summary formulas
   and chart/pivot-ready data. New responses and payment attempts are saved locally first.
   Real Google links receive append requests for each record. Check the sync log for confirmation.
   Check for an existing row before retrying an interrupted request to avoid duplicates.
   The grid shows local records. Imports, later edits, deletions, status changes and refunds stay local.
   When field order changes or an older link lacks field IDs, reconcile using CSV. The app blocks
   response appends to unknown column layouts. Existing Google headers do not follow renames.
2. **FormBanao dashboard.** Responses with search/filter/sort/detail/status/notes/delete,
   analytics, payment ledger and sync status — plus a **formatted .xlsx export** (multiple tabs,
   styled/frozen/filtered headers, widths, date/currency formats, conditional formatting, live
   summary formulas, print settings). CSV export is also available.

Per-form destination setting: **Google Sheets + Dashboard** (default), **Google Sheets only**,
or **Dashboard only**.

### Simulated vs real-ready

| Area | Local default | Real mode |
|---|---|---|
| AI agent | `AI_MODE=local` deterministic English/Hinglish parser | `AI_MODE=gemini` structured output into the same schema (`src/app/api/ai/generate`) |
| Razorpay | `PAYMENT_MODE=simulate` local checkout, order/payment IDs, ledger, refunds. **No real money.** | `PAYMENT_MODE=razorpay` server order creation, HMAC signature verification, webhooks |
| Google Sheets | `SHEETS_MODE=simulate` **local mock transport** + linked-sheet preview. Clearly labelled; **not a real Google Sheet.** | `SHEETS_MODE=google` real Sheets API adapter (`src/lib/googleSheets.ts`) using the Settings → Connect Google Sheets OAuth flow (`/api/sheets/oauth/*`, scope `drive.file`): create spreadsheet, values append/update, batchUpdate formatting/validation/named ranges |
| Storage | Browser localStorage with labelled DEMO seed data | Move to Postgres/Supabase; schema in `src/lib/types.ts` maps 1:1 to tables |

## Run locally (no keys/accounts needed)

```bash
npm install
npm run dev        # http://localhost:3000
```

Other commands:

```bash
npm test           # unit tests (parser, chat edits, validation, payments, sheets)
npm run typecheck  # tsc --noEmit
npm run build      # production build
npm start          # serve production build
```

## Demo flow

1. Enter an English or Hinglish instruction on the dashboard and select **Generate form**, or pick a template to create a draft directly.
2. AI Builder → chat-edit (“Add parent email”, “Make phone required”, “Change theme to green”),
   manually edit fields/options/conditions, view JSON schema, Undo.
3. Use **Fields → Capacity** to limit entries or count seats from a number field. Leave the limit blank for unlimited entries. **Publish form** links a sheet unless Dashboard only is selected. **Open local link** opens `/f/<slug>` in the same browser. Pause and resume without changing the URL.
4. Preview or the local link → fill the form → simulated Razorpay checkout (UPI/Card/Netbanking/Wallet;
   success/failure/cancel) → success screen.
5. **Google Sheets** → preview grid (frozen header, filters, editable Status/Notes),
   Summary formula cells, Charts pivots, Payments tab, sync log with retry, CSV/TSV copy,
   import responses from CSV/TSV paste.
6. **Responses** → dashboard stats, detail view, status/notes, **Export formatted .xlsx**, CSV.
7. **Payments** → ledger + simulated refunds. **Settings** → modes, destination, env checklist.

Test submissions and imported records count toward capacity. A refund leaves the registration in place.
Limits apply to one browser and cannot guarantee inventory under simultaneous writes. Fees apply per submission.
Respondents can opt in to recovery on reload in the same tab. Files and consent must be re-entered.
Search Responses by name, notes or payment reference. The ledger links back to matching registrations.

## Features

- Prompt → validated schema + live preview; field inference for name, email, Indian mobile,
  class/course, subjects, batch, date/time, address, file upload, rating, consent, fee/payment.
- Safety: forms collecting passwords/OTPs/card PINs/CVV/banking credentials are blocked.
- Manual builder: 15 field types, options, required, placeholder, conditional show-if logic,
  themes, reorder/duplicate/delete, draft/publish, duplicate form, undo/version counter.
- Respondent validation: required, email, 10-digit Indian mobile (+91 accepted), conditional fields.
- Razorpay boundary: `POST /api/razorpay/create-order`, `/verify` (HMAC), `/webhook`.
- Sheets boundary: `POST /api/sheets/create`, `/api/sheets/sync`.
- Google OAuth connect flow: `GET /api/sheets/oauth/start` (CSRF state cookie,
  `access_type=offline`, `prompt=consent`), `GET /api/sheets/oauth/callback` (state check,
  server-side code exchange, refresh token stored server-side only),
  `GET /api/sheets/oauth/status` (email/mode, no secrets),
  `POST /api/sheets/oauth/disconnect` (revoke + delete stored token).
  Settings UI has Connect/Reconnect/Disconnect with connected-account status.

## Switching to real modes

Copy `.env.example` to `.env.local` and fill only what you enable. Never commit secrets.

- **AI (Gemini):** create a key in Google AI Studio (Get API key), then in Vercel project
  Settings → Environment Variables set `AI_MODE=gemini`, `GEMINI_API_KEY=<owner pastes in Vercel only>`
  and optionally `GEMINI_MODEL=gemini-3.5-flash-lite`, then redeploy. Chat edits go to
  `POST /api/ai/edit`: Gemini returns structured JSON — either an edit (full schema, validated by
  `validateFormSchema` + credential blocking before applying) or a clarification question, which the
  UI keeps as pending context so the next reply completes the original command. Without a key, or on
  API failure, the deterministic local parser runs and replies are labelled "Local fallback".
  Cost/privacy: each generate/edit sends the form schema + command to Google and is billed per token
  on the owner's Gemini quota; do not put respondent personal data in commands.
- **Razorpay:** complete Razorpay KYC, set `PAYMENT_MODE=razorpay`, `RAZORPAY_KEY_ID`,
  `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`; point the dashboard webhook to
  `/api/razorpay/webhook`; load Checkout.js with the order ID from create-order and verify the
  signature server-side before marking paid.
- **Google Sheets (OAuth connect flow):** follow the Google Cloud setup below, put
  `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` in `.env.local`, restart, open
  **Settings → Connect Google Sheets**, approve consent, then set `SHEETS_MODE=google`
  and restart again. The refresh token from consent is stored server-side only in
  `.data/google-oauth.json` (gitignored, POSIX file mode `0600`) for local development.
  `GOOGLE_REFRESH_TOKEN` in `.env.local` still works as a manual override and takes
  precedence over the stored token. A real test spreadsheet was created and verified on
  2026-12-17 through Harsh's connected Google Sheets account: “FormBanao AI — Test Form
  Responses” with Responses, Summary, Charts, Payments and Settings tabs, formatting,
  formulas, validation, conditional formatting, named ranges and a chart. That Muse
  connector access is for setup/testing only; the OAuth flow below is FormBanao's own,
  so each customer connects their own Google account.

### Google Cloud Console setup (exact steps)

Do this in the Google account that should own the FormBanao OAuth app
(owning account chosen by Harsh: `harshhimanshu725@gmail.com`).

1. Go to Google Cloud Console → create/select a project, e.g. **FormBanao AI**.
2. **APIs & Services → Library:** enable **Google Sheets API** and **Google Drive API**.
3. **APIs & Services → OAuth consent screen** (Google Auth Platform → Branding/Audience):
   - User type: **External**. Publishing status: keep **Testing** for local development.
   - App name: **FormBanao AI**. User support email: the owning account's email.
     Developer contact email: the same email.
   - Scopes: add only
     `openid`, `email`, `profile`, and
     `https://www.googleapis.com/auth/drive.file`.
     Do **not** add the sensitive `https://www.googleapis.com/auth/spreadsheets` scope or
     the restricted full-Drive scope `https://www.googleapis.com/auth/drive`.
   - Test users: add every Google account that will connect during Testing
     (at minimum the owning account; up to 100 test users).
4. **APIs & Services → Credentials → Create credentials → OAuth client ID:**
   - Application type: **Web application**. Name: **FormBanao AI Web**.
   - Authorized JavaScript origins:
     - `http://localhost:3000`
     - `http://127.0.0.1:3000`
   - Authorized redirect URIs:
     - `http://localhost:3000/api/sheets/oauth/callback`
     - `http://127.0.0.1:3000/api/sheets/oauth/callback`
   - Create, then copy the **Client ID** and **Client secret** into `.env.local`
     (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`). Never commit or share the secret.
     Keep `GOOGLE_REDIRECT_URI=http://localhost:3000/api/sheets/oauth/callback`
     (if you browse via `127.0.0.1`, set it to the `127.0.0.1` callback instead —
     it must match a registered redirect URI exactly).
5. Restart `npm run dev`, open **Settings → Connect Google Sheets**, sign in with a
   test-user account and approve. Settings should show “Connected as <email>”.
6. Set `SHEETS_MODE=google` in `.env.local`, restart, publish a form — a real
   spreadsheet is created in the connected account and responses append to it.

**Why `drive.file`:** FormBanao creates each form's linked spreadsheet itself, so
access to files the app creates (or that the user explicitly opens with it) is all it
needs. This avoids the sensitive `spreadsheets` scope and restricted full-Drive scope
and their heavier Google verification/security assessment. Trade-off: linking a
pre-existing spreadsheet that FormBanao did not create is not possible with
`drive.file` alone — that feature would need the Google Picker, which grants
`drive.file` access to the file the user picks.

**Testing-mode warning:** while the OAuth consent screen is in **Testing** publishing
status, refresh tokens expire after **7 days**, so the Sheets connection may need
reconnecting weekly (Settings → Reconnect). Test users also see an “unverified app”
warning. This is normal for local development.

**Production notes:** before public launch, move the consent screen to production
(**Publish app**), add your production domain as an authorized domain plus production
JavaScript origin and redirect URI (`https://<your-domain>/api/sheets/oauth/callback`,
and set `GOOGLE_REDIRECT_URI` to match), host a public **privacy policy** (and terms)
on that domain, complete Google's OAuth verification if prompted (brand verification;
`drive.file` is non-sensitive, so no restricted-scope security assessment should be
required), and move refresh-token storage from the local `.data/` file to an encrypted
database (envelope encryption/KMS) keyed by user/workspace. Keep the client secret and
tokens server-side only.

## Deploying to Vercel (demo / production test)

No `vercel.json` is needed — Vercel detects Next.js automatically.
`.vercelignore` excludes `.env.local`, `.data/`, `node_modules`, `.next`,
tests and zip files from uploads. **Never upload `.env.local` or paste
secrets into chat/code** — the owner enters secrets directly in
Vercel → Project → Settings → Environment Variables.

### Environment variables (Vercel)

| Name | Value |
| --- | --- |
| `AI_MODE` | `local` |
| `PAYMENT_MODE` | `simulate` |
| `SHEETS_MODE` | `google` |
| `GOOGLE_CLIENT_ID` | OAuth Web client ID from Google Cloud Console |
| `GOOGLE_CLIENT_SECRET` | **Entered by the owner in Vercel only** — never in code/chat |
| `GOOGLE_REDIRECT_URI` | `https://<domain>/api/sheets/oauth/callback` |

Optional: `GOOGLE_OAUTH_TOKEN_PATH` (defaults to
`/tmp/formbanao-google-oauth.json` on Vercel), `GOOGLE_REFRESH_TOKEN`
(manual override; normally not set).

### Steps

1. Deploy once to get the production domain (e.g. `formbanao-ai.vercel.app`
   or a custom domain).
2. In Google Cloud Console → OAuth client **FormBanao Web**, add:
   - Authorized JavaScript origin: `https://<domain>`
   - Authorized redirect URI: `https://<domain>/api/sheets/oauth/callback`
   (keep the localhost entries for local development).
3. Set the env vars above in Vercel with `GOOGLE_REDIRECT_URI` exactly
   matching the registered redirect URI.
4. **Redeploy after every env-var change** — Vercel env changes do not
   apply to already-running deployments.
5. Open the deployed site → **Settings → Connect Google Sheets**, sign in
   as a test user and approve. Settings shows the connected email and the
   OAuth redirect host (never secrets).

### Serverless token-storage limitation

Vercel's filesystem is ephemeral/read-only except `/tmp`. FormBanao
therefore stores the Google refresh token at
`/tmp/formbanao-google-oauth.json` on Vercel (configurable via
`GOOGLE_OAUTH_TOKEN_PATH`; local default `.data/google-oauth.json`).
`/tmp` survives only for one serverless instance, so the connection may
need **reconnecting after cold starts or redeploys** — fine for a demo /
production test, not for real customers.
TODO(production): encrypted database (envelope encryption/KMS) token
storage keyed by user/workspace, plus auth.

**Testing-mode expiry:** while the OAuth consent screen is in **Testing**,
refresh tokens also expire after **7 days** and only listed test users can
connect. Publish/verify the OAuth app before public launch.

## Security / privacy notes

- Never collect passwords, OTPs, PINs or card details in forms (blocked in code).
- Card fields must stay on Razorpay-hosted checkout in real mode.
- Secrets are server-only env vars; the Settings page never displays them.
- Google OAuth refresh tokens are stored server-side only (local dev:
  `.data/google-oauth.json`, gitignored, mode `0600`), never sent to the browser or
  logged; status/disconnect endpoints expose email/mode only. Production must move
  tokens to encrypted DB/KMS storage. OAuth state uses an httpOnly CSRF cookie.
- Local data lives in browser storage. Erase local workspace in Settings removes your own entries as well as the labelled examples.
- Before public launch: add auth, a real database, rate limiting/spam protection, DPDP-compliant
  privacy policy/consent, backups, and abuse reporting.

## Known limitations

- Local persistence is per-browser; respondent links work in the same browser only.
- File uploads store metadata (file name) only in local mode.
- WhatsApp/email notifications, custom domains, team workspaces and billing plans are roadmap items.
- The checkout UI always simulates payments. Real payment endpoints still require server-owned orders, settlement storage and authentication.
- Google OAuth is single-account local-dev storage today (one stored refresh token);
  multi-customer production needs per-user/workspace encrypted token storage plus auth.
  Testing-mode refresh tokens expire after 7 days. Linking pre-existing spreadsheets
  needs the Google Picker (see `drive.file` rationale above).

## Roadmap

Auth + Postgres → real AI provider → Razorpay live → per-user Google OAuth storage →
email/WhatsApp alerts → templates library → subscription billing → custom domains.
