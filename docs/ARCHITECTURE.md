# Design decisions

I separated operational facts, model-generated advice and explicit operator actions so each has a clear source of truth.

## Calculations

| Metric | Definition |
|---|---|
| Open shipments | Count where status is not delivered. |
| High-risk shipments | Open shipments with customs hold, an ETA after the required date, or a required date before the as-of UTC date. |
| Elapsed shipment lateness | Days since the required date for an undelivered shipment, or the actual delivery delay for a delivered shipment, never below zero. |
| Projected shipment lateness | Days by which the ETA exceeds the required date for an open shipment, never below zero; unavailable after delivery. This is a forecast, not an elapsed delay. |
| Watch shipments | Open shipments not high risk and due within one day. |
| Available stock | On hand minus reserved. |
| Inventory position | Available stock plus inbound. |
| Replenishment target | Greater of the reorder point or ceiling of daily demand × lead days. |
| Suggested order | Maximum of zero and target minus inventory position. |
| Stock alert | Available stock below reorder point; separate from suggested order. |
| Open returns | All RMA records not closed. |
| Overdue returns | Open return due before as-of date. |
| On-time delivery | Delivered on or before required date divided by delivered shipment count, rounded to nearest whole percent. Null if denominator is zero. |

I intentionally keep the replenishment calculation simple and transparent. It does not include order multiples, safety stock beyond the configured threshold, inbound arrival dates, service-level optimization or transfer recommendations. This prevents the demonstration from implying more accuracy than its data supports. A real implementation would add those dimensions and validate them against ERP/WMS inventory and demand history.

## State and coordination

One SQLite-backed Durable Object owns each demo session. Its key-value record contains the synthetic dataset and bounded histories. A promise queue serializes requests including LLM invocation so concurrent updates do not overwrite each other. A separate global object serializes quota reservations. The chat context includes the current snapshot, up to four operator notes (bounded to 400 characters on entry) and four recent chat messages (each truncated to 600 characters). Up to forty messages and thirty audit events are stored. I use UTC dates to avoid local timezone inconsistencies in comparisons.

The model has no write tools. It cannot acknowledge a case, change status, place orders, contact vendors or clear customs. The UI explicitly confirms status changes; the domain module validates the requested transition and records an audit event. Prompt instructions are not a substitute for access control. AI responses are not automatically parsed as commands.

## HTTP interface

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/state` | Start or restore a session and return calculated snapshot |
| POST | `/api/chat` | Validate question, reserve quota, run LLM, persist successful turn |
| POST | `/api/action` | Save note, review flag or confirmed status transition |
| POST | `/api/reset` | Restore synthetic data, clear session content, retain quota counters |

The browser never receives the Workers AI credentials. The public Worker cannot directly route requests to the quota namespace. API responses disable caching. Cross-origin mutations are rejected. Session cookie possession is the demo's session boundary, not verified identity.

## Operational limitations and next steps

- No carrier, customs, ERP, WMS or infrastructure system integrations; all data are fictional.
- No autonomous purchasing or transfer execution, no export classification, no financial liability decisions.
- Model outputs are advisory; factual claims require review against the dashboard. Prompt injection is mitigated by a constrained advisory prompt and no write tools, not guaranteed prevented.
- Session state is bounded by record and history counts and is scheduled for deletion after seven days of inactivity using a Durable Object alarm. Clearing the browser cookie does not delete server-side data. Alarm execution and deletion should be monitored in a production system; add identity and authorization before enterprise use.
- I have not performed a formal model quality benchmark. I document hosted inference and reload persistence separately from local and mock-based results in the validation report.

## Cost and abuse boundaries

The global Durable Object reserves at most 10 model calls per UTC day. A second per-network counter limits each network address to three calls per UTC day across sessions; failures consume reservations. Object names use a daily HMAC pseudonym generated with a randomly stored key, not the raw address. This is pseudonymization, not anonymity: Cloudflare still processes the address. The key and counters are scheduled for deletion after two idle days; users sharing a network share its allowance. Each session limits calls and queues at most eight requests. The Workers rate-limit binding applies an approximate per-IP 30-request/minute limit per Cloudflare location. It is not a global billing control, can affect shared networks and cannot guarantee availability under coordinated abuse. The output is capped at 512 tokens, but input tokens, other applications and account usage also consume resources. Cloudflare's Free plan stops further usage when a free limit is reached; a paid account may incur charges. See [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/), [Durable Object pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) and [rate limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/).
