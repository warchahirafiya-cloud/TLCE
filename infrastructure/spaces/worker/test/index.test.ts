import test from "node:test";
import assert from "node:assert/strict";
import worker from "../index.js";

const env = {
  CF_ACCESS_TEAM_DOMAIN: "example.cloudflareaccess.com",
  CF_ACCESS_AUD: "spaces-audience",
  TLCE_ORIGIN: "https://tlce.store",
  SPACES_DB: { prepare() { throw new Error("DB must not be touched in these tests"); } },
} as never;

test("health endpoint is public and does not reveal configuration", async () => {
  const response = await worker.fetch(new Request("https://spaces.test/health"), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { service: "TLCE Spaces API", status: "ok" });
});

test("unknown routes do not reach the database", async () => {
  const response = await worker.fetch(new Request("https://spaces.test/not-a-route"), env);
  assert.equal(response.status, 404);
});

test("Spaces API rejects missing Access identity before touching D1", async () => {
  const response = await worker.fetch(new Request("https://spaces.test/api/spaces/space-a"), env);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "Authentication required" });
});

test("Spaces API rejects untrusted browser origins", async () => {
  const response = await worker.fetch(new Request("https://spaces.test/api/spaces/space-a", {
    headers: { origin: "https://attacker.example" },
  }), env);
  assert.equal(response.status, 403);
});

test("preflight is limited to the configured TLCE origin", async () => {
  const allowed = await worker.fetch(new Request("https://spaces.test/api/spaces", {
    method: "OPTIONS", headers: { origin: "https://tlce.store" },
  }), env);
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get("access-control-allow-origin"), "https://tlce.store");
  const denied = await worker.fetch(new Request("https://spaces.test/api/spaces", {
    method: "OPTIONS", headers: { origin: "https://attacker.example" },
  }), env);
  assert.equal(denied.status, 403);
});

test("unsupported methods are rejected without authentication or database access", async () => {
  const response = await worker.fetch(new Request("https://spaces.test/api/spaces", { method: "DELETE" }), env);
  assert.equal(response.status, 405);
});
