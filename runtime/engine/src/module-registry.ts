import type { ModuleManifest, TLCEModule } from "../../../packages/contracts/src/module.js";

export interface RegisteredModule {
  manifest: ModuleManifest;
  implementation: TLCEModule;
}

const ID_PATTERN = /^[a-z][a-z0-9-]{2,63}$/;
const PRERELEASE_PATTERN = "[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*";
const VERSION_PATTERN = new RegExp(`^(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)(?:-(${PRERELEASE_PATTERN}))?$`);
const VERSION_RANGE_PATTERN = new RegExp(`^(?:\\*|[~^]?(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)(?:-(?:${PRERELEASE_PATTERN}))?)$`);
const NUMERIC_PRERELEASE_PATTERN = /^(0|[1-9][0-9]*)$/;

interface ParsedVersion {
  major: bigint;
  minor: bigint;
  patch: bigint;
  prerelease: string[];
}

function parseVersion(version: string): ParsedVersion | undefined {
  const match = VERSION_PATTERN.exec(version);
  if (!match) return undefined;
  const prerelease = match[4] ? match[4].split(".") : [];
  if (prerelease.some((identifier) =>
    !/^[0-9A-Za-z-]+$/.test(identifier) ||
    (/^[0-9]+$/.test(identifier) && !NUMERIC_PRERELEASE_PATTERN.test(identifier))
  )) return undefined;
  return {
    major: BigInt(match[1]),
    minor: BigInt(match[2]),
    patch: BigInt(match[3]),
    prerelease,
  };
}

function compareNumericIdentifiers(left: string, right: string): number {
  if (left.length !== right.length) return left.length < right.length ? -1 : 1;
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareVersions(left: ParsedVersion, right: ParsedVersion): number {
  for (const key of ["major", "minor", "patch"] as const) {
    if (left[key] !== right[key]) return left[key] < right[key] ? -1 : 1;
  }
  if (left.prerelease.length === 0 || right.prerelease.length === 0) {
    if (left.prerelease.length === right.prerelease.length) return 0;
    return left.prerelease.length === 0 ? 1 : -1;
  }
  const length = Math.max(left.prerelease.length, right.prerelease.length);
  for (let index = 0; index < length; index += 1) {
    const a = left.prerelease[index], b = right.prerelease[index];
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    if (a === b) continue;
    const aNumeric = /^[0-9]+$/.test(a), bNumeric = /^[0-9]+$/.test(b);
    if (aNumeric && bNumeric) return compareNumericIdentifiers(a, b);
    if (aNumeric !== bNumeric) return aNumeric ? -1 : 1;
    return a < b ? -1 : 1;
  }
  return 0;
}

function satisfiesVersionRange(version: string, range: string): boolean {
  if (range === "*") return true;
  if (!range.startsWith("^") && !range.startsWith("~")) return version === range;
  const requested = parseVersion(range.slice(1)), actual = parseVersion(version);
  if (!requested || !actual) return false;
  if (actual.prerelease.length > 0 &&
      (requested.prerelease.length === 0 || actual.major !== requested.major ||
       actual.minor !== requested.minor || actual.patch !== requested.patch)) return false;
  if (compareVersions(actual, requested) < 0) return false;
  const upper = range.startsWith("~")
    ? { major: requested.major, minor: requested.minor + 1n, patch: 0n, prerelease: [] }
    : requested.major > 0n
      ? { major: requested.major + 1n, minor: 0n, patch: 0n, prerelease: [] }
      : requested.minor > 0n
        ? { major: 0n, minor: requested.minor + 1n, patch: 0n, prerelease: [] }
        : { major: 0n, minor: 0n, patch: requested.patch + 1n, prerelease: [] };
  return compareVersions(actual, upper) < 0;
}

function cloneManifest(manifest: ModuleManifest): ModuleManifest {
  return {
    ...manifest,
    dependencies: manifest.dependencies.map((dependency) => ({ ...dependency })),
    requestedPermissions: manifest.requestedPermissions.map((permission) => ({
      resource: permission.resource,
      actions: [...permission.actions],
    })),
  };
}

export class ModuleRegistry {
  private readonly modules = new Map<string, RegisteredModule>();

  register(manifest: ModuleManifest, implementation: TLCEModule): void {
    this.validate(manifest);
    if (this.modules.has(manifest.id)) {
      throw new Error(`Module already registered: ${manifest.id}`);
    }
    this.modules.set(manifest.id, {
      manifest: cloneManifest(manifest),
      implementation,
    });
  }

  /** Return a defensive manifest snapshot; callers cannot mutate registry policy. */
  get(moduleId: string): RegisteredModule | undefined {
    const record = this.modules.get(moduleId);
    return record ? { manifest: cloneManifest(record.manifest), implementation: record.implementation } : undefined;
  }

  list(): ReadonlyArray<RegisteredModule> {
    return [...this.modules.values()].map((record) => ({
      manifest: cloneManifest(record.manifest),
      implementation: record.implementation,
    }));
  }

  /** Resolve dependencies before dependents; fail closed on missing, incompatible, or cyclic edges. */
  resolveStartOrder(moduleId: string): ReadonlyArray<RegisteredModule> {
    const ordered: RegisteredModule[] = [];
    const visiting = new Set<string>();
    const visited = new Set<string>();

    const visit = (id: string): void => {
      if (visited.has(id)) return;
      if (visiting.has(id)) throw new Error(`Module dependency cycle detected at: ${id}`);
      const record = this.modules.get(id);
      if (!record) throw new Error(`Missing module dependency: ${id}`);

      visiting.add(id);
      for (const dependency of record.manifest.dependencies) {
        const dependencyRecord = this.modules.get(dependency.moduleId);
        if (!dependencyRecord) {
          throw new Error(`Missing module dependency: ${dependency.moduleId}`);
        }
        if (!satisfiesVersionRange(dependencyRecord.manifest.version, dependency.versionRange)) {
          throw new Error(
            `Incompatible dependency ${dependency.moduleId}: required ${dependency.versionRange}, found ${dependencyRecord.manifest.version}`,
          );
        }
        visit(dependency.moduleId);
      }
      visiting.delete(id);
      visited.add(id);
      ordered.push({
        manifest: cloneManifest(record.manifest),
        implementation: record.implementation,
      });
    };

    visit(moduleId);
    return ordered;
  }

  private validate(manifest: ModuleManifest): void {
    if (!manifest || typeof manifest !== "object") throw new Error("Invalid module manifest");
    if (typeof manifest.id !== "string" || !ID_PATTERN.test(manifest.id)) throw new Error("Invalid module id");
    if (typeof manifest.version !== "string" || !VERSION_PATTERN.test(manifest.version) ||
        !parseVersion(manifest.version)) throw new Error("Invalid module version");
    if (typeof manifest.displayName !== "string" || !manifest.displayName.trim()) throw new Error("Module displayName is required");
    if (typeof manifest.apiVersion !== "string" || !manifest.apiVersion.trim()) throw new Error("Module apiVersion is required");
    if (typeof manifest.entrypoint !== "string" || !manifest.entrypoint.trim()) throw new Error("Module entrypoint is required");
    if (!Array.isArray(manifest.dependencies) || !Array.isArray(manifest.requestedPermissions)) {
      throw new Error("Module dependencies and requestedPermissions must be arrays");
    }

    const dependencyIds = new Set<string>();
    for (const dependency of manifest.dependencies) {
      const range = typeof dependency?.versionRange === "string" ? dependency.versionRange : "";
      const normalizedRange = range.startsWith("^") || range.startsWith("~") ? range.slice(1) : range;
      if (!dependency || typeof dependency.moduleId !== "string" ||
          !ID_PATTERN.test(dependency.moduleId) ||
          typeof dependency.versionRange !== "string" ||
          !VERSION_RANGE_PATTERN.test(dependency.versionRange) ||
          (range !== "*" && !parseVersion(normalizedRange))) {
        throw new Error("Invalid module dependency declaration");
      }
      if (dependency.moduleId === manifest.id || dependencyIds.has(dependency.moduleId)) {
        throw new Error("Self or duplicate module dependency is not allowed");
      }
      dependencyIds.add(dependency.moduleId);
    }

    const resources = new Set<string>();
    for (const permission of manifest.requestedPermissions) {
      if (!permission || typeof permission.resource !== "string" ||
          !permission.resource.trim() || !Array.isArray(permission.actions) ||
          permission.actions.length === 0 ||
          permission.actions.some((action) => typeof action !== "string" || !action.trim())) {
        throw new Error("Invalid requested permission");
      }
      if (resources.has(permission.resource)) throw new Error("Duplicate permission resource");
      resources.add(permission.resource);
      if (new Set(permission.actions).size !== permission.actions.length) {
        throw new Error("Duplicate permission action");
      }
    }
  }
}
