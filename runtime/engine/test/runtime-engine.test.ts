import test from "node:test";
import assert from "node:assert/strict";
import { ModuleRegistry } from "../src/module-registry";
import { RuntimeEngine } from "../src/runtime-engine";
import type { ModuleContext, ModuleManifest, TLCEModule } from "../../../packages/contracts/src/module";

const manifest: ModuleManifest = {
  id: "quest-pulse",
  displayName: "QuestPulse",
  version: "1.0.0",
  description: "Internal TLCE module",
  apiVersion: "1",
  entrypoint: "./src/index.ts",
  dependencies: [],
  requestedPermissions: [{ resource: "profile", actions: ["read"] }],
};

test("starts, reports health, and stops a module", async () => {
  const calls: string[] = [];
  let captured: ModuleContext | undefined;
  const module: TLCEModule = {
    async initialize(context) { calls.push("initialize"); captured = context; },
    async start() { calls.push("start"); },
    async health() { return { state: "ready", checkedAt: new Date(0).toISOString() }; },
    async stop() { calls.push("stop"); },
  };
  const registry = new ModuleRegistry();
  registry.register(manifest, module);
  const engine = new RuntimeEngine(registry, { requestIdFactory: () => "test-request" });

  await engine.startModule("quest-pulse");
  assert.equal(engine.isActive("quest-pulse"), true);
  assert.equal(engine.lifecycleState("quest-pulse"), "ready");
  assert.deepEqual(calls, ["initialize", "start"]);
  assert.equal(captured?.requestId, "test-request");
  assert.deepEqual(captured?.grantedPermissions, []);
  assert.equal(Object.isFrozen(captured), true);
  assert.equal(Object.isFrozen(captured?.grantedPermissions), true);
  assert.equal((await engine.health("quest-pulse")).state, "ready");

  await engine.stopModule("quest-pulse");
  assert.equal(engine.isActive("quest-pulse"), false);
  assert.equal(engine.lifecycleState("quest-pulse"), "stopped");
  assert.deepEqual(calls, ["initialize", "start", "stop"]);
});

test("rejects unknown modules", async () => {
  const engine = new RuntimeEngine(new ModuleRegistry());
  await assert.rejects(() => engine.startModule("missing"), /Unknown module/);
});

test("rejects permissions that the module did not request", async () => {
  const registry = new ModuleRegistry();
  const module: TLCEModule = {
    async initialize() {}, async start() {},
    async health() { return { state: "ready", checkedAt: new Date(0).toISOString() }; },
    async stop() {},
  };
  registry.register(manifest, module);
  const engine = new RuntimeEngine(registry, {
    permissionPolicy: () => [{ resource: "billing", actions: ["read"] }],
  });
  await assert.rejects(() => engine.startModule("quest-pulse"), /not requested/);
  assert.equal(engine.isActive("quest-pulse"), false);
  assert.equal(engine.lifecycleState("quest-pulse"), "failed");
});

test("cleans up a module when startup fails", async () => {
  const calls: string[] = [];
  const registry = new ModuleRegistry();
  const module: TLCEModule = {
    async initialize() { calls.push("initialize"); },
    async start() { calls.push("start"); throw new Error("startup failed"); },
    async health() { return { state: "failed", checkedAt: new Date(0).toISOString() }; },
    async stop() { calls.push("stop"); },
  };
  registry.register({ ...manifest, requestedPermissions: [] }, module);
  const engine = new RuntimeEngine(registry);
  await assert.rejects(() => engine.startModule("quest-pulse"), /startup failed/);
  assert.deepEqual(calls, ["initialize", "start", "stop"]);
  assert.equal(engine.isActive("quest-pulse"), false);
});

test("rolls back newly started dependencies when a dependent module fails", async () => {
  const calls: string[] = [];
  const registry = new ModuleRegistry();
  const dependency: ModuleManifest = {
    ...manifest,
    id: "tlce-core",
    displayName: "TLCE Core",
    dependencies: [],
    requestedPermissions: [],
  };
  const application: ModuleManifest = {
    ...manifest,
    dependencies: [{ moduleId: "tlce-core", versionRange: "^1.0.0" }],
    requestedPermissions: [],
  };
  registry.register(application, {
    async initialize() {},
    async start() { calls.push("app:start"); throw new Error("app startup failed"); },
    async health() { return { state: "failed", checkedAt: new Date(0).toISOString() }; },
    async stop() { calls.push("app:stop"); },
  });
  registry.register(dependency, {
    async initialize() {},
    async start() { calls.push("core:start"); },
    async health() { return { state: "ready", checkedAt: new Date(0).toISOString() }; },
    async stop() { calls.push("core:stop"); },
  });

  const engine = new RuntimeEngine(registry);
  await assert.rejects(() => engine.startModule("quest-pulse"), /app startup failed/);

  assert.deepEqual(calls, ["core:start", "app:start", "app:stop", "core:stop"]);
  assert.equal(engine.isActive("tlce-core"), false);
  assert.equal(engine.lifecycleState("tlce-core"), "stopped");
  assert.equal(engine.isActive("quest-pulse"), false);
});

test("coalesces concurrent starts into one lifecycle execution", async () => {
  let initializeCount = 0, startCount = 0;
  let releaseStart!: () => void;
  const gate = new Promise<void>((resolve) => { releaseStart = resolve; });
  const registry = new ModuleRegistry();
  registry.register({ ...manifest, requestedPermissions: [] }, {
    async initialize() { initializeCount += 1; },
    async start() { startCount += 1; await gate; },
    async health() { return { state: "ready", checkedAt: new Date(0).toISOString() }; },
    async stop() {},
  });
  const engine = new RuntimeEngine(registry);
  const first = engine.startModule("quest-pulse"), second = engine.startModule("quest-pulse");
  await Promise.resolve();
  releaseStart();
  await Promise.all([first, second]);
  assert.equal(initializeCount, 1);
  assert.equal(startCount, 1);
  assert.equal(engine.isActive("quest-pulse"), true);
});

test("serializes concurrent stops into one stop call", async () => {
  let stopCount = 0, releaseStop!: () => void;
  const gate = new Promise<void>((resolve) => { releaseStop = resolve; });
  const registry = new ModuleRegistry();
  registry.register({ ...manifest, requestedPermissions: [] }, {
    async initialize() {}, async start() {},
    async health() { return { state: "ready", checkedAt: new Date(0).toISOString() }; },
    async stop() { stopCount += 1; await gate; },
  });
  const engine = new RuntimeEngine(registry);
  await engine.startModule("quest-pulse");
  const first = engine.stopModule("quest-pulse"), second = engine.stopModule("quest-pulse");
  await Promise.resolve();
  releaseStop();
  await Promise.all([first, second]);
  assert.equal(stopCount, 1);
  assert.equal(engine.isActive("quest-pulse"), false);
});

test("validates module health reports", async () => {
  const registry = new ModuleRegistry();
  registry.register({ ...manifest, requestedPermissions: [] }, {
    async initialize() {}, async start() {},
    async health() { return { state: "ready", checkedAt: "not-a-date" }; },
    async stop() {},
  });
  const engine = new RuntimeEngine(registry);
  await assert.rejects(() => engine.health("quest-pulse"), /invalid health report/);
});

test("rejects duplicate or empty permission grants", async () => {
  const registry = new ModuleRegistry();
  registry.register(manifest, {
    async initialize() {}, async start() {},
    async health() { return { state: "ready", checkedAt: new Date(0).toISOString() }; },
    async stop() {},
  });
  const engine = new RuntimeEngine(registry, {
    permissionPolicy: () => [{ resource: "profile", actions: ["read", "read"] }],
  });
  await assert.rejects(() => engine.startModule("quest-pulse"), /not requested/);
});

test("rejects an empty request identifier", async () => {
  const registry = new ModuleRegistry();
  registry.register({ ...manifest, requestedPermissions: [] }, {
    async initialize() {}, async start() {},
    async health() { return { state: "ready", checkedAt: new Date(0).toISOString() }; },
    async stop() {},
  });
  const engine = new RuntimeEngine(registry, { requestIdFactory: () => " " });
  await assert.rejects(() => engine.startModule("quest-pulse"), /non-empty string/);
});
