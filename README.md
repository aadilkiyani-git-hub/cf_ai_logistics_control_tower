# Logistics Control Tower

AI-assisted infrastructure logistics | Cloudflare Workers · Workers AI · Durable Objects

## Why I chose this problem

I wanted to address a familiar operational failure mode: shipment exceptions, inventory shortages, vendor delivery performance and returns often sit in separate reports. A logistics operator must reconcile them before deciding what needs attention. My project combines those records into a single workspace and gives the operator an AI copilot that uses the same operational facts.

My objective is to demonstrate the application of logistics reasoning, business intelligence and AI-assisted development to infrastructure operations. The [Logistics Operations Specialist posting](https://job-boards.greenhouse.io/cloudflare/jobs/8248563) emphasizes hardware distribution, data center expansion and renewal, reverse logistics, spare parts, and coordination with logistics partners. My demo brings those workflows into one fictional operational view and uses Python to independently check its calculations. It does not connect to Cloudflare systems or perform external logistics actions.

![Dashboard on the deployed application using synthetic records](docs/dashboard.png)

[Mobile screenshot](docs/mobile.png)

## Deployment status

My live demo is available at [logistics-control-tower.cf-ai-logistics-control-tower.workers.dev](https://logistics-control-tower.cf-ai-logistics-control-tower.workers.dev/). I verified HTTPS, actual Workers AI inference, session isolation and a saved note after a browser reload. The demo uses fictional data and a shared daily model-call allowance. See [validation results](docs/TEST_RESULTS.md) for evidence and limitations.

## Assignment requirements

| Requirement | My implementation | Source |
|---|---|---|
| LLM | Llama 3.3 70B via the Workers AI binding. Real inference path, no hard-coded production answers. | `src/session.mjs`, `wrangler.jsonc` |
| Workflow / coordination | Worker routes requests; per-session Durable Object serializes state changes, builds model context, checks quota, calls the model and saves successful turns. A separate Durable Object class coordinates the global and per-network inference quotas. | `src/worker.mjs`, `src/router.mjs`, `src/session.mjs` |
| User input | Responsive browser chat, quick prompts, record selection, operator notes and confirmed status updates. Workers Static Assets serves the interface. | `public/` |
| Memory / state | SQLite-backed Durable Object key-value storage persists conversation, context notes, review flags, status changes and audit history across requests and object reconstruction. | `src/session.mjs`, `wrangler.jsonc` |
| AI-assisted coding | I used ChatGPT to generate and validate the project. The development log and runtime prompts are in `PROMPTS.md`. | `PROMPTS.md` |

I chose native Workers and Durable Objects instead of introducing an additional agent framework. This keeps the coordination and state transitions explicit and easy to inspect. The assignment accepts either architecture. I implemented text chat rather than voice.

## What the application does

- Shipment exceptions: classify customs holds, elapsed overdue days and forecast ETA delays separately, then generate a proposed triage plan.
- Spare parts: calculate available stock, inventory position and a suggested replenishment quantity. A low-stock alert remains visible even when inbound inventory covers the calculated target.
- Reverse logistics: track RMA stages, overdue cases, and explicitly confirmed status changes.
- Vendor scorecard: report open shipments, high-risk exceptions and actual on-time delivery. Show N/A when no delivery denominator exists.
- Persistent copilot: use current calculated records, selected prior messages and saved operator notes. Display the AI output as advisory text; the model cannot mutate records.
- Human control: acknowledgements do not resolve calculated risk. Shipment and return lifecycle changes require explicit operator action and are recorded in the session activity log.
- Python validation: independently recalculate key metrics and replenishment recommendations from a deterministic fixture to detect discrepancies.

## Run it

Prerequisites: Node.js 22+, npm, Python 3.10+, and a Cloudflare account with Workers and Workers AI available.

```sh
npm ci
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

Open the `workers.dev` URL printed by Wrangler. No API key is embedded in the browser or repository. The AI binding and both SQLite Durable Object classes are defined in `wrangler.jsonc`. The `migrations` configuration is the supported imperative provisioning syntax. I commit the dependency lockfile and use `npm ci` for reproducible installation. The Worker requires a Cloudflare account with Workers AI and SQLite-backed Durable Objects enabled.

Alternatively, after publishing this repository, connect it to a Worker in the Cloudflare dashboard and configure `npm ci` as the build command and `npx wrangler deploy` as the deployment command if prompted. Review the account's usage limits before enabling public access.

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

The Worker assigns an opaque 256-bit session cookie. Every chat request follows a serialized sequence: validate input, reserve session, network and global quotas, compute the latest operational snapshot, assemble bounded context, invoke Workers AI and persist the completed turn. Model failures are surfaced as errors, not replaced by fictional AI replies. Explicit operator actions are validated by the deterministic domain module, independent of model output.

See [design notes](docs/ARCHITECTURE.md) for metric definitions, boundaries and trade-offs.

## Test evidence

```sh
npm run fixture
npm test
python3 tools/audit_snapshot.py docs/sample-snapshot.json
```

My local run passed 32 JavaScript tests and 7 Python tests. The independent audit checks each calculated shipment, inventory, return and vendor field as well as the headline KPIs. I exercised desktop and mobile UI interactions with a simulated API and with a local HTTP backend using a mock model. A local Wrangler run also checked SQLite persistence across a restart and session isolation. These results do not by themselves establish hosted inference.

Optional browser tests:

```sh
python3 -m pip install playwright
python3 -m playwright install chromium
python3 test/offline_ui.py
python3 test/browser_smoke.py
```

`offline_ui.py` verifies the real HTML/CSS/JS with a fixture. `browser_smoke.py` connects the browser to a local Node test harness with in-memory storage and an explicitly labeled mock LLM. The browser-to-server smoke test uses a local HTTP backend with a mock model. The deployed HTTPS application was also exercised in a browser, and a separate hosted chat request returned a real Workers AI response. These checks and their limits are recorded separately. See [test results](docs/TEST_RESULTS.md).

## Security and scope

I restricted this demo to synthetic data and read-only AI advice. The browser uses same-origin requests and an HttpOnly, SameSite session cookie, with Secure on HTTPS. All model text is inserted as text rather than HTML. Inputs, status transitions, note length, conversation length and model request volume are bounded. The global AI cap defaults to 10 calls per UTC day, with an additional three calls per network address per UTC day and a per-session cap of 25 calls per rolling day and four per minute. Network quota object names use keyed daily pseudonyms; shared networks share the allowance and Cloudflare still processes network addresses. The API additionally uses an approximate Cloudflare per-address rate limit of 30 requests per minute, which is local to a Cloudflare location and can affect users behind a shared address. A bounded queue limits concurrent session work. These request limits are not a hard spending cap: other applications share account allowances, and paid plans may incur overages. I use a Workers Free account so Cloudflare stops service when free limits are reached. This is not an enterprise authentication or billing control system. For public production use, I would add Cloudflare Access or an equivalent authorization system, abuse controls, expiration/deletion policies and a monitored cost budget. Clearing a browser cookie does not itself delete stored state; use Reset to clear the current session contents. Idle session data is scheduled for deletion after seven days, subject to alarm execution; quota counters are retained separately. No sensitive data should be entered.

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

Project by AJ Kiyani, with AI-assisted implementation. No claim of Cloudflare affiliation is made.
