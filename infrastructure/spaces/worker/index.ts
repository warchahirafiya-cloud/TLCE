import { createCloudflareAccessVerifier } from "../../../core/identity/src/cloudflare-access.js";
import type { D1Database } from "../src/repository.js";
import { authorizeD1SpaceAction, createD1Space } from "../src/repository.js";

interface Env {
  SPACES_DB: D1Database;
  CF_ACCESS_TEAM_DOMAIN: string;
  CF_ACCESS_AUD: string;
  TLCE_ORIGIN?: string;
}
interface SpaceDetail {
  id: string; name: string; slug: string; description: string;
  visibility: string; status: string; created_at: string; updated_at: string;
}
interface ItemDetail {
  id: string; title: string; item_type: string; body: string;
  visibility: string; status: string; created_at: string; updated_at: string;
}

function json(body: unknown, status = 200, origin?: string): Response {
  const headers: Record<string, string> = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "vary": "Origin",
  };
  if (origin) headers["access-control-allow-origin"] = origin;
  return new Response(JSON.stringify(body), { status, headers });
}
function corsOrigin(request: Request, env: Env): string | undefined {
  const origin = request.headers.get("origin");
  return origin && env.TLCE_ORIGIN && origin === env.TLCE_ORIGIN ? origin : undefined;
}
function validId(value: string): boolean {
  return value.length > 0 && value.length <= 160 && /^[A-Za-z0-9:_-]+$/.test(value);
}

async function authenticate(request: Request, env: Env): Promise<string | null> {
  if (!env.CF_ACCESS_TEAM_DOMAIN || !env.CF_ACCESS_AUD) return null;
  const token = request.headers.get("cf-access-jwt-assertion");
  if (!token) return null;
  const verifier = createCloudflareAccessVerifier({
    teamDomain: env.CF_ACCESS_TEAM_DOMAIN,
    audience: env.CF_ACCESS_AUD,
  });
  const identity = await verifier.verify(token);
  return identity?.principalId ?? null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = corsOrigin(request, env);
    if (request.method === "OPTIONS") {
      if (!origin) return json({ error: "Origin not allowed" }, 403);
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": origin,
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers": "content-type",
          "access-control-max-age": "600",
          "vary": "Origin",
        },
      });
    }
    if (request.headers.has("origin") && !origin) return json({ error: "Origin not allowed" }, 403);
    if (url.pathname === "/health" && request.method === "GET") {
      return json({ service: "TLCE Spaces API", status: "ok" }, 200, origin);
    }
    if (!url.pathname.startsWith("/api/spaces")) return json({ error: "Not found" }, 404, origin);
    if (request.method !== "GET" && request.method !== "POST") {
      return json({ error: "Method not allowed" }, 405, origin);
    }

    const principalId = await authenticate(request, env);
    if (!principalId) return json({ error: "Authentication required" }, 401, origin);

    if (url.pathname === "/api/spaces" && request.method === "POST") {
      const length = Number(request.headers.get("content-length") ?? "0");
      if (Number.isFinite(length) && length > 8192) return json({ error: "Payload too large" }, 413, origin);
      let body: unknown;
      try { body = await request.json(); } catch { return json({ error: "Invalid JSON" }, 400, origin); }
      if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid input" }, 400, origin);
      const input = body as Record<string, unknown>;
      if (typeof input.name !== "string" || typeof input.slug !== "string" ||
          (input.description !== undefined && typeof input.description !== "string")) {
        return json({ error: "Invalid input" }, 400, origin);
      }
      const id = crypto.randomUUID();
      try {
        await createD1Space(env.SPACES_DB, {
          id, ownerId: principalId, name: input.name, slug: input.slug,
          description: typeof input.description === "string" ? input.description : "",
        });
        return json({ id, status: "created" }, 201, origin);
      } catch {
        // Do not disclose whether a slug or another unique value already exists.
        return json({ error: "Space could not be created" }, 409, origin);
      }
    }

    const match = url.pathname.match(/^\/api\/spaces\/([^/]+)(?:\/items\/([^/]+))?$/);
    if (!match || !validId(match[1]! ) || (match[2] && !validId(match[2]))) {
      return json({ error: "Not found" }, 404, origin);
    }
    const spaceId = decodeURIComponent(match[1]!);
    const itemId = match[2] ? decodeURIComponent(match[2]) : undefined;
    const access = await authorizeD1SpaceAction(env.SPACES_DB, {
      spaceId, actorId: principalId, itemId,
      action: itemId ? "items:read" : "space:read",
    });
    if (!access.found || !access.decision.allowed) return json({ error: "Not found" }, 404, origin);

    if (itemId) {
      const item = await env.SPACES_DB.prepare(
        "SELECT id, title, item_type, body, visibility, status, created_at, updated_at FROM space_items WHERE space_id = ?1 AND id = ?2 LIMIT 1",
      ).bind(spaceId, itemId).first<ItemDetail>();
      if (!item || item.status !== "published") return json({ error: "Not found" }, 404, origin);
      return json({ item }, 200, origin);
    }

    const space = await env.SPACES_DB.prepare(
      "SELECT id, name, slug, description, visibility, status, created_at, updated_at FROM spaces WHERE id = ?1 LIMIT 1",
    ).bind(spaceId).first<SpaceDetail>();
    if (!space || space.status !== "active") return json({ error: "Not found" }, 404, origin);
    return json({ space }, 200, origin);
  },
};
