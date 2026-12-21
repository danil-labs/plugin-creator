// Public validation wrapper over the mirrored extension-manifest-v1 and base-danil-v1 contracts.
// Uses Node.js standard library only (zero external dependencies).

import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { validate, validateRef } from "./platform/extension-manifest-v1/lib/schema-subset.mjs";
import {
  validateExtensionManifest,
  isSupportedManifestVersion,
  deriveGenericApiCallClass,
  classifyRemoteMcpTool,
} from "./platform/extension-manifest-v1/contract.mjs";
import { validateToolAxes, deriveRunsIn } from "./platform/base-danil-v1/contract.mjs";

const SRC_DIR = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(SRC_DIR, "..");

export const EXTENSION_SCHEMA_PATH = join(
  REPO_ROOT,
  "schema",
  "extension-manifest-v1",
  "schemas",
  "extension-manifest.v1.schema.json",
);
export const BASE_AXES_SCHEMA_PATH = join(
  REPO_ROOT,
  "schema",
  "base-danil-v1",
  "schemas",
  "base-danil.v1.schema.json",
);

const extensionSchemaUrl = pathToFileURL(EXTENSION_SCHEMA_PATH);
const baseAxesSchemaUrl = pathToFileURL(BASE_AXES_SCHEMA_PATH);
const extensionSchema = JSON.parse(readFileSync(EXTENSION_SCHEMA_PATH, "utf8"));

export {
  validate,
  validateRef,
  validateExtensionManifest,
  isSupportedManifestVersion,
  deriveGenericApiCallClass,
  classifyRemoteMcpTool,
  validateToolAxes,
  deriveRunsIn,
  extensionSchemaUrl,
  baseAxesSchemaUrl,
  extensionSchema,
};

/**
 * Validate a parsed manifest object against both the mirrored JSON Schema
 * and the normative cross-field rules of extension-manifest-v1.
 *
 * @param {unknown} manifest
 * @param {{ strict?: boolean }} [options]
 */
export function validateManifestObject(manifest, { strict = true } = {}) {
  const schemaErrors = validate(extensionSchemaUrl, extensionSchema, manifest, { strict }).map(
    (err) => ({
      source: "schema",
      code: "schema_validation_failed",
      path: err.path,
      detail: err.msg,
    }),
  );

  // Guard against malformed structural types (e.g. tools: [null] or auth: 123) that would
  // throw inside contract.mjs; schemaErrors already reports every type violation precisely.
  const hasStructuralTypeError = schemaErrors.some((e) => e.detail.startsWith("type "));
  let ruleErrors = [];
  if (!hasStructuralTypeError) {
    const ruleResult = validateExtensionManifest(manifest);
    ruleErrors = ruleResult.errors.map((err) => ({
      source: "contract",
      code: err.code,
      path: "$",
      detail: err.detail,
    }));
  }

  const errors = [...schemaErrors, ...ruleErrors];
  return {
    ok: errors.length === 0,
    manifest_id: typeof manifest?.id === "string" ? manifest.id : null,
    manifest_version: manifest?.manifest_version ?? null,
    strict,
    schema_errors: schemaErrors,
    rule_errors: ruleErrors,
    errors,
  };
}

/**
 * Read and validate a single JSON manifest file from disk.
 *
 * @param {string} filePath
 * @param {{ strict?: boolean }} [options]
 */
export function validateManifestFile(filePath, { strict = true } = {}) {
  const absPath = resolve(filePath);
  let raw;
  try {
    raw = readFileSync(absPath, "utf8");
  } catch (err) {
    return {
      ok: false,
      file: absPath,
      manifest_id: null,
      manifest_version: null,
      strict,
      schema_errors: [],
      rule_errors: [],
      errors: [
        {
          source: "io",
          code: "file_read_error",
          path: "$",
          detail: err instanceof Error ? err.message : String(err),
        },
      ],
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      file: absPath,
      manifest_id: null,
      manifest_version: null,
      strict,
      schema_errors: [],
      rule_errors: [],
      errors: [
        {
          source: "parse",
          code: "manifest_json_parse_error",
          path: "$",
          detail: err instanceof Error ? err.message : String(err),
        },
      ],
    };
  }

  const res = validateManifestObject(parsed, { strict });
  return {
    file: absPath,
    ...res,
  };
}

/**
 * Resolve one or more CLI paths into concrete manifest file paths.
 * - A file path is included directly.
 * - A directory containing `extension.json` includes that file.
 * - Otherwise, a directory is walked recursively for `extension.json` files
 *   (or top-level `*.json` files if no `extension.json` files exist underneath).
 *
 * @param {string[]} inputPaths
 * @returns {{ files: string[], missing: string[] }}
 */
export function discoverManifestFiles(inputPaths) {
  const files = [];
  const missing = [];

  function findExtensionJsonRecursive(dir) {
    const found = [];
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        found.push(...findExtensionJsonRecursive(full));
      } else if (entry.isFile() && entry.name === "extension.json") {
        found.push(full);
      }
    }
    return found;
  }

  for (const target of inputPaths) {
    const abs = resolve(target);
    let st;
    try {
      st = statSync(abs);
    } catch {
      missing.push(target);
      continue;
    }

    if (st.isFile()) {
      files.push(abs);
    } else if (st.isDirectory()) {
      const direct = join(abs, "extension.json");
      let hasDirect = false;
      try {
        hasDirect = statSync(direct).isFile();
      } catch {
        hasDirect = false;
      }

      if (hasDirect) {
        files.push(direct);
      } else {
        const nested = findExtensionJsonRecursive(abs);
        if (nested.length > 0) {
          files.push(...nested);
        } else {
          const directJson = readdirSync(abs, { withFileTypes: true })
            .filter((e) => e.isFile() && e.name.endsWith(".json"))
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((e) => join(abs, e.name));
          files.push(...directJson);
        }
      }
    } else {
      missing.push(target);
    }
  }

  return { files, missing };
}

/**
 * Run the complete mirrored conformance suite (reference examples, negative manifest vectors,
 * version compatibility, and Base Danil axes vectors).
 */
export function runConformanceSuite() {
  const examplesDir = join(REPO_ROOT, "conformance", "examples");
  const vectorsDir = join(REPO_ROOT, "conformance", "vectors");
  const manifestVectors = JSON.parse(readFileSync(join(vectorsDir, "manifests-v1.json"), "utf8"));
  const axesVectors = JSON.parse(readFileSync(join(vectorsDir, "axes-v1.json"), "utf8"));

  const checks = [];
  let passed = 0;
  let failed = 0;

  const record = (group, name, ok, detail = "") => {
    if (ok) passed += 1;
    else failed += 1;
    checks.push({ group, name, ok, ...(detail ? { detail } : {}) });
  };

  // 1. Reference examples
  const exampleFiles = readdirSync(examplesDir)
    .filter((f) => f.endsWith(".json"))
    .sort();
  for (const file of exampleFiles) {
    const res = validateManifestFile(join(examplesDir, file), { strict: true });
    record(
      "examples",
      file,
      res.ok,
      res.ok ? "" : res.errors.map((e) => `${e.code}@${e.path}: ${e.detail}`).join("; "),
    );
  }

  // 2. Manifest positive vectors (exact mirror of danil-contracts CI)
  for (const vec of manifestVectors.valid ?? []) {
    const base = JSON.parse(readFileSync(join(examplesDir, vec.base_example), "utf8"));
    const candidate = { ...base, ...vec.patch };
    const res = validateManifestObject(candidate, { strict: true });
    record(
      "manifest_valid",
      vec.name,
      res.ok,
      res.ok ? "" : res.errors.map((e) => `${e.code}@${e.path}: ${e.detail}`).join("; "),
    );
  }

  // 3. Manifest negative vectors (exact mirror of danil-contracts CI)
  for (const vec of manifestVectors.invalid) {
    const base = JSON.parse(readFileSync(join(examplesDir, vec.base_example), "utf8"));
    const candidate = { ...base, ...vec.patch };
    const res = validateExtensionManifest(candidate);
    const codes = res.errors.map((e) => e.code);
    let ok = !res.ok && codes.includes(vec.expected_code);
    let detail = "";
    if (!ok) {
      detail = `expected failure code '${vec.expected_code}', got ok=${res.ok} codes=${JSON.stringify(codes)}`;
    } else if (vec.name === "unsupported_major_version") {
      const schemaErrs = validate(extensionSchemaUrl, extensionSchema, candidate, { strict: true });
      if (schemaErrs.length === 0) {
        ok = false;
        detail = "manifest_version=2 must also fail JSON Schema";
      }
    }
    record("manifest_invalid", vec.name, ok, detail);
  }

  // 3. Version 1 / 1.x forward-evolution behavior
  {
    const inv = JSON.parse(readFileSync(join(examplesDir, "ai.danil.inventory.json"), "utf8"));
    const futureMinor = { ...inv, manifest_version: "1.2", future_additive_field: true };
    const lenientErrs = validate(extensionSchemaUrl, extensionSchema, futureMinor, {
      strict: false,
    });
    const strictErrs = validate(extensionSchemaUrl, extensionSchema, futureMinor, {
      strict: true,
    });
    const versionOk =
      isSupportedManifestVersion(1) &&
      isSupportedManifestVersion("1.0") &&
      isSupportedManifestVersion("1.4") &&
      !isSupportedManifestVersion(2) &&
      !isSupportedManifestVersion("2.0") &&
      lenientErrs.length === 0 &&
      strictErrs.length > 0;
    record(
      "versioning",
      "minor_1x_additive_evolution",
      versionOk,
      versionOk ? "" : "1.x additive strict/lenient behavior failed",
    );
  }

  // 4. Base Danil axes valid vectors
  for (const vec of axesVectors.valid) {
    const schemaErrs = validateRef(baseAxesSchemaUrl, "#/$defs/declaredToolAxes", vec.axes, {
      strict: true,
    });
    const res = validateToolAxes(vec.axes, vec.context);
    const evalErrs = validateRef(
      baseAxesSchemaUrl,
      "#/$defs/evaluatedToolAxes",
      { ...vec.axes, ...res.derived },
      { strict: true },
    );
    const ok =
      schemaErrs.length === 0 &&
      res.ok &&
      res.derived.runs_in === vec.expected_runs_in &&
      evalErrs.length === 0;
    record(
      "axes_valid",
      vec.name,
      ok,
      ok
        ? ""
        : `schema=${JSON.stringify(schemaErrs)} rules=${JSON.stringify(res.errors)} runs_in=${res.derived.runs_in} eval=${JSON.stringify(evalErrs)}`,
    );
  }

  // 5. Base Danil axes invalid vectors
  const schemaRejectedAxes = new Set(["missing_purpose", "declared_runs_in_rejected"]);
  for (const vec of axesVectors.invalid) {
    const res = validateToolAxes(vec.axes, vec.context);
    const codes = res.errors.map((e) => e.code);
    let ok = !res.ok && codes.includes(vec.expected_code);
    let detail = "";
    if (!ok) {
      detail = `expected '${vec.expected_code}', got ok=${res.ok} codes=${JSON.stringify(codes)}`;
    } else if (schemaRejectedAxes.has(vec.name)) {
      const schemaErrs = validateRef(baseAxesSchemaUrl, "#/$defs/declaredToolAxes", vec.axes, {
        strict: true,
      });
      if (schemaErrs.length === 0) {
        ok = false;
        detail = "must also fail JSON Schema declaredToolAxes";
      }
    }
    record("axes_invalid", vec.name, ok, detail);
  }

  return {
    ok: failed === 0,
    total: checks.length,
    passed,
    failed,
    checks,
  };
}
