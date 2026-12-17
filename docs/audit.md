# Ponytail audit of formbanao-ai at 661b9b0

What this repo does: A Next.js application turns English or Hinglish instructions into forms. It tracks replies and simulated payments in a browser and can create a Google workbook. I assumed one owner using several tabs, with a separate assessment of what blocks a shared deployment. References below point to the baseline before this UI phase.

## Project map

- Next 15 App Router, React and React DOM 19 run the workspace and /f/[slug]. Both read formbanao-ai-state-v1. A form owns fields, destination and an optional sheet. Responses use field IDs. Payment IDs join the ledger. No database, account session or worker exists.
- The two AI routes use fetch for Gemini generation and edits, then local parsing when unavailable. Gemini gets the current schema and recent commands. There is no OpenAI adapter. Three Razorpay endpoints implement orders, verification and webhook acknowledgement. The UI uses the local simulator.
- Four OAuth endpoints manage consent, callback, status and disconnect. The token comes from the environment or a server file. Sheets create and sync use Google REST. ExcelJS loads on demand for the three-tab workbook. CSV and TSV use local helpers.
- TypeScript strict mode and @types/node, react and react-dom check the app. Both lint and typecheck invoke tsc. Tailwind 3, PostCSS and Autoprefixer compile styles. Vitest 2 resolves the same @ alias as Next. The lockfile pins the dependency tree. The UI phase adds Motion, Lucide React and Fontsource DM Sans.
- Baseline on Windows with Node 24 took 41 of 42 tests through successfully. Node cannot distinguish Unix permission groups on Windows per [Node file modes](https://nodejs.org/download/release/v24.19.0/docs/api/fs.html). No real credentials were used.

## Must fix

1. **A link is local to its browser** (src/lib/store.ts L69–82, src/app/f/[slug]/page.tsx L20–31)
   - **What this is** A slug resolves from local storage.
   - **Problem** A parent opening a new form on another device sees no record. Demo slugs can resolve to different seed data.
   - **Fix** Label this boundary everywhere links are opened. Require durable shared storage and owner permissions before launch.
   - **If we skip it** Organisers distribute unusable links.

2. **One account for every visitor** (src/lib/googleOAuth.ts L174–234, src/app/api/sheets/oauth/disconnect/route.ts L12–28)
   - **What this is** The deployment resolves one Google identity.
   - **Problem** A second workspace has the same account status and disconnect action. The server routes have no owner session.
   - **Fix** Keep real mode single-owner and private. Add authenticated workspace checks, encrypted per-owner tokens and quotas before hosting.
   - **If we skip it** Owners cannot isolate their data or provider usage.

3. **Live payment has no trusted record** (src/app/api/razorpay/create-order/route.ts L10–29, webhook/route.ts L9–19)
   - **What this is** The order amount comes from a client. The webhook only echoes an acknowledgement.
   - **Problem** Missing webhook configuration skips verification. A valid event still cannot settle an owned order.
   - **Fix** Fail closed, derive amounts from a stored form and persist verified events once per event ID. Follow [Razorpay signature guidance](https://razorpay.com/blog/payment-gateway-webhooks-india/).
   - **If we skip it** The ledger cannot be used as evidence of money received.

4. **Saved answers can disappear** (src/app/page.tsx L86–95, src/app/f/[slug]/page.tsx L40–58, src/lib/store.ts L69–82)
   - **What this is** Each tab rewrites the entire snapshot.
   - **Problem** Editing a note in a stale tab can erase a newer submission. A damaged record gets replaced with demo data.
   - **Fix** Read fresh records before mutation, listen for storage changes and surface storage errors. Use transactions for simultaneous writes before public use.
   - **If we skip it** A successful confirmation can outlive the actual entry.

5. **Sheets success is assumed** (src/app/page.tsx L188–242, src/components/SheetsWorkspace.tsx L60–63)
   - **What this is** The builder accepts an error JSON as a link and sends only two response columns. The slug page does no append.
   - **Problem** Jobs say synced before the network finishes. Retry changes a label.
   - **Fix** Share submission logic, wait for confirmation per job, keep identifiers for retry and guard column order after schema changes.
   - **If we skip it** Staff act on incomplete sheets.

6. **Unsigned content can be interpreted as formulas** (src/lib/googleSheets.ts L56–68 and L110–123, src/lib/sheets.ts L67–73)
   - **What this is** Google parses values as user input. CSV quoting alone preserves formula prefixes.
   - **Problem** An answer beginning with an equals sign may calculate instead of displaying as text.
   - **Fix** Use [RAW for external values](https://developers.google.com/workspace/sheets/api/reference/rest/v4/ValueInputOption), isolate fixed formulas and escape risky spreadsheet export cells.
   - **If we skip it** Exported answers can change meaning.

7. **A draft accepts responses and a hidden fee triggers checkout** (src/app/f/[slug]/page.tsx L21–39 and L69–88)
   - **What this is** The route checks existence and selects the first payment field.
   - **Problem** Its warning leaves Submit enabled and ignores branching.
   - **Fix** Gate public intake and use visible fields for validation, payment and saved answers.
   - **If we skip it** Unexpected registrations and confusing charges remain possible.

## Should fix

8. **State carries between unrelated forms** (src/app/page.tsx L30–56, L177–185 and L304–332)
   - **What this is** History, chat and answers share one owner component.
   - **Problem** Switching forms and undoing can rewrite the previous form. Deleting the last form leaves a loading screen.
   - **Fix** Reset transient state on selection and render an empty dashboard.
   - **If we skip it** People edit the wrong record or lose access to creation.

9. **Template guesses add unrelated questions** (src/lib/agent.ts L58–83)
   - **What this is** Partial words drive field inference.
   - **Problem** Feedback matches fee, message matches age and job experience adds a rating.
   - **Fix** Test the actual templates and use word boundaries.
   - **If we skip it** A feedback request can ask for ₹499.

10. **Spreadsheet paste shifts columns** (src/lib/sheets.ts L74–79, src/components/SheetsWorkspace.tsx L46–59)
   - **What this is** Lines are split on every comma.
   - **Problem** A quoted multi-select cell shifts later values. Unmatched headers import empty entries.
   - **Fix** Respect quoting and reject malformed rows and unmapped imports.
   - **If we skip it** Follow-up details can be assigned to the wrong question.

11. **Runtime advisories** (package-lock.json, npm audit --omit=dev)
   - **What this is** The initial scan reported 3 high and 7 moderate package findings in Next's PostCSS and ExcelJS dependencies including unzipper, glob and uuid.
   - **Problem** The scanner proposes breaking changes including downgrading ExcelJS. This app writes workbooks and does not unpack user archives.
   - **Fix** Test compatible patched resolutions and recheck the production tree. Review remaining upgrades independently.
   - **If we skip it** Known affected dependencies remain installed.

12. **No browser regression test for two submitters** (tests/payments-sheets.test.ts L25–50)
   - **What this is** Unit tests exercise helpers separately.
   - **Problem** Successful tests miss the divergence in finding 5.
   - **Fix** Share the respondent component and test failure, retry, capacity and hidden fields.
   - **If we skip it** A route can regress independently.

**Verdict** Keep this a local pilot until findings 1–4 have server-side guarantees. The UI work can make the local flows reliable and their limits visible.

**Not checked** Live accounts, real money, serverless deployment, third-party source internals, concurrency under load and production accessibility certification. This is a baseline source review. See the README for the implemented scope.

## Verification after the UI work

- **1–3 remain launch blockers.** The UI explains the local boundary. The real webhook now rejects missing configuration and invalid signatures. Account isolation, trusted pricing and settlement persistence still require server work.
- **4–7 have local safeguards.** Writes read the latest snapshot and listen for changes. This cannot serialize simultaneous writers. Both routes now share intake, delivery checks and conditional visibility. Real sheet delivery was tested with mocks. Retry still needs a manual duplicate check.
- **8–10 were addressed** with selection resets, an empty dashboard, template regressions, quoted-cell parsing and import checks.
- **11 improved.** The final runtime audit has zero high or critical findings. Five moderate package findings trace to the [glob advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) under ExcelJS. A forced downgrade would risk workbook compatibility. The export uses the browser bundle.
- **12 was exercised** in a temporary Chrome profile. Generation, publishing, public draft blocking, field focus, refresh recovery, failed and successful simulated checkout, remaining seats, ledger lookup and Excel download were checked. The retained Vitest tests cover shared logic. Browser automation ran outside the repository.
- All 48 tests, TypeScript checks and the Next production build passed. Automated axe checks returned no violations for the sampled dashboard, editor, preview, responses, Sheets, payments, settings and respondent states. Hallmark reported no failures or warnings. The template buttons deliberately exceed its control-height suggestion because each entire tile is clickable. This does not establish full accessibility conformance.
