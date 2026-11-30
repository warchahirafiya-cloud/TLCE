# TLCE Implementation Roadmap

## Completed repository and public-web foundation

- [x] Hierarchical parent-platform architecture; QuestPulse is an internal module, not a separate parent application.
- [x] Module manifests, dependency resolver, permission declarations and lifecycle contracts.
- [x] Runtime registry validation and defensive snapshots.
- [x] Serialized module startup and shutdown; deny-by-default grants and immutable context.
- [x] Health report validation and startup failure cleanup.
- [x] API gateway request/path validation, capability checks and error isolation.
- [x] Idempotent event processor with bounded retries and a dead-letter sink interface.
- [x] Outbound HTTP URL validation, DNS A/AAAA checks, public-address filtering, selected-IP pinning, redirect revalidation, HTTPS downgrade rejection, response-size limits and request timeouts.
- [x] LLM7 proxy request validation and fail-closed security-policy injection boundary.
- [x] Audit record constructor with secret-bearing metadata rejection.
- [x] Automated tests for implemented contracts and security boundaries.
- [x] Parent browser shell and QuestPulse same-origin internal route integration.
- [x] GitHub Pages workflow that builds and assembles the parent site and QuestPulse web assets.
- [x] Public store catalogue and informational developer programme pages.
- [x] SEO crawl files, canonical/social metadata, structured data and crawlable QuestPulse product fallback.
- [x] Post-deployment smoke-check job configured for the production TLCE origin.
- [x] QuestPulse offer and candidate-inbox validation, including source-host checks, HTTPS URLs, explicit eligibility/disclosures, freshness/expiry checks and candidate-only ingestion.
- [x] PR #33 head passed TLCE CI and QuestPulse Web workflows (runs 44833316213 and 44833316208).

## Remaining work before a public-domain launch

1. **Custom-domain consistency check:** the latest Pages smoke check successfully fetched `https://tlce.store/` and validated TLCE HTML, CSP, runtime assets and catalogues, while an older audit says the apex served legacy QuestPulse. Reconcile this conflict by checking apex and `www` in a real browser, including HTTPS and canonical redirects. Do not change DNS or Pages settings unless the fresh check identifies a fault.
2. **Legal and public trust:** confirm the operator/contact details, then publish reviewed project-specific Privacy Policy and Terms of Use. Do not invent legal identity or jurisdictional details.

## Remaining work before a production candidate

1. **Production deployment evidence:** the Pages deployment and post-deploy smoke check passed for `main` commit `a48d6e76087bf2088fa6579d7154f7455367691e` (run `44833390931`), using `https://tlce.store/` as its target. Repeat after any future routing change and verify apex plus `www`.
2. **Legal and public trust:** publish reviewed privacy, terms, contact/support, content-removal and complaint procedures. Confirm the public site does not imply active services that are not implemented.
3. **Durable events:** implement and contract-test a durable idempotency store with atomic claims, leases, crash recovery and retention; add durable broker and dead-letter adapters plus replay/poison-message procedures.
4. **Network egress:** add network-level private-range and cloud-metadata blocking around the existing DNS-aware, IP-pinned outbound HTTP helper.
5. **Execution isolation:** threat model and acceptance gates are documented in `docs/security/MODULE_ISOLATION_THREAT_MODEL.md`. Actual isolated execution, signed artifact verification, and adversarial isolation tests remain unimplemented; keep the runtime restricted to trusted first-party code until those gates pass.
6. **Production identity and gateway:** implement OIDC/JWT verification, schema validation, shared rate limiting, quotas, tenant isolation and an actual HTTP/edge adapter.
7. **Persistent audit:** implement an append-only audit sink, access controls, encryption, retention and operational alerts.
8. **Operations:** implement configuration schema validation, secret injection, structured telemetry, traces, health/readiness probes, SLOs, backups and incident response.
9. **Supply-chain security:** dependency lockfile v3 is committed; CI and QuestPulse browser builds use `npm ci`; Wrangler is pinned to the lockfile; CycloneDX SBOM generation and npm vulnerability audit are automated; Gitleaks secret scanning runs on pushes, pull requests, and a weekly schedule. Latest audit reported zero dependency vulnerabilities, the SBOM contained 86 components, and the latest PR change-range scan reported no leaks. Continue reviewing scheduled scans and updating dependencies.
10. **QuestPulse source integration:** complete authoritative source inventory, route/schema/business-rule mapping and field-level migration/contract tests. Keep the original `app.asar` read-only.
11. **Store transaction workflows:** if the intended release includes third-party publishing or purchases, implement developer identity/approval, secure uploads, malware/signature checks, moderation, persistent catalogue storage, checkout/payment, refunds and audit trails. Until then, retain the current informational/static scope and do not present these capabilities as live.
12. **Release readiness:** complete integration, threat-model review, abuse-case tests, real-browser E2E, accessibility review, independent security review, staging and rollback rehearsal.

## Release policy

Keep implementation work on feature branches until CI passes on the exact head, source integration is reviewed and security gates pass. Main-branch merges, production deployments, DNS/Pages changes, paid resources, secret provisioning and production data migrations remain gated by explicit approval. A green CI run is not a production-readiness certificate.
