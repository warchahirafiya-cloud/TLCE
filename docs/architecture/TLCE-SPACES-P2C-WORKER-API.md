# TLCE Spaces Worker — P2c API boundary

## Routes
- `GET /health`: non-sensitive liveness response.
- `POST /api/spaces`: requires Cloudflare Access identity; creates a Space owned by the verifier's issuer-namespaced principal ID. The P1 database trigger creates the owner membership atomically.
- `GET /api/spaces/:spaceId`: requires membership/grant authorization via the P2a evaluator and P2b tenant-scoped repository.
- `GET /api/spaces/:spaceId/items/:itemId`: requires item-level authorization; the item is selected with both Space ID and item ID.

## Security
- The raw Access JWT is verified using the shared Cloudflare Access verifier. Request body fields cannot choose an owner or role.
- Missing/inaccessible resources return the same 404 response.
- D1 values are parameterized; item and membership queries are tenant-scoped.
- Browser origins are restricted to the configured TLCE origin.
- Responses are private/no-store and omit internal R2 keys and membership/grant internals.
- No list/discovery route is exposed; unlisted resources cannot be enumerated through this API.

## Local configuration and deployment gate
The Worker requires a dedicated D1 binding named `SPACES_DB`, `CF_ACCESS_TEAM_DOMAIN`, and `CF_ACCESS_AUD`. Do not reuse the existing Integration Worker or its production configuration. No Cloudflare database is created, no migration is applied remotely, no secret is configured, and no deployment is performed by this change. Configure a real D1 database ID and Access application only after a separate reviewed provisioning step.
