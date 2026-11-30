# TLCE Module Isolation — Threat Model and Implementation Gate

Status: design baseline only. No sandbox, isolated Worker, signing pipeline, verifier, DNS route, or cloud resource is implemented by this document.

## 1. Security decision

Treat every module implementation as trusted first-party code until a real isolation boundary is implemented and independently tested. Do not load third-party, user-uploaded, remotely supplied, or otherwise untrusted module code into the current Runtime Engine.

The current runtime is an in-process lifecycle coordinator, not a sandbox:
- `RuntimeEngine` receives a `TLCEModule` implementation object and invokes its methods in the same JavaScript execution environment.
- `ModuleContext.grantedPermissions` is descriptive metadata; it does not restrict filesystem, network, CPU, memory, global objects, or imported APIs.
- `ModuleManifest.entrypoint` is metadata and is not a verified or sandboxed loader.
- The QuestPulse host dynamically imports its same-origin frontend module. Shadow DOM scopes DOM/CSS; it is not a JavaScript security boundary.
- A successful lifecycle test or permission-policy check does not prove process, memory, or network isolation.

These constraints are intentional gates, not features to infer from the current code.

## 2. Assets and security objectives

Protect:
- TLCE Core identity, authorization policy, configuration, and secrets.
- User and tenant data, module-owned records, uploads, and audit events.
- Runtime control-plane integrity, module artifacts, signing identities, and deployment credentials.
- Availability and cost budgets of the parent platform and other modules.

Security objectives:
1. A module cannot read another module's memory or private data by default.
2. A module cannot obtain platform secrets or ambient credentials.
3. A module cannot exceed its declared network, CPU, memory, request, or storage budget.
4. A module cannot elevate permissions by editing its manifest or calling a host API directly.
5. A compromised module cannot modify the host, sibling modules, or the module registry.
6. Every deployed module version is traceable to reviewed source, a verified artifact digest, and a trusted build identity.
7. Failure, revocation, or resource exhaustion in one module does not silently disable unrelated modules.

## 3. Threat actors and abuse cases

| Threat | Example | Required control |
| --- | --- | --- |
| Malicious module author | Module reads cookies, tokens, or another module's data | Separate execution origin/process and narrow RPC capabilities |
| Compromised dependency | Install script or transitive package exfiltrates CI secrets | Lockfile, audit, secret scanning, SBOM, isolated build permissions, artifact signing |
| Confused deputy | Module asks a host service to perform an action beyond its grant | Server-side capability broker, resource/action checks on every call |
| Cross-tenant access | Module guesses another tenant's record identifier | Tenant-scoped authorization and storage namespace enforcement |
| SSRF/data exfiltration | Module calls metadata/private IPs or attacker-controlled endpoints | Egress policy, DNS/IP validation, redirect revalidation, outbound proxy |
| Resource exhaustion | Infinite loop, request flood, oversized message, recursive RPC | Platform CPU/time/memory quotas, concurrency and payload caps, rate limiting |
| Artifact substitution | Manifest points to a different archive after review | Immutable digest, signed provenance, verification before deployment |
| Lifecycle race | Dependency is stopped while a dependent remains active | Serialized lifecycle transitions and dependency-aware stop guards |
| Revoked signer | Previously trusted signing identity is compromised | Trust-policy versioning, revocation list, rotation, emergency kill switch |

## 4. Required execution boundaries

### 4.1 Server-side modules

Target a provider-neutral `ModuleExecutionAdapter` contract. The first deployment candidate may be one separately deployed Cloudflare Worker per module, connected through explicit Service Bindings. A module must not be dynamically evaluated inside the parent Worker.

Required properties:
- Separate deployable artifact and platform execution boundary per module.
- No shared in-process globals or direct access to parent Worker bindings.
- Explicit, schema-validated RPC methods only; no arbitrary host object passing.
- Per-module bindings, service identity, rate/concurrency limits, CPU/time budgets, and egress policy.
- Tenant and module namespaces enforced by Core services, not trusted to module input.
- Fail-closed behavior if the service binding, identity, policy, or audit path is unavailable.
- Versioned service contracts and compatibility tests before activation.

A Service Binding is a routing boundary, not by itself proof of data isolation or authorization. Each downstream operation still requires server-side authorization.

### 4.2 Browser modules

The current same-origin dynamic import and Shadow DOM mount are acceptable only for reviewed first-party application code. Untrusted browser modules require a separate origin and sandboxed iframe.

Minimum browser boundary:
- Host the module on a distinct origin; do not rely on a path or subdomain alone as a complete security control.
- Use an iframe sandbox without `allow-same-origin`; do not grant popups, top navigation, downloads, forms, or arbitrary permissions by default.
- Establish a dedicated `MessageChannel` after a nonce-bound handshake.
- Expose a small allowlisted RPC surface; never pass DOM nodes, host objects, access tokens, or ambient credentials.
- Validate every message against versioned schemas, maximum payload size, rate limits, request IDs, and timeouts.
- Apply restrictive CSP and explicit connect-src policy on both host and module origins.
- Treat all module output as untrusted text/data; sanitize before rendering in the parent.
- Test origin spoofing, replay, malformed messages, navigation, and channel teardown.

### 4.3 Trusted first-party modules

First-party modules may remain statically imported and code-reviewed while they are part of the same trusted release unit. Their permissions are still enforced at host service boundaries. This mode must be explicitly labelled trusted/in-process and must never be described as sandboxed.

## 5. Artifact integrity and provenance

Before any module is eligible for deployment:
1. Build from a reviewed commit in a protected workflow.
2. Produce an immutable artifact and SHA-256 digest.
3. Generate an SBOM and build provenance.
4. Sign the artifact using a controlled signing identity. A keyless Sigstore/cosign flow with GitHub OIDC is a candidate, subject to verifying the exact repository, workflow, ref, and issuer identity.
5. Store the signature, certificate/transparency bundle, provenance, and digest alongside the release record.
6. Verify signature, issuer, workflow identity, commit, digest, manifest identity, and runtime compatibility before deployment.
7. Reject missing, malformed, revoked, expired, or untrusted signatures. Do not provide an unsigned fallback.
8. Record verification result and artifact digest in an append-only audit record.

Signing source code or a manifest alone is insufficient; the deployed artifact digest must be bound to the signed provenance. Signing does not make malicious code safe and does not replace sandboxing.

## 6. Capability and secret model

- Manifest permissions are requests, never grants.
- Core authorization evaluates each call using module identity, tenant, resource, action, policy version, and request context.
- The module receives only short-lived, module-scoped credentials when unavoidable; browser modules receive no platform secrets.
- Provider credentials remain in the owning server-side adapter.
- Egress is deny-by-default with explicit destination/method policy and network-level private/metadata blocking.
- Audit records include module ID/version, artifact digest, capability, decision, request ID, tenant scope, and outcome, while excluding credentials and sensitive payloads.

## 7. Lifecycle and failure handling

- Serialize start, stop, upgrade, and rollback transitions.
- Refuse to stop a dependency while active dependents remain; stop dependents first.
- Separate logical module activation from serverless process lifetime. A serverless Worker may be invoked on demand and does not imply a persistent process.
- Use readiness checks before routing traffic, bounded retries, circuit breakers, and a per-module kill switch.
- Roll back to a previously verified artifact digest, never to an unverified mutable tag.
- Preserve original startup errors while recording rollback failures and degraded state.

## 8. Rollout and acceptance gates

1. **Gate A — Trusted-only mode:** keep current in-process registry private to source-controlled first-party modules; add tests and docs that no untrusted module loader exists.
2. **Gate B — Contract boundary:** define typed RPC schemas, capability broker, error model, tenant context, quotas, and audit events.
3. **Gate C — Browser proof of concept:** implement a separate-origin sandboxed iframe adapter and adversarial message tests without connecting production routes.
4. **Gate D — Server execution proof of concept:** implement a mock execution adapter, then evaluate separate Worker deployments and Service Bindings with no production resources.
5. **Gate E — Signing:** build, attest, sign, and verify a sample artifact in CI; reject tampered and unsigned artifacts.
6. **Gate F — Independent review:** threat-model review, abuse-case tests, dependency and secret scans, browser isolation tests, egress tests, failure injection, and independent security review.
7. **Gate G — Staging:** only after explicit approval, deploy to a non-production environment with budgets, observability, rollback, and incident runbooks.
8. **Production activation:** requires separate explicit approval; this design document grants no deployment or spending authority.

Acceptance requires demonstrated isolation tests, not only interfaces or documentation. At minimum, tests must prove a module cannot read host secrets, sibling state, parent DOM/cookies, or unauthorized network destinations; cannot bypass capability checks; and cannot exhaust shared resources beyond configured limits.

## 9. Current non-goals and prohibitions

Until the gates above are met:
- No third-party or user-uploaded executable modules.
- No `eval`, `new Function`, arbitrary remote import, or manifest-controlled dynamic code loading.
- No public module-registration endpoint.
- No module-provided credentials or direct access to host bindings.
- No Cloudflare resource provisioning, DNS changes, paid service activation, secret provisioning, or production deployment as part of this design.


## 10. Gate B contract/mock implementation status

A provider-neutral contract and in-memory test adapter now exist at:
- `packages/contracts/src/module-execution.ts`
- `runtime/engine/src/module-execution-mock.ts`
- `runtime/engine/test/module-execution-mock.test.ts`

The contract defines protocol version 1, JSON-only request/result types, a host-supplied module/tenant identity, three allowlisted example methods, capability descriptors, typed error codes, and the `ModuleExecutionAdapter` interface. The mock validates plain data objects, rejects accessors and prototype-bearing values, enforces explicit payload byte/depth limits, maps methods to required capabilities, denies by default, and suppresses handler exception details.

Replay detection is only an in-memory bounded FIFO per adapter instance. Once an ID is evicted it may be accepted again; this is not durable or distributed replay protection. The mock's authorization callback is test scaffolding, not an authenticated identity provider or production capability broker.

This work does **not** connect the adapter to `RuntimeEngine`, execute module code, create a process/Worker/iframe/network boundary, enforce tenant isolation outside the mock callback, provide quotas beyond message size/depth, or implement production audit, signing, artifact verification, or deployment. RuntimeEngine remains trusted first-party in-process code only. No production route or infrastructure is enabled by this contract.
