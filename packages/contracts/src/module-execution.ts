/**
 * Provider-neutral module RPC contract.
 *
 * This describes a message boundary; it does not create an execution sandbox.
 */
export const MODULE_RPC_PROTOCOL_VERSION = "1" as const;

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface ModuleExecutionIdentity {
  /** Supplied by the trusted host, never copied from the module RPC payload. */
  moduleId: string;
  moduleVersion: string;
  /** Tenant scope established by the host's authenticated request context. */
  tenantId: string;
}

export interface ModuleCapability {
  resource: string;
  action: string;
}

export type ModuleRpcMethod = "profile.read" | "profile.update" | "audit.append";

export interface ModuleRpcRequest {
  protocolVersion: typeof MODULE_RPC_PROTOCOL_VERSION;
  requestId: string;
  method: ModuleRpcMethod;
  payload: JsonValue;
}

export type ModuleRpcErrorCode =
  | "INVALID_REQUEST"
  | "UNSUPPORTED_PROTOCOL"
  | "PAYLOAD_TOO_LARGE"
  | "PAYLOAD_TOO_DEEP"
  | "METHOD_NOT_ALLOWED"
  | "CAPABILITY_DENIED"
  | "REPLAY_DETECTED"
  | "INTERNAL_ERROR";

export type ModuleRpcResponse =
  | {
      protocolVersion: typeof MODULE_RPC_PROTOCOL_VERSION;
      requestId: string;
      ok: true;
      result: JsonValue;
    }
  | {
      protocolVersion: typeof MODULE_RPC_PROTOCOL_VERSION;
      requestId: string;
      ok: false;
      error: { code: ModuleRpcErrorCode; message: string };
    };

/**
 * The host supplies identity separately from the untrusted RPC envelope.
 * Implementations must authenticate/authorize every call at the service boundary.
 */
export interface ModuleExecutionAdapter {
  execute(identity: Readonly<ModuleExecutionIdentity>, request: unknown): Promise<ModuleRpcResponse>;
}
