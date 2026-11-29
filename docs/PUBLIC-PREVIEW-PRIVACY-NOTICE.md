# Public Preview — Privacy and Data Notice

**Status:** Operational transparency notice, not a final legal privacy policy.  
**As of:** 2026-11-29  
**Scope:** Public static TLCE / QuestPulse / Store preview.

## Verified frontend behavior
- Public pages load static HTML, CSS, JavaScript, and public JSON catalogues.
- QuestPulse saves selected guide IDs in browser localStorage under tlce.questpulse.saved-guides.v1.
- This save feature does not create an account or synchronize between devices.
- The current public preview does not enable account registration, developer submissions, file uploads, purchases, payments, or subscriptions.
- The frontend CSP restricts scripts, styles, images, fonts, connections, and form actions to same-origin (with the declared data image exception).

## Infrastructure caveat
The site host/CDN may process request metadata such as IP address, user-agent, request path, and timestamps in operational/security logs. Provider retention, access, and deletion settings have not been independently verified for this release. Do not publish a specific retention period or claim that no technical logs exist.

## Required before account/data/transaction features
1. Complete a jurisdiction-aware privacy policy and terms of use review.
2. Inventory every data field, purpose, legal basis, processor, transfer, and recipient.
3. Define retention, deletion propagation, backup expiry, and user request handling.
4. Review cookies/analytics/third-party scripts and consent requirements before enabling any.
5. Verify hosting/CDN log settings and document actual retention/access controls.
6. Re-review privacy and security before enabling registration, uploads, publishing, payments, or subscriptions.

## Explicit limitations
This notice is not legal advice and does not certify legal or regulatory compliance. Update it whenever the deployed behavior or infrastructure changes.
