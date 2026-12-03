# Logistics Control Tower

AI-assisted infrastructure logistics | Cloudflare Workers · Workers AI · Durable Objects

## Why I chose this problem

I wanted to address a familiar operational failure mode: shipment exceptions, inventory shortages, vendor delivery performance and returns often sit in separate reports. A logistics operator must reconcile them before deciding what needs attention. My project combines those records into a single workspace and gives the operator an AI copilot that uses the same operational facts.

My objective is to demonstrate the application of logistics reasoning, business intelligence and AI-assisted development to infrastructure operations. I used fictional records, vendors and asset identifiers. This is an independent demonstration, not an integration with Cloudflare's internal systems.

![Dashboard preview rendered with a synthetic offline API fixture](docs/dashboard.png)

## Assignment requirements

| Requirement | My implementation | Source |
|---|---|---|
| LLM | Llama 3.3 70B via the Workers AI binding. Real inference path, no hard-coded production answers. | `src/session.mjs`, `wrangler.jsonc` |
| Workflow / coordination | Worker routes requests; per-session Durable Object serializes state changes, builds model context, checks quota, calls the model and saves successful turns. A second Durable Object coordinates the global inference budget. | `src/worker.mjs`, `src/router.mjs`, `src/session.mjs` |
| User input | Responsive browser chat, quick prompts, record selection, operator notes and confirmed status updates. Workers Static Assets serves the interface. | `public/` |
| Memory / state | SQLite-backed Durable Object key-value storage persists conversation, context notes, review flags, status changes and audit history across requests and object reconstruction. | `src/session.mjs`, `wrangler.jsonc` |
| AI-assisted coding | I used ChatGPT to generate and validate the project. The development log and runtime prompts are in `PROMPTS.md`. | `PROMPTS.md` |

I chose native Workers and Durable Objects instead of introducing an additional agent framework. This keeps the coordination and state transitions explicit and easy to inspect. The assignment accepts either architecture. I implemented text chat rather than voice.

## What the application does

- Shipment exceptions: classify customs holds, missed required dates and late ETAs, then generate a proposed triage plan.
- Spare parts: calculate available stock, inventory position and a suggested replenishment quantity. A low-stock alert remains visible even when inbound inventory covers the calculated target.
- Reverse logistics: track RMA stages, overdue cases, and explicitly confirmed status changes.
- Vendor scorecard: report open shipments, high-risk exceptions and actual on-time delivery. Show N/A when no delivery denominator exists.
- Persistent copilot: use current calculated records, selected prior messages and saved operator notes. Display the AI output as advisory text; the model cannot mutate records.
- Human control: acknowledgements do not resolve calculated risk. Shipment and return lifecycle changes require explicit operator action and are recorded in the session activity log.
- Python validation: independently recalculate key metrics and replenishment recommendations from a deterministic fixture to detect discrepancies.

## Run it

Prerequisites: Node.js 22+, npm, Python 3.10+, and a Cloudflare account with Workers and Workers AI available.

```sh
npm install
npm test
npm run check:bundle
npx wrangler login
npm run dev
```

Open the local URL printed by Wrangler (normally `http://localhost:8787`). Workers AI inference needs an authenticated Cloudflare account and may consume its AI allocation. The local test harness is separate and never performs real inference.

Deploy:

```sh
npm run deploy
```

Open the `workers.dev` URL printed by Wrangler. No API key is embedded in the browser or repository. The AI binding and both SQLite Durable Object classes are defined in `wrangler.jsonc`. The `migrations` configuration is the supported imperative provisioning syntax. The package declares a Wrangler v4 range; resolve it with `npm install` before deployment. The lockfile could not be generated in the offline development environment; retain the resolved lockfile on first installation.

Alternatively, after publishing this repository, connect it to a Worker in the Cloudflare dashboard and configure `npm install` as the build command and `npx wrangler deploy` as the deployment command if prompted. Review the account's usage limits before enabling public access.

## Reviewer walkthrough

1. Open the deployed app. I expect five open shipments, two high-risk shipments, three low-stock alerts, three open returns and 50% on-time delivery in the initial synthetic dataset (two completed shipments).
2. Select **Triage shipments**, then **Send**. The model should identify SHP-101 (customs hold) and SHP-103 (late ETA), distinguish facts from proposed actions and cite record IDs.
3. Select SHP-101, acknowledge it, then reload. The review flag should remain while the calculated risk stays high.
4. Save the operator note `Prioritize Toronto installation readiness`. Ask a follow-up and reload to confirm that the note and conversation persist.
5. Review spare parts. SKU-201 should recommend 7 units and SKU-203 should recommend 13 units. SKU-204 has low available stock but a zero suggested order due to inbound inventory.
6. Select Returns and advance RMA-301 from awaiting RMA to approved. Confirm the change and inspect the activity log.
7. Check Vendors. Atlas Hardware has no completed deliveries in the fixture, so on-time performance is N/A, not 0%.
8. Reset the demo. Records, notes and chat return to the initial state; rate-limit counters are retained to prevent abuse.

The actual model's wording varies. These are expected behavioral checks, not a transcript of a successful hosted model call.

## Architecture and data flow

```mermaid
flowchart TD
  B[Browser chat and dashboard] --> W[Cloudflare Worker]
  W --> A[Static Assets]
  W --> S[Session Durable Object]
  S --> D[SQLite-backed durable state]
  S --> R[Deterministic logistics calculations]
  S --> Q[Global quota Durable Object]
  Q --> QD[Daily usage counter]
  S --> I[Workers AI: Llama 3.3]
  I --> S
  S --> W
  W --> B
```

The Worker assigns an opaque 256-bit session cookie. Every chat request follows a serialized sequence: validate input, reserve session and global quota, compute the latest operational snapshot, assemble bounded context, invoke Workers AI and persist the completed turn. Model failures are surfaced as errors, not replaced by fictional AI replies. Explicit operator actions are validated by the deterministic domain module, independent of model output.

See [design notes](docs/ARCHITECTURE.md) for metric definitions, boundaries and trade-offs.

## Test evidence

```sh
npm run fixture
npm test
python3 tools/audit_snapshot.py docs/sample-snapshot.json
```

The development run passed 21 JavaScript tests and 3 Python tests. The independent audit checked shipment risk, stock recommendations and the operational KPI set. Desktop and mobile UI interactions were exercised in Chromium using an explicitly simulated offline API. These tests do not establish that Cloudflare's hosted runtime or live model inference has been exercised.

Optional browser tests:

```sh
python3 -m pip install playwright
python3 -m playwright install chromium
python3 test/offline_ui.py
python3 test/browser_smoke.py
```

`offline_ui.py` verifies the real HTML/CSS/JS with a fixture. `browser_smoke.py` connects the browser to a local Node test harness with in-memory storage and an explicitly labeled mock LLM. The full browser-to-server smoke test was blocked by the development browser's navigation policy; the test is provided for rerun. Wrangler installation, bundle validation, actual Durable Object provisioning and live Workers AI verification remain pending because package registry and Cloudflare account access were unavailable in the development environment. See [test results](docs/TEST_RESULTS.md).

## Security and scope

I restricted this demo to synthetic data and read-only AI advice. The browser uses same-origin requests and an HttpOnly, SameSite session cookie, with Secure on HTTPS. All model text is inserted as text rather than HTML. Inputs, status transitions, note length, conversation length and model request volume are bounded. The daily global AI cap defaults to 100 calls, with a per-session cap of 25 calls per rolling day and four per minute. This is not an enterprise authentication or billing control system. For public production use, I would add Cloudflare Access or an equivalent authorization system, abuse controls, expiration/deletion policies and a monitored cost budget. Clearing a browser cookie does not itself delete stored state; use Reset to clear the current session contents. No sensitive data should be entered.

## Project structure

```text
public/                 Browser UI
src/domain.mjs          Risk, inventory and lifecycle rules; model prompt
src/router.mjs          Worker routes, session isolation and headers
src/session.mjs         Coordination, persistent state and model invocation
src/worker.mjs          Cloudflare platform adapter
wrangler.jsonc          Deployment bindings and SQLite migrations
test/                   Domain, service, Python and browser tests
tools/                  Fixture generation, Python audit and local test harness
docs/                   Design, validation and screenshots
PROMPTS.md              AI-assisted development log and prompt references
.github/workflows/      Automated checks
```

## References

- [Cloudflare Agents documentation index](https://developers.cloudflare.com/agents/llms.txt)
- [Calling LLMs](https://developers.cloudflare.com/agents/concepts/calling-llms/)
- [Llama 3.3 on Workers AI](https://developers.cloudflare.com/workers-ai/models/llama-3.3-70b-instruct-fp8-fast/)
- [Durable Objects](https://developers.cloudflare.com/durable-objects/get-started/)
- [Durable Object class exports and migrations](https://developers.cloudflare.com/durable-objects/reference/durable-objects-migrations/)
- [Workers Static Assets configuration](https://developers.cloudflare.com/workers/static-assets/binding/)

Project by AJ Kiyani, with AI-assisted implementation. No claim of Cloudflare affiliation or production deployment is made.
