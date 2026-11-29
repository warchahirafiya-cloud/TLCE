import test from "node:test";
import assert from "node:assert/strict";
import {
  authorizeD1SpaceAction,
  createD1Space,
  type D1Database,
  type D1PreparedStatement,
} from "../src/repository.js";

type Row = Record<string, unknown>;
function fakeDb(rows: Record<string, Row | null | Row[]> , log: Array<{sql:string;values:unknown[]}> = []): D1Database {
  return {
    prepare(sql: string): D1PreparedStatement {
      let values: unknown[] = [];
      const record = () => log.push({ sql, values });
      return {
        bind(...args: unknown[]) { values = args; return this; },
        async first<T>() { record(); return (rows[sql] as T | null) ?? null; },
        async all<T>() { record(); return { results: (rows[sql] as T[] | null) ?? [], success: true }; },
        async run<T>() { record(); return { results: [], success: true, meta: { changes: 1 } }; },
      };
    },
  };
}

const spaceSql = "SELECT id, owner_id, visibility, status FROM spaces WHERE id = ?1 LIMIT 1";
const memberSql = "SELECT space_id, user_id, role FROM space_members WHERE space_id = ?1 AND user_id = ?2 LIMIT 1";
const itemSql = "SELECT id, space_id, created_by, visibility, status FROM space_items WHERE space_id = ?1 AND id = ?2 LIMIT 1";
const grantsSql = "SELECT space_id, item_id, subject_user_id, permission, expires_at FROM access_grants WHERE space_id = ?1 AND subject_user_id = ?2 AND (item_id IS NULL OR item_id = ?3) AND (expires_at IS NULL OR julianday(expires_at) > julianday(?4))";

const baseRows = {
  [spaceSql]: { id: "s-a", owner_id: "issuer:user-a", visibility: "private", status: "active" },
  [memberSql]: { space_id: "s-a", user_id: "issuer:user-a", role: "owner" },
  [itemSql]: { id: "i-a", space_id: "s-a", created_by: "issuer:user-a", visibility: "restricted", status: "published" },
  [grantsSql]: [],
};

test("loads the Space by exact ID and membership by Space plus authenticated principal", async () => {
  const log: Array<{sql:string;values:unknown[]}> = [];
  const db = fakeDb(baseRows, log);
  const result = await authorizeD1SpaceAction(db, {
    spaceId: "s-a", actorId: "issuer:user-a", itemId: "i-a", action: "items:update",
  });
  assert.equal(result.found, true);
  if (result.found) assert.equal(result.decision.allowed, true);
  assert.deepEqual(log.find((x) => x.sql === memberSql)?.values, ["s-a", "issuer:user-a"]);
  assert.deepEqual(log.find((x) => x.sql === itemSql)?.values, ["s-a", "i-a"]);
});

test("an item ID from another Space is not resolved or authorized", async () => {
  const rows = { ...baseRows, [itemSql]: null };
  const result = await authorizeD1SpaceAction(fakeDb(rows), {
    spaceId: "s-a", actorId: "issuer:user-a", itemId: "foreign-item", action: "items:read",
  });
  assert.equal(result.found, true);
  if (result.found) assert.equal(result.decision.allowed, false);
});

test("membership from another tenant cannot be loaded by user ID alone", async () => {
  const rows = { ...baseRows, [memberSql]: null };
  const result = await authorizeD1SpaceAction(fakeDb(rows), {
    spaceId: "s-a", actorId: "issuer:user-b", action: "space:read",
  });
  assert.equal(result.found, true);
  if (result.found) assert.equal(result.decision.allowed, false);
});

test("grant query is tenant-, subject-, item-scope-, and expiry-constrained", async () => {
  const log: Array<{sql:string;values:unknown[]}> = [];
  await authorizeD1SpaceAction(fakeDb(baseRows, log), {
    spaceId: "s-a", actorId: "issuer:user-b", itemId: "i-a",
    action: "items:read", now: Date.parse("2026-11-29T12:00:00Z"),
  });
  const query = log.find((x) => x.sql === grantsSql);
  assert.ok(query);
  assert.deepEqual(query.values.slice(0, 3), ["s-a", "issuer:user-b", "i-a"]);
  assert.equal(query.values[3], "2026-11-29T12:00:00.000Z");
});

test("missing Space fails closed without querying tenant data", async () => {
  const log: Array<{sql:string;values:unknown[]}> = [];
  const result = await authorizeD1SpaceAction(fakeDb({ [spaceSql]: null }, log), {
    spaceId: "missing", actorId: "issuer:user-a", action: "space:read",
  });
  assert.deepEqual(result, { found: false, decision: null });
  assert.equal(log.length, 1);
});

test("invalid Space creation input is rejected before SQL execution", async () => {
  let called = false;
  const db = { prepare() { called = true; throw new Error("must not execute"); } } as D1Database;
  await assert.rejects(() => createD1Space(db, {
    id: "s", ownerId: "u", name: "Bad", slug: "x",
  }), /Invalid Space creation input/);
  assert.equal(called, false);
});

test("Space creation uses bound parameters and relies on atomic owner trigger", async () => {
  const log: Array<{sql:string;values:unknown[]}> = [];
  await createD1Space(fakeDb({}, log), {
    id: "s-a", ownerId: "issuer:user-a", name: "Main Space",
    slug: "main-space", description: "Workspace",
  });
  assert.equal(log.length, 1);
  assert.deepEqual(log[0]?.values, ["s-a", "issuer:user-a", "Main Space", "main-space", "Workspace"]);
  assert.match(log[0]!.sql, /INSERT INTO spaces/);
});
