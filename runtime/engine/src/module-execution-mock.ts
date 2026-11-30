import {
  MODULE_RPC_PROTOCOL_VERSION,
  type JsonValue,
  type ModuleCapability,
  type ModuleExecutionAdapter,
  type ModuleExecutionIdentity,
  type ModuleRpcErrorCode,
  type ModuleRpcMethod,
  type ModuleRpcResponse,
} from "../../../packages/contracts/src/module-execution.js";

export const MOCK_RPC_LIMITS = Object.freeze({
  maxPayloadBytes: 16 * 1024,
  maxPayloadDepth: 16,
  maxTrackedRequests: 2_048,
});

type RpcHandler = (
  identity: Readonly<ModuleExecutionIdentity>,
  payload: JsonValue,
) => JsonValue | Promise<JsonValue>;

export interface MockModuleExecutionAdapterOptions {
  authorize?: (
    identity: Readonly<ModuleExecutionIdentity>,
    capability: Readonly<ModuleCapability>,
  ) => boolean;
  handlers?: Partial<Record<ModuleRpcMethod, RpcHandler>>;
  maxPayloadBytes?: number;
  maxPayloadDepth?: number;
  maxTrackedRequests?: number;
}

const METHOD_CAPABILITIES: Readonly<Record<ModuleRpcMethod, ModuleCapability>> = Object.freeze({
  "profile.read": Object.freeze({ resource: "profile", action: "read" }),
  "profile.update": Object.freeze({ resource: "profile", action: "write" }),
  "audit.append": Object.freeze({ resource: "audit", action: "append" }),
});

const METHODS = new Set<string>(Object.keys(METHOD_CAPABILITIES));
const REQUEST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const MODULE_ID_PATTERN = /^[a-z][a-z0-9-]{2,63}$/;
const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?$/;
const TENANT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

class RpcValidationError extends Error {
  constructor(readonly code: ModuleRpcErrorCode, message: string) {
    super(message);
    this.name = "RpcValidationError";
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertExactDataKeys(value: Record<string, unknown>, expected: string[]): void {
  const keys = Reflect.ownKeys(value);
  if (keys.some((key) => typeof key !== "string" || !expected.includes(key)) ||
      expected.some((key) => !Object.prototype.hasOwnProperty.call(value, key))) {
    throw new RpcValidationError("INVALID_REQUEST", "Object has missing or unexpected fields");
  }
  for (const key of expected) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      throw new RpcValidationError("INVALID_REQUEST", "Accessor and non-enumerable fields are not allowed");
    }
  }
}

function validateJsonValue(value: unknown, depth: number, maxDepth: number): asserts value is JsonValue {
  if (depth > maxDepth) {
    throw new RpcValidationError("PAYLOAD_TOO_DEEP", "Payload nesting exceeds the configured limit");
  }
  if (value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new RpcValidationError("INVALID_REQUEST", "Payload numbers must be finite");
    return;
  }
  if (Array.isArray(value)) {
    if (Object.getPrototypeOf(value) !== Array.prototype) {
      throw new RpcValidationError("INVALID_REQUEST", "Non-standard arrays are not allowed");
    }
    const keys = Reflect.ownKeys(value);
    if (keys.some((key) => key !== "length" &&
        (typeof key !== "string" || !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length))) {
      throw new RpcValidationError("INVALID_REQUEST", "Array properties are not allowed");
    }
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.prototype.hasOwnProperty.call(value, index)) {
        throw new RpcValidationError("INVALID_REQUEST", "Sparse arrays are not allowed");
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
        throw new RpcValidationError("INVALID_REQUEST", "Array accessors are not allowed");
      }
      validateJsonValue(descriptor.value, depth + 1, maxDepth);
    }
    return;
  }
  if (!isPlainRecord(value)) {
    throw new RpcValidationError("INVALID_REQUEST", "Payload must contain only plain JSON objects");
  }
  const keys = Reflect.ownKeys(value);
  for (const key of keys) {
    if (typeof key !== "string" || key === "__proto__" || key === "prototype" || key === "constructor") {
      throw new RpcValidationError("INVALID_REQUEST", "Unsafe object key");
    }
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !("value" in descriptor) || descriptor.enumerable !== true) {
      throw new RpcValidationError("INVALID_REQUEST", "Accessor and non-enumerable fields are not allowed");
    }
    validateJsonValue(descriptor.value, depth + 1, maxDepth);
  }
}

function validateIdentity(identity: unknown): asserts identity is Readonly<ModuleExecutionIdentity> {
  if (!isPlainRecord(identity)) {
    throw new RpcValidationError("INVALID_REQUEST", "Host execution identity is invalid");
  }
  assertExactDataKeys(identity, ["moduleId", "moduleVersion", "tenantId"]);
  if (typeof identity.moduleId !== "string" || !MODULE_ID_PATTERN.test(identity.moduleId) ||
      typeof identity.moduleVersion !== "string" || !VERSION_PATTERN.test(identity.moduleVersion) ||
      typeof identity.tenantId !== "string" || !TENANT_ID_PATTERN.test(identity.tenantId)) {
    throw new RpcValidationError("INVALID_REQUEST", "Host execution identity is invalid");
  }
}

interface ValidatedRequest {
  protocolVersion: typeof MODULE_RPC_PROTOCOL_VERSION;
  requestId: string;
  method: ModuleRpcMethod;
  payload: JsonValue;
}

function readSafeRequestId(input: unknown): string {
  if (!isPlainRecord(input)) return "";
  const descriptor = Object.getOwnPropertyDescriptor(input, "requestId");
  return descriptor && "value" in descriptor &&
    typeof descriptor.value === "string" && REQUEST_ID_PATTERN.test(descriptor.value)
    ? descriptor.value
    : "";
}

function validateRequest(
  input: unknown,
  maxPayloadBytes: number,
  maxPayloadDepth: number,
): ValidatedRequest {
  if (!isPlainRecord(input)) {
    throw new RpcValidationError("INVALID_REQUEST", "RPC request must be a plain object");
  }
  assertExactDataKeys(input, ["protocolVersion", "requestId", "method", "payload"]);
  if (input.protocolVersion !== MODULE_RPC_PROTOCOL_VERSION) {
    throw new RpcValidationError("UNSUPPORTED_PROTOCOL", "Unsupported RPC protocol version");
  }
  if (typeof input.requestId !== "string" || !REQUEST_ID_PATTERN.test(input.requestId)) {
    throw new RpcValidationError("INVALID_REQUEST", "RPC request ID is invalid");
  }
  if (typeof input.method !== "string" || !METHODS.has(input.method)) {
    throw new RpcValidationError("METHOD_NOT_ALLOWED", "RPC method is not allowed");
  }
  validateJsonValue(input.payload, 0, maxPayloadDepth);
  const serialized = JSON.stringify(input.payload);
  if (new TextEncoder().encode(serialized).byteLength > maxPayloadBytes) {
    throw new RpcValidationError("PAYLOAD_TOO_LARGE", "RPC payload exceeds the configured byte limit");
  }
  return {
    protocolVersion: MODULE_RPC_PROTOCOL_VERSION,
    requestId: input.requestId,
    method: input.method as ModuleRpcMethod,
    payload: input.payload,
  };
}

function failure(requestId: string, code: ModuleRpcErrorCode, message: string): ModuleRpcResponse {
  return {
    protocolVersion: MODULE_RPC_PROTOCOL_VERSION,
    requestId,
    ok: false,
    error: { code, message },
  };
}

/**
 * In-memory test adapter only. Replay tracking is local to this instance and
 * bounded: after the oldest ID is evicted, that ID can be accepted again.
 * This is not durable, distributed, or production authorization.
 */
export class MockModuleExecutionAdapter implements ModuleExecutionAdapter {
  private readonly seenRequestIds = new Set<string>();
  private readonly authorize: NonNullable<MockModuleExecutionAdapterOptions["authorize"]>;
  private readonly handlers: NonNullable<MockModuleExecutionAdapterOptions["handlers"]>;
  private readonly maxPayloadBytes: number;
  private readonly maxPayloadDepth: number;
  private readonly maxTrackedRequests: number;

  constructor(options: MockModuleExecutionAdapterOptions = {}) {
    this.authorize = options.authorize ?? (() => false);
    this.handlers = options.handlers ?? {};
    this.maxPayloadBytes = options.maxPayloadBytes ?? MOCK_RPC_LIMITS.maxPayloadBytes;
    this.maxPayloadDepth = options.maxPayloadDepth ?? MOCK_RPC_LIMITS.maxPayloadDepth;
    this.maxTrackedRequests = options.maxTrackedRequests ?? MOCK_RPC_LIMITS.maxTrackedRequests;
    if (!Number.isSafeInteger(this.maxPayloadBytes) || this.maxPayloadBytes < 1 ||
        !Number.isSafeInteger(this.maxPayloadDepth) || this.maxPayloadDepth < 0 ||
        !Number.isSafeInteger(this.maxTrackedRequests) || this.maxTrackedRequests < 1) {
      throw new Error("Mock RPC limits must be positive safe integers");
    }
  }

  async execute(identityInput: Readonly<ModuleExecutionIdentity>, requestInput: unknown): Promise<ModuleRpcResponse> {
    let requestId = "";
    try {
      validateIdentity(identityInput);
      requestId = readSafeRequestId(requestInput);
      const request = validateRequest(requestInput, this.maxPayloadBytes, this.maxPayloadDepth);
      requestId = request.requestId;

      const replayKey = JSON.stringify([identityInput.tenantId, identityInput.moduleId, request.requestId]);
      if (this.seenRequestIds.has(replayKey)) {
        return failure(requestId, "REPLAY_DETECTED", "RPC request ID has already been used");
      }
      this.seenRequestIds.add(replayKey);
      if (this.seenRequestIds.size > this.maxTrackedRequests) {
        const oldest = this.seenRequestIds.values().next().value;
        if (oldest !== undefined) this.seenRequestIds.delete(oldest);
      }

      const capability = METHOD_CAPABILITIES[request.method];
      if (!this.authorize(identityInput, capability)) {
        return failure(requestId, "CAPABILITY_DENIED", "Required module capability was not granted");
      }
      const handler = this.handlers[request.method];
      if (!handler) {
        return failure(requestId, "METHOD_NOT_ALLOWED", "RPC method has no registered handler");
      }
      const result = await handler(Object.freeze({ ...identityInput }), request.payload);
      validateJsonValue(result, 0, this.maxPayloadDepth);
      if (new TextEncoder().encode(JSON.stringify(result)).byteLength > this.maxPayloadBytes) {
        return failure(requestId, "PAYLOAD_TOO_LARGE", "RPC result exceeds the configured byte limit");
      }
      return { protocolVersion: MODULE_RPC_PROTOCOL_VERSION, requestId, ok: true, result };
    } catch (error) {
      if (error instanceof RpcValidationError) {
        return failure(requestId, error.code, error.message);
      }
      return failure(requestId, "INTERNAL_ERROR", "Module execution failed");
    }
  }
}
