# StockLedger — multi-tenant SaaS

Sales, stock, credit-sales and debtor tracking. Each business signs up and gets an isolated workspace. The first 100 registered businesses receive free lifetime access; later registrations receive a 14-day free trial. Works offline (installable PWA) and syncs to the cloud when online.

**Languages:** English, Igbo, Yorùbá, Hausa and Naijá (Nigerian Pidgin). Pick one on the sign-in screen, in the top bar, or under Settings. The choice is remembered, survives logout, and defaults to the browser language when it is one of these.

## How it works
- **Workspaces:** `dc_workspaces` holds one row per business (login, salted-scrypt password hash, plan, trial/paid dates). Its data lives in `delite_cravings_state`, keyed by workspace id. (Table and browser-storage names keep their original `dc_` / `delite_` prefixes so existing installs upgrade in place.)
- **Auth:** sign-up / sign-in return a signed session token (30 days). The browser stores only the token, never the password; it is sent as `Authorization: Bearer …`. Changing a password invalidates all older tokens. Five failed sign-ins lock a login for 15 minutes (per-IP limits too; best effort on serverless).
- **Plans:** first 100 launch accounts are marked `launch_free` and remain active without a payment date; later accounts receive a 14-day `trial`; paid `active` accounts write until `paid_until`; expired/`suspended` → read-only (the app shows a banner and disables editing; the API answers 402). Data stays viewable and exportable.
- **Roles:** `owner` (manages staff, can reset data), `staff` (record sales, change own password), `superadmin` (Companies tab, never expires).
- **Sync:** merges are per-record and server-side. Deleted days/products are tombstoned so they cannot be resurrected by a stale device; concurrent saves are detected with optimistic locking and re-merged; "Reset App Data" is a real cloud-wide reset that other devices pick up.
- **Nigerian market units:** each product can define a base stock unit and multiple selling units (for example paint bucket, derica, half derica, full/half bottle, bag, half/quarter bag, ike, half ike, drum and congo). Each selling unit stores its own conversion factor to that product's base unit. Conversions are trader-defined; no universal bucket/bag/ike size is assumed. Sales save the selected unit, quantity, conversion factor, currency and price snapshot, while stock is deducted in the base unit.
- **Cost and reorder controls:** products can store a purchase/cost price and a low-stock reorder threshold in the product's base unit. The Products screen highlights items whose latest saved closing stock (or opening stock before the first daily report) is at or below the threshold. Cost values are groundwork for inventory valuation; historical gross profit is not calculated until cost is snapshotted on each sale.
- **VAT register:** products can be marked standard-rated (7.5%), zero-rated or exempt. POS and credit sales calculate VAT on the discounted net sale amount, show VAT on receipts and post output VAT separately from sales revenue. Purchases accept the input VAT amount from the supplier invoice and post it to Input VAT Recoverable. The Finance workspace shows output VAT, input VAT and the net position by currency/date range. This is a VAT summary, not an electronic tax filing or advice on product tax classification; the business must choose the correct treatment.
- **Point of sale:** owners can create a multi-item cash/POS/bank-transfer sale, convert local selling units to base stock units, apply a discount, deduct stock, create a receipt number, print a receipt and post the cash/bank settlement against Sales Clearing. Staff can also create POS sales. Server-side sync allows staff to append a new paid receipt only when its matching cashbook receipt is included; staff cannot edit or delete earlier receipts or change accounting journals. Offline receipt reconciliation remains a follow-up feature.
- **Accounting & purchasing:** owners can maintain suppliers, record product purchases by the product's configured selling unit, receive the converted base quantity into the current day's stock additions, track supplier payables, record supplier settlements in each purchase currency (including separate USD, GBP, EUR and NGN balances), operating expenses and cashbook movements in NGN, USD, GBP or EUR. Expense and cashbook entries preserve their selected currency through the ledger, journal, cash-flow and reporting views. Supplier settlement validation prevents paying more than the selected supplier's outstanding balance in that currency and branch; settlement, cashbook and journal records retain the same currency. Purchases, expenses, supplier payments, stock counts and daily sales/COGS generate balanced double-entry journals. The workspace includes a seeded chart of accounts, balanced manual/opening journals, profit-and-loss report, trial balance and balance sheet by branch and date range. Daily sales are posted to a Sales Clearing asset account until the cash/credit allocation is reconciled. Historical gross profit uses the cost price snapshot saved with each daily stock report; older reports without a saved cost use the current product cost as an estimate. Customer credit sales now reduce the active branch's stock, reclassify the sale from Sales Clearing to Accounts Receivable, and customer receipts reduce the receivable and appear in the cashbook. A cash-flow movement summary is available from posted cash and bank journals. Owners can import bank CSV statements, auto-match bank/POS cashbook lines by amount, direction, currency and date, and manually confirm unmatched lines. This is a transaction-matching aid; statement opening/closing balance certification, bank feeds and automatic bank reconciliation are not implemented. Tax returns and audited financial statements are not implemented.
- **Multi-branch stock:** owners can create branches/outlets and switch the active branch from the top bar. Daily stock reports, stock receipts, purchases, expenses and cashbook entries are scoped to the selected branch and synced separately. Owners can transfer quantities between branches and record physical stock counts; transfers and stocktake adjustments are excluded from sales calculations. Products and supplier master records remain shared across branches. The finance workspace includes a consolidated branch performance table with revenue, cost of goods sold, gross profit, other expenses and net profit, keeping currencies separate rather than adding unlike currencies together.
- **Batch expiry register:** purchases can capture a batch/lot number and expiry date. The Accounting workspace highlights expired batches and batches expiring within 30 days. POS and customer credit sales allocate tracked stock using FEFO (earliest expiry first), record each batch allocation and block sales that would consume expired batches. The expiry register shows remaining batch quantities. Manual daily sales entries and inter-branch transfers do not yet allocate or move batch-level quantities, so use POS/credit sales for batch-controlled stock and reconcile batches after transfers.
- **Super-admin monitoring:** the Companies workspace shows portfolio subscription counts, recent verified payment totals, per-company payment history and recent audit activity. Company creation, subscription extensions and deletion remain superadmin-only and are audit logged.
- **Paystack subscription checkout:** business owners can initiate monthly, quarterly, half-yearly or annual subscription payments. The server calculates the amount from owner + staff seats, initializes Paystack using a server-side secret, and verifies the transaction before activation. A signed Paystack webhook also verifies transactions and activates subscriptions idempotently.

### Paystack production setup
1. Apply `supabase_paystack.sql` in the Supabase SQL Editor. This creates the pending-payment ledger and the idempotent activation RPC.
2. Add `PAYSTACK_SECRET_KEY` to Vercel Environment Variables (never put it in browser code or Git).
3. Set `APP_URL=https://stockledger-seven.vercel.app` (or the production domain).
4. In Paystack Dashboard, configure the webhook URL as `https://stockledger-seven.vercel.app/api/paystack-webhook` and subscribe to `charge.success`.
5. Test in Paystack test mode first. Switch to live keys only after a successful end-to-end test. The app requires an email address as the owner's login for Paystack checkout.
6. Apply the existing `supabase.sql` migration too if the distributed `dc_rate_limit` RPC has not yet been installed.

### Automated cloud backups
1. Apply `supabase_backups.sql` in the Supabase SQL Editor.
2. Configure `CRON_SECRET` in Vercel Environment Variables with a long random secret. The scheduled function also uses `SUPABASE_URL` and `SUPABASE_SECRET_KEY` (or `SUPABASE_SERVICE_ROLE_KEY`).
3. Vercel runs `/api/backup-cron` daily at 02:00 UTC. It snapshots every workspace's cloud JSON state, stores a SHA-256 checksum and retains 90 days, with one replaceable snapshot per workspace per UTC day.
4. Verify the first run in Vercel Cron logs and confirm rows appear in `dc_backups`. The manual JSON export remains available in Settings.
5. Backups are stored in the same Supabase project; for disaster recovery against project-level loss, export them to an independent storage provider as a separate operational control.
- **Multi-currency:** products can be priced in ISO currency codes (NGN, USD, GBP, EUR, GHS, XAF, KES, ZAR and other valid three-letter codes). Reports group sales by currency instead of adding unlike currencies together.
- **Audit log:** super-admin actions (create, extend, delete company) are written to the append-only `dc_audit_logs` table. Logging is best-effort and never blocks the action.
- **Shared devices:** logging out, or signing in as a different business, clears local data.
- **Full JSON backups:** owners can download a workspace backup containing products, daily reports, debtors, credit sales, payments and deletion markers. Restore merges records into the current workspace instead of wiping existing data, and refuses backups from a different reset generation.

## Launch offer and pricing
**The first 100 registered businesses get free lifetime access.** The database allocates these places atomically during signup, so simultaneous registrations cannot exceed 100. Later businesses receive a 14-day free trial, then pay **₦1,500 per user per month**, owner included (`PRICE_PER_USER` in `api/cloud.js`). Staff can sign in, record sales and change their own password but cannot manage users.

## Setup
1. Create a Supabase project and run all of `supabase.sql` in the SQL Editor (safe to re-run; upgrades older installs).
2. Run `supabase_launch_offer.sql` in the Supabase SQL Editor to enable the first-100 launch offer and atomic signup allocation.
3. In Vercel add environment variables (see `.env.example`): `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (or legacy `SUPABASE_SERVICE_ROLE_KEY`) and, recommended, `SESSION_SECRET` (32+ random characters). Redeploy.
4. Open the site and register. If one of the first 100 places remains, the account is automatically activated under the free launch offer; otherwise the standard 14-day trial applies.
5. Optional — make yourself superadmin: `update public.dc_workspaces set role='superadmin' where username='you@example.com';`

Rotating `SESSION_SECRET` signs everyone out. Pushing a new version of the app updates installed copies automatically (the service worker is network-first).

## Activating a paying customer (manual, until billing is automated)
```sql
update public.dc_workspaces set plan='active', paid_until = now() + interval '1 month' where username='customer@example.com';
```

## Deployment note
This is a static PWA plus one serverless function (`api/cloud.js`), **not** a Next.js app. `vercel.json` therefore sets `framework: null` and `outputDirectory: "."`. Do not add a Next.js build back: it replaces the working UI with a non-functional mock.

## Design
OPay-inspired: brand green (`#00b876`), green gradient header, floating tab card, balance-card hero metric, rounded white cards, pill buttons and a bottom icon tab bar on phones. Tokens are at the top of `styles.css`; the OPay layer is at the bottom.

## Development
```bash
npm test        # Node 22+, no dependencies
```
- `tests/cloud.test.js` — API logic plus full request flows against an in-memory Supabase fake.
- `tests/i18n.test.js` — every language has every key with matching placeholders; no missing/unused keys; HTML structure; security invariants (no inline scripts, strict CSP, no stored passwords).

### Adding or editing a translation
All text lives in `i18n.js`. Static markup uses `data-i18n="key"`; scripts use `t('key', {vars})`. Add the key to English first, then to every other language; the tests fail until all five match. Product names, categories and customer names are user data and are never translated. CSV exports keep English headers so they open identically everywhere.

> **Translation review:** the Igbo, Yorùbá, Hausa and Pidgin text was written carefully but should be proof-read by native speakers (especially tone marks) before a public launch.

## Security notes
- Strict Content-Security-Policy (no inline scripts/styles); the Excel reader is self-hosted in `vendor/` and loaded only when an `.xlsx` is imported.
- **SheetJS 0.18.5** (the last version published to npm) has known advisories for maliciously crafted files. Uploads are limited to 5 MB / 5,000 rows and parsed only in the importing user's own browser; for stricter handling, import CSV, or replace `vendor/xlsx.full.min.js` with a current build from cdn.sheetjs.com.
- Server input is whitelisted and size-limited, because a staff login can push data that the owner's browser later renders.
- The barcode scanner needs camera access, so `vercel.json` sets `Permissions-Policy: camera=(self)`.
- Credit records are append-only (like a paper ledger): correct a mistake with a new entry.

## Not built yet
Automated payments (Paystack/Stripe + webhook to set `paid_until`), password reset by email, and a landing page.
