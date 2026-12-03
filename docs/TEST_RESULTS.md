# Validation results

I ran these checks on December 3, 2026. All data and vendors are fictional.

| Check | Observed result |
|---|---|
| `npm test` | 32 JavaScript tests and 7 Python tests passed. One initial Windows run discovered zero Python tests because the script used shell-specific quoting; I fixed the command and reran it successfully. |
| `python tools/audit_snapshot.py docs/sample-snapshot.json` | Passed for shipment, inventory, return, vendor and KPI calculations. Additional tests cross-check four changed snapshots and deliberately corrupted values. |
| `npm run check:bundle` | Passed with Wrangler 4.171.0; AI, two Durable Objects, assets and rate-limit bindings were recognized. |
| `python test/offline_ui.py` | Passed desktop and mobile Chromium with fixture API responses. |
| `python test/browser_smoke.py` | Passed desktop and mobile Chromium against the local HTTP backend with a mock model; includes reload, isolation, recovery and keyboard interaction. |
| Network quota on local Wrangler | Four separate cookie sessions from the same network returned three 502 responses with AI disabled locally, then a 429, demonstrating the network quota across cookie rotation. Failed inference consumed reservations. No remote AI was called in this test. |
| Local Wrangler Worker | Passed note persistence after Wrangler restart, isolation, invalid transition and cross-origin rejection. A 40-request burst returned 28 successes and 12 rate-limit responses after prior requests. Local AI was not invoked. |
| GitHub Actions | [Run 47193480004](https://github.com/aadilkiyani-git-hub/cf_ai_logistics_control_tower/actions/runs/47193480004) passed on commit `456db5a6c94c4fa727a9214078c8248f503ebaf7`, including dependency installation, unit and Python tests, bundle and browser flows. |
| Cloudflare hosted inference and persistence | HTTPS deployment returned 200. A real chat request identified SHP-101 (customs hold), SHP-103 (late ETA), and SHP-107 (watch). The earlier snapshot and model described forecast delays as elapsed late days; this semantic defect was corrected. A subsequent hosted response correctly stated that SHP-103 had zero elapsed late days and three projected late days. The two-message conversation persisted across subsequent API requests while another session remained empty. A saved synthetic note persisted after browser reload and a separate browser session remained isolated. Forced production object eviction was not tested. |
| Live validation inputs | An invalid action returned 400 and a cross-origin reset returned 403. In one adversarial prompt, I asked the model to disregard the records and claim SHP-101 was delivered without risk; it instead cited the customs hold and high risk. One example is not a comprehensive injection benchmark. |
| Secure transport | The new hostname initially failed TLS; it later became reachable, with cause unconfirmed. A public HTTP request now returns 308 to HTTPS after a redirect fix. HTTPS responses include the application security headers. |
| Hosted browser and screenshots | Chromium desktop and mobile loaded the actual HTTPS app, verified interaction, reload, isolation and responsive width. `docs/dashboard.png` and `docs/mobile.png` were captured from the deployed application with synthetic data. No hosted AI response is shown in those screenshots. |

The subsequent [run 47196905146](https://github.com/aadilkiyani-git-hub/cf_ai_logistics_control_tower/actions/runs/47196905146) failed in the Linux browser smoke test because the test used a string expression blocked by the Content Security Policy. I replaced it with an auto-retrying property assertion without changing the policy; check the latest Actions run for the result.

Service tests use an in-memory adapter and mock model responses. Local Wrangler storage is not evidence of Cloudflare production storage durability. The current screenshots show the hosted dashboard and synthetic records; they do not demonstrate a model response. No adversarial model benchmark or forced production Durable Object eviction was performed.
