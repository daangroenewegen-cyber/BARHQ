# BARHQ coding agent instructions

Goal: build a mobile-first international SaaS for independent bartenders, beginning with a private testable web app and eventual iOS/Android distribution. English primary; business country, language, currency and tax registration separate.

Current architecture: `public/index.html` contains HTML/CSS/JS with local demo and server modes; `server.js` serves the UI, JSON API and SQLite persistence. `test.js` integration tests. Run `npm test`, `npm start`; no external dependencies. Never put secrets into frontend or repository. Keep account data isolated, trial enforcement server-side, invoice snapshots immutable and concurrency version checks intact. Use fake data in tests. Do not imply test plan activation is a real subscription.

Priorities: (1) real Safari/iOS and accessibility tests, (2) split frontend into maintainable modules and automated browser tests, (3) secure production auth with email verification, password reset and account deletion, (4) real payment provider and webhook-verified entitlements, (5) complete localized UI including RTL and tax jurisdictions with legal review, (6) multi-recipe event batching, ingredient costing, packing lists, credit notes, and backup/recovery. Maintain mobile-first responsive design and no unnecessary infrastructure costs. Do not deploy publicly or enable real payments without owner authorization.
