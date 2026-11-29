# Spaces P2b — tenant-scoped D1 repository

## Scope
This change adds a small D1 repository boundary over the P1 schema and P2a ACL evaluator. It does not add HTTP routes, provision Cloudflare resources, run migrations against a live database, or enable production traffic.

## Security invariants
- A Space is selected by its primary key; every child lookup includes both `space_id` and the child identifier.
- Membership lookup is constrained by both `space_id` and the verified principal ID.
- Grant lookup is constrained by Space, subject, item scope, and expiry.
- All user-provided values are bound parameters, never interpolated into SQL.
- A missing Space or unresolved requested item fails closed.
- The repository consumes an already verified principal. It does not parse headers or trust a caller-supplied identity claim.
- The P2a policy evaluator remains the sole decision point for role and grant semantics.

## Integration contract
The Worker must first call `createCloudflareAccessVerifier(...).verify(token)`; pass only its `principalId` to `authorizeD1SpaceAction`. Never pass the raw JWT subject from an unverified token. Route handlers must return a non-enumerating not-found response for both missing and inaccessible resources.

## Not established by this PR
No production D1 binding, Worker route, Cloudflare Access application, secret, deployment, or live migration is created or changed. This is repository-layer groundwork only.
