import test from "node:test";
import assert from "node:assert/strict";
import { MODULE_RPC_PROTOCOL_VERSION, type ModuleExecutionIdentity, type ModuleRpcRequest } from "../../../packages/contracts/src/module-execution";
import { MockModuleExecutionAdapter } from "../src/module-execution-mock";

const identity: ModuleExecutionIdentity = {
  moduleId: "quest-pulse",
  moduleVersion: "1.0.0",
  tenantId: "tenant-a",
};

function request(overrides: Partial<ModuleRpcRequest> = {}): ModuleRpcRequest {
  return {
    protocolVersion: MODULE_RPC_PROTOCOL_VERSION,
    requestId: "req-001",
    method: "profile.read",
    payload: { profileId: "profile-1" },
    ...overrides,
  };
}

function authorizedAdapter() {
  return new MockModuleExecutionAdapter({
    authorize: (caller, capability) =>
      caller.moduleId === "quest-pulse" &&
      caller.tenantId === "tenant-a" &&
      capability.resource === "profile" &&
      capability.action === "read",
    handlers: {
      "profile.read": async (caller, payload) => ({
        tenant: caller.tenantId,
        module: caller.moduleId,
        received: payload,
      }),
    },
  });
}

test("executes an explicitly authorized method using host-supplied identity", async () => {
  const adapter = authorizedAdapter();
  const response = await adapter.execute(identity, request());
  assert.deepEqual(response, {
    protocolVersion: MODULE_RPC_PROTOCOL_VERSION,
    requestId: "req-001",
    ok: true,
    result: {
      tenant: "tenant-a",
      module: "quest-pulse",
      received: { profileId: "profile-1" },
    },
  });
});

test("rejects unsupported protocol versions with a typed error", async () => {
  const response = await authorizedAdapter().execute(identity, request({
    protocolVersion: "99" as typeof MODULE_RPC_PROTOCOL_VERSION,
  }));
  assert.equal(response.ok, false);
  if (!response.ok) assert.equal(response.error.code, "UNSUPPORTED_PROTOCOL");
  assert.equal(response.requestId, "req-001");
});

test("rejects malformed request identifiers", async () => {
  const response = await authorizedAdapter().execute(identity, request({ requestId: "bad id" }));
  assert.equal(response.ok, false);
  if (!response.ok) assert.equal(response.error.code, "INVALID_REQUEST");
});

test("rejects unknown RPC methods", async () => {
  const response = await authorizedAdapter().execute(identity, request({
    method: "host.execute" as ModuleRpcRequest["method"],
  }));
  assert.equal(response.ok, false);
  if (!response.ok) assert.equal(response.error.code, "METHOD_NOT_ALLOWED");
});

test("rejects prototype-bearing payload objects", async () => {
  const payload = Object.create({ inherited: true }) as Record<string, unknown>;
  payload.profileId = "profile-1";
  const response = await authorizedAdapter().execute(identity, request({ payload: payload as unknown as ModuleRpcRequest["payload"] }));
  assert.equal(response.ok, false);
  if (!response.ok) assert.equal(response.error.code, "INVALID_REQUEST");
});

test("rejects unsafe prototype-related payload keys", async () => {
  const payload: Record<string, unknown> = {};
  Object.defineProperty(payload, "__proto__", { value: { polluted: true }, enumerable: true });
  const response = await authorizedAdapter().execute(identity, request({ payload: payload as ModuleRpcRequest["payload"] }));
  assert.equal(response.ok, false);
  if (!response.ok) assert.equal(response.error.code, "INVALID_REQUEST");
  assert.equal(({} as { polluted?: boolean }).polluted, undefined);
});

test("rejects accessors without invoking them", async () => {
  let getterCalls = 0;
  const payload = {};
  Object.defineProperty(payload, "profileId", {
    enumerable: true,
    get() { getterCalls += 1; return "profile-1"; },
  });
  const response = await authorizedAdapter().execute(identity, request({ payload }));
  assert.equal(response.ok, false);
  if (!response.ok) assert.equal(response.error.code, "INVALID_REQUEST");
  assert.equal(getterCalls, 0);
});

test("rejects oversized payloads", async () => {
  const adapter = new MockModuleExecutionAdapter({
    maxPayloadBytes: 8,
    authorize: () => true,
    handlers: { "profile.read": () => null },
  });
  const response = await adapter.execute(identity, request({ payload: { text: "payload-too-large" } }));
  assert.equal(response.ok, false);
  if (!response.ok) assert.equal(response.error.code, "PAYLOAD_TOO_LARGE");
});

test("rejects excessively nested payloads", async () => {
  const adapter = new MockModuleExecutionAdapter({
    maxPayloadDepth: 2,
    authorize: () => true,
    handlers: { "profile.read": () => null },
  });
  const response = await adapter.execute(identity, request({
    payload: { a: { b: { c: "too-deep" } } },
  }));
  assert.equal(response.ok, false);
  if (!response.ok) assert.equal(response.error.code, "PAYLOAD_TOO_DEEP");
});

test("rejects non-JSON values and sparse arrays", async () => {
  const adapter = authorizedAdapter();
  const nonJson = await adapter.execute(identity, request({ payload: Number.NaN }));
  assert.equal(nonJson.ok, false);
  if (!nonJson.ok) assert.equal(nonJson.error.code, "INVALID_REQUEST");

  const sparse: unknown[] = [];
  sparse.length = 2;
  sparse[1] = "value";
  const sparseResponse = await adapter.execute(identity, request({
    requestId: "req-sparse",
    payload: sparse as unknown as ModuleRpcRequest["payload"],
  }));
  assert.equal(sparseResponse.ok, false);
  if (!sparseResponse.ok) assert.equal(sparseResponse.error.code, "INVALID_REQUEST");
});

test("denies capabilities by default", async () => {
  const adapter = new MockModuleExecutionAdapter({
    handlers: { "profile.read": () => ({ private: true }) },
  });
  const response = await adapter.execute(identity, request());
  assert.equal(response.ok, false);
  if (!response.ok) assert.equal(response.error.code, "CAPABILITY_DENIED");
});

test("enforces module and tenant policy from host-supplied identity", async () => {
  const adapter = authorizedAdapter();
  const otherTenant = await adapter.execute({ ...identity, tenantId: "tenant-b" }, request());
  assert.equal(otherTenant.ok, false);
  if (!otherTenant.ok) assert.equal(otherTenant.error.code, "CAPABILITY_DENIED");

  const otherModule = await adapter.execute({ ...identity, moduleId: "other-module" }, request());
  assert.equal(otherModule.ok, false);
  if (!otherModule.ok) assert.equal(otherModule.error.code, "CAPABILITY_DENIED");
});

test("rejects replayed request IDs within the in-memory tracking window", async () => {
  let calls = 0;
  const adapter = new MockModuleExecutionAdapter({
    authorize: () => true,
    handlers: { "profile.read": () => { calls += 1; return { ok: true }; } },
  });
  const first = await adapter.execute(identity, request());
  const replay = await adapter.execute(identity, request());
  assert.equal(first.ok, true);
  assert.equal(replay.ok, false);
  if (!replay.ok) assert.equal(replay.error.code, "REPLAY_DETECTED");
  assert.equal(calls, 1);
});

test("bounds replay tracking and documents that evicted IDs can be reused", async () => {
  const adapter = new MockModuleExecutionAdapter({
    maxTrackedRequests: 1,
    authorize: () => true,
    handlers: { "profile.read": () => null },
  });
  const first = await adapter.execute(identity, request({ requestId: "req-a" }));
  const second = await adapter.execute(identity, request({ requestId: "req-b" }));
  const afterEviction = await adapter.execute(identity, request({ requestId: "req-a" }));
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(afterEviction.ok, true);
});

test("does not expose handler exception details", async () => {
  const adapter = new MockModuleExecutionAdapter({
    authorize: () => true,
    handlers: { "profile.read": () => { throw new Error("secret-token=do-not-leak"); } },
  });
  const response = await adapter.execute(identity, request());
  assert.equal(response.ok, false);
  if (!response.ok) {
    assert.equal(response.error.code, "INTERNAL_ERROR");
    assert.equal(response.error.message, "Module execution failed");
    assert.equal(response.error.message.includes("secret-token"), false);
  }
});
