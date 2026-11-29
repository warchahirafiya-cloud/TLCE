import {
  authorizeSpaceAction,
  type SpaceAclContext,
  type SpaceAction,
  type SpaceAclDecision,
} from "./authorization.js";

/** Minimal Cloudflare D1 surface; deliberately excludes raw SQL from callers. */
export interface D1Result<T> {
  results: T[];
  success: boolean;
  meta?: { changes?: number };
}
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run<T = Record<string, unknown>>(): Promise<D1Result<T>>;
}
export interface D1Database {
  prepare(query: string): D1PreparedStatement;
}

interface SpaceRow {
  id: string; owner_id: string; visibility: SpaceAclContext["space"]["visibility"];
  status: SpaceAclContext["space"]["status"];
}
interface MembershipRow {
  space_id: string; user_id: string;
  role: NonNullable<SpaceAclContext["membership"]>["role"];
}
interface ItemRow {
  id: string; space_id: string; created_by: string;
  visibility: NonNullable<SpaceAclContext["item"]>["visibility"];
  status: NonNullable<SpaceAclContext["item"]>["status"];
}
interface GrantRow {
  space_id: string; item_id: string | null; subject_user_id: string;
  permission: NonNullable<SpaceAclContext["grants"]>[number]["permission"];
  expires_at: string | null;
}

export type SpaceAccessResult =
  | { found: false; decision: null }
  | { found: true; decision: SpaceAclDecision; context: SpaceAclContext };

/**
 * Loads every authorization fact using tenant-scoped predicates.
 * Never fetches an item or grant by its identifier alone.
 */
export async function authorizeD1SpaceAction(
  db: D1Database,
  input: {
    spaceId: string;
    actorId: string | null;
    action: SpaceAction;
    itemId?: string;
    now?: number;
  },
): Promise<SpaceAccessResult> {
  const spaceId = input.spaceId.trim();
  if (!spaceId || spaceId.length > 160) {
    return { found: false, decision: null };
  }

  const space = await db.prepare(
    "SELECT id, owner_id, visibility, status FROM spaces WHERE id = ?1 LIMIT 1",
  ).bind(spaceId).first<SpaceRow>();
  if (!space) return { found: false, decision: null };

  const [membership, item, grants] = await Promise.all([
    input.actorId
      ? db.prepare(
          "SELECT space_id, user_id, role FROM space_members WHERE space_id = ?1 AND user_id = ?2 LIMIT 1",
        ).bind(spaceId, input.actorId).first<MembershipRow>()
      : Promise.resolve(null),
    input.itemId
      ? db.prepare(
          "SELECT id, space_id, created_by, visibility, status FROM space_items WHERE space_id = ?1 AND id = ?2 LIMIT 1",
        ).bind(spaceId, input.itemId).first<ItemRow>()
      : Promise.resolve(null),
    input.actorId
      ? db.prepare(
          "SELECT space_id, item_id, subject_user_id, permission, expires_at FROM access_grants WHERE space_id = ?1 AND subject_user_id = ?2 AND (item_id IS NULL OR item_id = ?3) AND (expires_at IS NULL OR julianday(expires_at) > julianday(?4))",
        ).bind(
          spaceId,
          input.actorId,
          input.itemId ?? null,
          new Date(input.now ?? Date.now()).toISOString(),
        ).all<GrantRow>()
      : Promise.resolve({ results: [], success: true } as D1Result<GrantRow>),
  ]);

  // A supplied but nonexistent/cross-space item is not downgraded to Space access.
  if (input.itemId && !item) {
    const context: SpaceAclContext = {
      actorId: input.actorId,
      space: { id: space.id, status: space.status, visibility: space.visibility },
      membership: membership ? {
        spaceId: membership.space_id, userId: membership.user_id, role: membership.role,
      } : null,
      item: {
        id: input.itemId, spaceId: "__unresolved_scope__", createdBy: "",
        visibility: "private", status: "deleted",
      },
      grants: [],
      now: input.now,
    };
    return { found: true, context, decision: authorizeSpaceAction(context, input.action) };
  }

  const context: SpaceAclContext = {
    actorId: input.actorId,
    space: { id: space.id, status: space.status, visibility: space.visibility },
    membership: membership ? {
      spaceId: membership.space_id, userId: membership.user_id, role: membership.role,
    } : null,
    item: item ? {
      id: item.id, spaceId: item.space_id, createdBy: item.created_by,
      visibility: item.visibility, status: item.status,
    } : null,
    grants: grants.results.map((grant) => ({
      spaceId: grant.space_id,
      itemId: grant.item_id,
      subjectUserId: grant.subject_user_id,
      permission: grant.permission,
      expiresAt: grant.expires_at,
    })),
    now: input.now,
  };

  return {
    found: true,
    context,
    decision: authorizeSpaceAction(context, input.action),
  };
}

/** Creates a Space; the migration trigger creates its owner membership atomically. */
export async function createD1Space(
  db: D1Database,
  input: { id: string; ownerId: string; name: string; slug: string; description?: string },
): Promise<void> {
  const id = input.id.trim();
  const ownerId = input.ownerId.trim();
  const name = input.name.trim();
  const slug = input.slug.trim().toLowerCase();
  const description = input.description ?? "";
  if (!id || id.length > 160 || !ownerId || ownerId.length > 160 ||
      !name || name.length > 120 || !/^[a-z0-9][a-z0-9-]{1,78}[a-z0-9]$/.test(slug) ||
      description.length > 2000) {
    throw new Error("Invalid Space creation input");
  }
  await db.prepare(
    "INSERT INTO spaces (id, owner_id, name, slug, description) VALUES (?1, ?2, ?3, ?4, ?5)",
  ).bind(id, ownerId, name, slug, description).run();
}
