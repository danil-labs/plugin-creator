import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO_ROOT } from "../src/validator.mjs";

const CLI = join(REPO_ROOT, "bin", "plugin-creator.mjs");

function runCli(args) {
  return spawnSync(process.execPath, [CLI, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
}

test("CLI validate templates --strict --json exits 0 with 5 passed manifests", () => {
  const res = runCli(["validate", "templates", "--strict", "--json"]);
  assert.equal(res.status, 0, res.stderr);
  const payload = JSON.parse(res.stdout);
  assert.equal(payload.ok, true);
  assert.equal(payload.mode, "strict");
  assert.equal(payload.checked, 5);
  assert.equal(payload.passed, 5);
  assert.equal(payload.failed, 0);
});

test("CLI conformance --json exits 0", () => {
  const res = runCli(["conformance", "--json"]);
  assert.equal(res.status, 0, res.stderr);
  const payload = JSON.parse(res.stdout);
  assert.equal(payload.ok, true);
  assert.equal(payload.failed, 0);
});

test("CLI templates --json lists all 5 templates", () => {
  const res = runCli(["templates", "--json"]);
  assert.equal(res.status, 0, res.stderr);
  const payload = JSON.parse(res.stdout);
  assert.equal(payload.templates.length, 5);
});

test("CLI validate rejects secret templates, undeclared hosts, and unknown strict fields", () => {
  const dir = mkdtempSync(join(tmpdir(), "plugin-creator-cli-"));
  try {
    const base = JSON.parse(
      readFileSync(join(REPO_ROOT, "templates", "http-template", "extension.json"), "utf8"),
    );

    // 1. Secret template rejected
    const withSecret = {
      ...base,
      display: {
        name: { es: "ERP {{API_SECRET}}", en: "ERP" },
        summary: { es: "Resumen", en: "Summary" },
      },
    };
    const secretFile = join(dir, "secret.json");
    writeFileSync(secretFile, JSON.stringify(withSecret, null, 2));
    const secretRes = runCli(["validate", secretFile, "--strict", "--json"]);
    assert.equal(secretRes.status, 1);
    const secretPayload = JSON.parse(secretRes.stdout);
    assert.equal(secretPayload.ok, false);
    assert.ok(
      secretPayload.results[0].errors.some((e) => e.code === "secret_template_forbidden"),
      JSON.stringify(secretPayload),
    );

    // 2. Undeclared host rejected
    const undeclaredHost = {
      ...base,
      permissions: {
        ...base.permissions,
        hosts: ["other.orders-erp.example"],
      },
    };
    const hostFile = join(dir, "undeclared-host.json");
    writeFileSync(hostFile, JSON.stringify(undeclaredHost, null, 2));
    const hostRes = runCli(["validate", hostFile, "--strict", "--json"]);
    assert.equal(hostRes.status, 1);
    const hostPayload = JSON.parse(hostRes.stdout);
    assert.ok(
      hostPayload.results[0].errors.some((e) => e.code === "host_not_in_permissions"),
      JSON.stringify(hostPayload),
    );

    // 3. Malformed collection/root types return structured schema errors without crashing
    const badTypes = { ...base, auth: 123, tools: [null] };
    const badTypesFile = join(dir, "bad-types.json");
    writeFileSync(badTypesFile, JSON.stringify(badTypes, null, 2));
    const badTypesRes = runCli(["validate", badTypesFile, "--strict", "--json"]);
    assert.equal(badTypesRes.status, 1);
    const badTypesPayload = JSON.parse(badTypesRes.stdout);
    assert.equal(badTypesPayload.ok, false);
    assert.ok(badTypesPayload.results[0].schema_errors.length >= 2);

    // 4. Future additive field rejected in --strict, accepted in --lenient
    const futureMinor = {
      ...base,
      manifest_version: "1.2",
      future_additive_field: true,
    };
    const futureFile = join(dir, "future.json");
    writeFileSync(futureFile, JSON.stringify(futureMinor, null, 2));
    assert.equal(runCli(["validate", futureFile, "--strict"]).status, 1);
    assert.equal(runCli(["validate", futureFile, "--lenient"]).status, 0);

    // 5. Invalid JSON syntax exits 1 with parse error code
    const brokenFile = join(dir, "broken.json");
    writeFileSync(brokenFile, "{ not valid json");
    const brokenRes = runCli(["validate", brokenFile, "--json"]);
    assert.equal(brokenRes.status, 1);
    const brokenPayload = JSON.parse(brokenRes.stdout);
    assert.equal(brokenPayload.results[0].errors[0].code, "manifest_json_parse_error");

    // 6. Missing path exits 2
    assert.equal(runCli(["validate", join(dir, "does-not-exist.json")]).status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
