# Provider Infrastructure Audit — Public Preview

**Audit date:** 2026-11-29  
**Repository:** `warchahirafiya-cloud/TLCE`  
**Reviewed base:** `main` at `57afb42ded658530c4e83b0cbca456dede715b26`  
**Scope:** Public provider documentation, repository deployment configuration, and attempted live response-header inspection for the TLCE Public Preview.  
**Classification:** Evidence-based documentation review; not a provider-account inspection, legal opinion, penetration test, or complete infrastructure audit.

## 1. Executive result

| Area | Result | Evidence status |
|---|---|---|
| GitHub Pages visitor IP handling | GitHub states that visitor IP addresses are logged and stored for security purposes | **Documented by provider** |
| Exact GitHub Pages request-log retention duration | Not stated in the Pages documentation reviewed; the general privacy statement describes retention by purpose and legal need, not a Pages-specific number | **Not established** |
| Cloudflare request/event logs | Logpull is legacy and Enterprise-only; Logpush is available across Free, Pro, Business, and Enterprise, subject to dataset entitlements, and sends logs to a configured external destination | **Product-specific documentation; account state and destination retention unknown** |
| Cloudflare audit-log retention | Cloudflare Audit Logs v2 states 18-month retention; these are account activity logs, not visitor HTTP request logs | **Documented by provider; account applicability/state not inspected** |
| Production HTTP response headers | Live requests could not be completed from this execution environment; no header values are asserted | **Not verified** |
| Header configuration in repository deployment | The Pages workflow assembles a static artifact from explicitly copied paths and does not copy a response-header configuration file | **Verified from repository workflow** |
| Cloudflare zone, proxy, logs, and plan settings | No authenticated Cloudflare account connection or dashboard evidence was available | **Unknown** |

## 2. GitHub Pages data collection and retention

GitHub's official GitHub Pages documentation states that when a Pages site is visited, the visitor's IP address is logged and stored for security purposes, whether or not the visitor is signed in.

Source: https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages

GitHub's General Privacy Statement also lists service usage information such as IP address, device information, session details, request timestamps, and website usage information. Its security and retention section says personal data is retained as long as the account is active and as needed for contractual obligations, legal requirements, dispute resolution, and enforcement; the duration depends on the purpose and applicable obligations.

Source: https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement

**Conclusion:** It is not accurate for TLCE to imply that GitHub Pages does not process visitor IP addresses. The current privacy notice already says that the hosting provider may process IP and request metadata. The exact retention duration for GitHub Pages visitor request logs was not established by the official Pages documentation reviewed. Do not publish a numeric retention promise without a provider-confirmed source.

## 3. Cloudflare logging distinctions

Cloudflare exposes multiple distinct logging products. Their availability and retention must not be conflated:

### 3.1 HTTP request logs / Logpull

Cloudflare's Logpull documentation describes request logs containing connecting-client information, request path through Cloudflare, and origin response metadata. The documentation identifies Logpull as a legacy feature available to Enterprise customers.

Source: https://developers.cloudflare.com/logs/logpull/

Cloudflare's Logpull retention documentation states that HTTP request-log retention is **off by default** for this Logpull mechanism; it can be enabled or disabled through a zone-scoped API setting. Turning it off does not immediately erase previously retained logs; those remain until their retention period expires.

Source: https://developers.cloudflare.com/logs/logpull/enabling-log-retention/

This is specifically the Logpull retention flag. It does **not** prove that all Cloudflare logging products or datasets are disabled for a particular zone.

#### 3.2 Logpush (distinct from Logpull)

Cloudflare Logpush is available on Free, Pro, Business, and Enterprise plans, but dataset availability depends on enabled Cloudflare products and account entitlements. Logpush sends request or event records in batches to a configured storage or log-management destination. Logpush itself does not provide storage or search; retention therefore also depends on the destination's storage, lifecycle, and deletion settings.

Cloudflare notes that Logpush cannot backfill historical records if a job is disabled or fails during a period. Enabling a Logpush job would create an additional data flow and potentially incur destination/storage or product charges; no such job should be enabled without an explicit design and cost review.

Sources:
- https://developers.cloudflare.com/logs/logpush/
- https://developers.cloudflare.com/logs/faq/general-faq/

### 3.3 Cloudflare Observability Logs / datasets

Cloudflare's Logs documentation describes multiple datasets (including HTTP requests, security events, Workers, R2, and AI Gateway). Available fields and retention periods vary by dataset, and some datasets must be enabled in their source product.

Source: https://developers.cloudflare.com/observability/logs/

**Conclusion:** The TLCE Cloudflare account must be inspected to determine whether Cloudflare is active in the delivery path and which request/security datasets, if any, are enabled. Public documentation alone cannot reveal the account's current settings.

### 3.4 Cloudflare Security Events

Cloudflare's WAF Security Events documentation lists historical availability of up to 31 days, with dashboard sampling/feature differences by plan.

Source: https://developers.cloudflare.com/waf/analytics/security-events/

Security Events are security actions/events, not a complete substitute for raw HTTP request logs.

### 3.5 Cloudflare Audit Logs

Cloudflare Audit Logs v2 documentation states that account audit logs are retained for 18 months. These records capture account/user/system activity and configuration changes; they are not the same as visitor HTTP request logs.

Source: https://developers.cloudflare.com/fundamentals/account/account-security/audit-logs/

## 4. Production response-header inspection

The following URLs were the intended inspection targets:

- https://tlce.store/
- https://tlce.store/privacy/
- https://tlce.store/questpulse/

An HTTPS HEAD/GET attempt from the available execution environment failed at DNS resolution for `tlce.store`; the web retrieval path also reported the site inaccessible. Therefore, no actual production response headers (for example, `Strict-Transport-Security`, `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`, or `Permissions-Policy`) are reported as observed.

The deployment workflow's production smoke test checks the HTML body for a **meta-delivered CSP**. This proves the deployed HTML is expected to contain that meta policy when the workflow passes; it does not inspect HTTP response headers.

Repository evidence:
- `.github/workflows/deploy-pages.yml` assembles the site by copying explicit HTML, CSS, JavaScript, JSON, and runtime paths.
- The workflow does not copy a `_headers` file or another response-header configuration file into the artifact.
- `apps/web/test/security-headers.test.mjs` checks CSP meta elements and the absence of inline executable scripts/event handlers. It does not test network response headers.

GitHub Pages documentation describes Pages as static hosting and documents MIME-type behavior; it does not establish that Cloudflare Pages-style `_headers` files are supported by GitHub.com Pages. GitHub Enterprise Server has a separate administrative feature for configuring Pages response headers; that is not evidence of a corresponding control on GitHub.com Pages.

Sources:
- https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages
- https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site
- https://docs.github.com/en/enterprise-server@3.20/admin/configuring-settings/configuring-user-applications-for-your-enterprise/configuring-github-pages-for-your-enterprise

**Conclusion:** Do not add a `_headers` file and assume it will be applied by GitHub.com Pages. First obtain live response-header evidence and establish the actual delivery path. If response-header controls are required, choose a supported hosting/proxy configuration only after reviewing impact and cost.

## 5. Required account-side verification

These items remain open because public documentation cannot inspect the user's provider account:

1. Confirm whether the domain is proxied through Cloudflare or resolves directly to GitHub Pages.
2. If Cloudflare is active, record the zone plan and the enabled status of Logpull (if Enterprise), Logpush jobs and destinations, Logs/Log Explorer datasets, Security Events, and any Workers/R2 datasets relevant to TLCE.
3. If Logpull is available for the plan, inspect its retention flag; do not change it during this audit.
4. Confirm the configured retention and deletion behavior for any enabled datasets and any external Logpush destination.
5. Inspect the actual production response headers for the three URLs above from a network environment that can resolve and reach the domain.
6. Update the public privacy notice only with verified provider-specific facts. Until then, retain the current cautious wording and do not promise a fixed log-retention period.

## 6. Safety and change boundary

No DNS, Cloudflare zone, proxy, Workers, D1, R2, logging, retention, account, or billing settings were changed. No paid resource was created. No secrets or access tokens were requested or stored.

This document records provider-documented behavior and explicitly marks account-specific facts as unknown. It does not certify compliance, security, or production readiness.

## 7. Follow-up evidence needed

To close the account-side portion, an authorized read-only Cloudflare account inspection is required (or user-provided screenshots/exports of the relevant settings). Do not share API tokens in chat. A narrowly scoped read-only token, if later used, should be limited to the relevant zone/log-read permissions and should not include edit permissions.
