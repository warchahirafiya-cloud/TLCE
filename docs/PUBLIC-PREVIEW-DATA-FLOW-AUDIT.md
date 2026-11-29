# Public Preview — Data Flow and Privacy Audit

**Audit date:** 2026-11-29  
**Reviewed ref:** `main` at `846061a8284336cbc7bb83b82264c72c1cda50e5`  
**Scope:** Source and deployment assembly for the currently published GitHub Pages preview. This is a repository-level review, not a Cloudflare account inspection, legal opinion, penetration test, or provider retention verification.

## 1. Published static-site data flows

| Surface | Observed behavior | Data destination | Assessment |
|---|---|---|---|
| TLCE parent pages | Loads same-origin HTML, CSS, JS and runtime modules | GitHub Pages origin | Static browsing |
| QuestPulse | Loads `offers.json` and `guides.json` with same-origin fetch | Same-origin static files | No user-submitted content observed |
| Saved guides | Stores guide IDs in `localStorage` under `tlce.questpulse.saved-guides.v1` | Visitor's browser profile | Local, user-editable, non-authoritative; not server sync |
| TLCE STORE | Loads `store/data/apps.json` | Same-origin static file | Informational catalogue |
| Product detail | Reads product ID from URL query string and loads static catalogue | Same-origin static file | No purchase request observed |
| External source links | User may navigate to third-party source websites | Destination website after user navigation | Destination's own privacy terms apply |

The reviewed public frontend contains no observed `document.cookie`, `sendBeacon`, third-party analytics SDK, advertising SDK, or direct cross-origin API call. This is a source review of the deployed frontend path set, not proof about infrastructure-level request logs or browser extensions.

## 2. Unpublished or disconnected components

### LLM7 chat prototype
- `apps/llm7-chat/index.html` contains a chat interface that sends message history via POST to `/api/llm7/chat`.
- The GitHub Pages assembly workflow does not copy `apps/llm7-chat/` into the deployed artifact.
- The reviewed `infrastructure/production-worker/index.ts` exposes `/health` and authenticated `/api/search`; it does not implement `/api/llm7/chat`.
- The current integration Worker workflow is manual-dispatch only. No run for that workflow appeared in the Actions run listing reviewed during this audit. This does not prove that no Worker was deployed by any other route.
- Therefore, do not describe LLM7 as a live public service and do not connect it until the provider, endpoint, model, authentication, prompt retention, training use, region, subprocessors, rate limits and cost controls are verified and disclosed.

### Integration search Worker
- The source implements authenticated `GET /api/search?q=...`, Cloudflare Access JWT verification and per-subject rate limiting.
- Search adapters can call DuckDuckGo and Wikipedia; optional Brave search uses a server-side secret.
- If this feature is deployed and enabled, user search queries are sent to external search providers. This is not the same as the static-site browsing flow.
- No frontend integration with this Worker was observed in the currently deployed Pages assembly.

## 3. Infrastructure and retention unknowns

The repository does not establish the actual retention period, access controls, exportability, deletion schedule, or geographic processing location for GitHub Pages / CDN / edge request logs. Do not invent a retention period or claim that no IP address or request metadata is processed. These facts require inspection of the active provider account, service plan, and applicable provider documentation.

The repository does not include a Pages response-header configuration file such as `_headers`. The public HTML uses CSP meta elements. Meta-delivered CSP is not equivalent to a complete HTTP response-header policy and cannot express every header-only directive. Verify actual response headers and decide whether supported security headers can be configured through the current hosting setup.

## 4. Findings and controls

- CSP meta policies are present on the reviewed public HTML pages and restrict scripts, styles, connections, and form actions to same-origin.
- Static catalogue content is escaped before being inserted into HTML in the reviewed QuestPulse and Store renderers.
- Saved guide IDs are local browser preferences only; never treat them as account state, evidence, or sensitive storage.
- No account, developer submission, file upload, publishing, checkout, payment, or subscription workflow is enabled in the published preview.
- Public JSON, HTML, and JavaScript files are downloadable by any visitor. Never put secrets, private user records, or unpublished moderation data in the Pages artifact.

## 5. Required actions before enabling new processing

1. Inspect GitHub Pages and any active CDN/provider settings for request logging, access, retention, and deletion behavior; record only verified settings.
2. Inspect actual production response headers from the public domain and document any header limitations.
3. Before enabling LLM7, complete provider due diligence and document prompt processing, retention, training use, location, subprocessors, user controls, abuse controls, and cost ceilings.
4. Before enabling search Worker access from the browser, disclose the external search-provider flow and test Access authentication/CORS behavior in a controlled environment.
5. Before accounts/uploads/payments, complete the data inventory, legal review, retention/deletion model, incident process, and user request handling.
6. Keep all new data-collection features disabled until the relevant evidence and notices are reviewed.

## 6. Evidence boundary

This audit supports statements about the source files and deployment workflow reviewed at the stated commit. It does not establish actual provider-side logging, deployed Worker state, legal compliance, or absence of unknown infrastructure integrations.
