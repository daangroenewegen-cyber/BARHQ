# BARHQ — Private beta v1.0

A mobile-first web application for independent bartenders. No npm dependencies; Node.js 22.13+ (prefer the current supported LTS release) and SQLite via Node's built-in `node:sqlite` are used. SQLite may print an experimental feature warning in Node 22; this is expected. This is a private beta, not production-ready financial software.

## Start the real account version (Mac / Windows / Linux)
1. Install Node.js from https://nodejs.org/ if needed. Confirm with `node -v`.
2. Unzip the BARHQ source package and open a Terminal in the `barhq-v1` folder.
3. Run `npm start` (no install step required).
4. Open Safari or another browser at http://localhost:3000. Create an account and choose your test subscription. Use a unique test password and fictional business data. Account records are saved to `data/barhq.sqlite` on the computer running the server.
5. Keep the Terminal/server running during tests. Press Ctrl+C to stop it. Restart with `npm start`; saved data remains.

## Test on an iPhone or iPad on the same Wi-Fi
1. Keep the server running on your computer. Connect both devices to the same trusted Wi-Fi (not public or guest Wi-Fi).
2. On Mac, use System Settings > Network > Wi-Fi > Details > TCP/IP to find the Mac's local IPv4 address. Alternatively try `ipconfig getifaddr en0` in Terminal; interface names can vary. On Windows, use `ipconfig` in Command Prompt.
3. On your iPhone, open Safari and enter `http://YOUR-COMPUTER-IP:3000` (replace the placeholder with your actual IP, e.g. `http://192.168.1.25:3000`).
4. Sign in with the same test account. Records are fetched from the same server on page reload/sign-in. If the server is unreachable, check firewall settings and network isolation. Avoid disabling your firewall; allow only the local test connection if necessary.
5. Safari Share > Add to Home Screen can be tried to launch it as a web app where supported. This does not install a native iOS app and offline operation is not implemented.

Local HTTP traffic is not encrypted. Never expose port 3000 to the public internet or enter real bank details, customer data or reusable passwords in this configuration.

## Standalone demo
`public/index.html` and its neighboring JavaScript files work as a standalone demo in a desktop browser. Keep them together, open the HTML file and choose **Open interactive demo**. It contains fictional clients, illustrative cocktail recipes and equipment. In demo mode records are stored in browser localStorage if available, not in an account database. Safari/iOS Files or ChatGPT attachment preview may not execute HTML or permit browser storage; use the web-server method above for the actual iPhone test. The `public` directory can also be hosted on a static HTTPS site for demo-only use; no account or cross-device sync will work there.

## What to test
- Settings: fill in fictional seller address, registration, tax ID, terms and default rate. Country and language are separate. Changing Netherlands to Germany suggests 19% instead of 21%; non-verified countries require manual tax.
- Clients: save a recurring client, billing address and agreed hourly rate (e.g. €30).
- Invoices: select the client, enter 8 hours, confirm €240 net, €50.40 tax and €290.40 total at 21%. Add travel or prep lines, view/print, save PDF through browser print, and mark as paid. Issued invoices cannot be edited or deleted; credit notes are not implemented. Demo invoice preview is marked not for issue.
- Recipe book: save recipes with ingredients, units, base servings, method and garnish. Scale a recipe in Bulk prep, adjust wastage, dilution and bottle size. Copy prep sheet. For 100 servings of a 1-serving recipe containing 60 ml, 30 ml and 15 ml, with 0% extra and 0% dilution, expect 10.5 L and 14 × 750 ml bottles.
- Equipment: save equipment, quantity, condition, location and replacement value; edit/search records.
- Hourly rate: adjust income target, operating costs, billable time, tax reserve and margin, then save as your default rate.
- Events: link a booking to a client and set a serving target per cocktail. Use **Prep event menu** in Events or the agenda to check ingredients against stock. Add an optional allowance and copy the adjusted list. Linked preparations with a compatible yield show the number of standard batches needed. Reserve servings appear separately. A booking with a featured recipe and no menu uses the guest count and drinks-per-guest estimate.
- Subscription: trial limits are 3 invoices, 5 clients, 10 recipes, 10 equipment entries, 5 events. Trial is 14 days from account creation (server-side). Test activation removes current limits with no payment. No plan-specific access or team functionality yet.
- Export JSON from settings as a portable backup. Import and automated recovery are not implemented.

## Development and deployment
Run `npm test` for API integration checks (register/login/logout, account isolation, stale-write detection, persistence, trial cap/expiry, invoice immutability and test activation). The HTML is dependency-free, with plain JS and CSS. `AGENTS.md` provides context for Codex or other coding agents. `Dockerfile` allows a container deployment with persistent `/data` volume.

To make a private HTTPS URL, deploy the Node application to a host you control with persistent writable storage. Configure `DATA_DIR` to the persistent volume, `PORT` as required, `PUBLIC_ORIGIN` to the exact HTTPS site origin (no trailing slash), and `SECURE_COOKIES=1`. Keep test-only access private (e.g. provider-level access control). `ENABLE_TEST_PLANS=0` disables simulated activation. Do not publish this beta openly: there is no real billing, email verification, password recovery, account deletion, audit log, automated backup, live sync, production security assessment or legal compliance certification. TLS must be terminated by the hosting platform or trusted reverse proxy. Do not rely on ephemeral hosting filesystems for account data. Use the SQLite backup API or stop the server before copying database files for a consistent backup. A public deployment is not included in this package.

## International support and limitations
English is the primary language. 14 selectable languages currently translate navigation and affect number/date formatting only. Forms, messages and invoices remain English; full translations, RTL layout and locale-specific invoices are future work. Standard VAT defaults for 10 selected EU countries/UK are sourced from official references, with manual override/exempt/reverse-charge settings. These are suggested standard rates, not a worldwide tax engine or a guarantee of correct invoice treatment. Verify tax registration, place of supply, reduced rates, exemptions, local currency and invoice requirements before real invoicing. Dashboard reports only invoices in the active workspace currency. Prices are proposed EUR prices, not real billing offers. The rates in this prototype are not automatically refreshed.

Official references (checked 1 December 2026):
- https://europa.eu/youreurope/business/finance-and-tax/vat/vat-rules-rates/index_en.htm
- https://www.gov.uk/vat-rates
- https://business.gov.nl/regulations/invoice-requirements/

## Test record
Chromium automated interface smoke test: invoice totals and preview, bulk prep opening, rate calculation, country change, mobile viewport without horizontal overflow, no JS exceptions. Account API tests passed separately via Node HTTP. Chromium browser navigation to localhost was blocked by the test environment, so full browser-to-backend interaction, real Safari/WebKit and iPhone testing were not performed. No public hosting or app store publication was performed. No Codex session was available in the creation environment; the repository is ready for Codex to continue.
