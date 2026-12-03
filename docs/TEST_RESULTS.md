# Validation results

I ran these checks on December 3, 2026. All data and vendors are fictional.

| Check | Observed result |
|---|---|
| `npm test` | 26 JavaScript tests and 6 Python tests passed. One initial Windows run discovered zero Python tests because the script used shell-specific quoting; I fixed the command and reran it successfully. |
| `python tools/audit_snapshot.py docs/sample-snapshot.json` | Passed for shipment, inventory, return, vendor and KPI calculations. Additional tests cross-check four changed snapshots and deliberately corrupted values. |
| `npm run check:bundle` | Passed with Wrangler 4.171.0; AI, two Durable Objects, assets and rate-limit bindings were recognized. |
| `python test/offline_ui.py` | Passed desktop and mobile Chromium with fixture API responses. |
| `python test/browser_smoke.py` | Passed desktop and mobile Chromium against the local HTTP backend with a mock model; includes reload, isolation, recovery and keyboard interaction. |
| Local Wrangler Worker | Passed note persistence after Wrangler restart, isolation, invalid transition and cross-origin rejection. A 40-request burst returned 28 successes and 12 rate-limit responses after prior requests. Local AI was not invoked. |
| GitHub Actions | Pending hosted workflow verification after push. |
| Cloudflare hosted inference and persistence | HTTPS deployment returned 200. A real chat request identified SHP-101 (customs hold, two late days), SHP-103 (late ETA, three late days), and SHP-107 (watch); those values matched the snapshot. The two-message conversation persisted across subsequent API requests while another session remained empty. A saved synthetic note persisted after browser reload and a separate browser session remained isolated. Forced production object eviction was not tested. |
| Secure transport | The new hostname initially failed TLS; it later became reachable, with cause unconfirmed. A public HTTP request now returns 308 to HTTPS after a redirect fix. HTTPS responses include the application security headers. |
| Hosted browser and screenshots | Chromium desktop and mobile loaded the actual HTTPS app, verified interaction, reload, isolation and responsive width. `docs/dashboard.png` and `docs/mobile.png` were captured from the deployed application with synthetic data. No hosted AI response is shown in those screenshots. |

Service tests use an in-memory adapter and mock model responses. Local Wrangler storage is not evidence of Cloudflare production storage durability. The current screenshots show the hosted dashboard and synthetic records; they do not demonstrate a model response. No adversarial model benchmark or forced production Durable Object eviction was performed.
