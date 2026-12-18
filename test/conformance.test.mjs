import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  REPO_ROOT,
  discoverManifestFiles,
  validateManifestFile,
  validateManifestObject,
  runConformanceSuite,
  deriveRunsIn,
} from "../src/validator.mjs";

test("mirrored danil-contracts conformance corpus passes completely", () => {
  const report = runConformanceSuite();
  assert.equal(report.ok, true, JSON.stringify(report.checks.filter((c) => !c.ok), null, 2));
  assert.equal(report.failed, 0);
  assert.ok(report.total >= 93, `expected at least 93 conformance checks, got ${report.total}`);
});

test("ai.danil.stripe.json validates alternative server auth array and context_bindings rules", () => {
  const stripePath = join(REPO_ROOT, "conformance", "examples", "ai.danil.stripe.json");
  const stripe = JSON.parse(readFileSync(stripePath, "utf8"));
  const okRes = validateManifestObject(stripe, { strict: true });
  assert.equal(okRes.ok, true, JSON.stringify(okRes.errors, null, 2));
  assert.deepEqual(stripe.servers[0].auth, ["stripe_app", "stripe_rak"]);
  assert.deepEqual(stripe.tools[0].context_bindings, ["contact.id", "conversation.id"]);

  const emptyAuth = structuredClone(stripe);
  emptyAuth.servers[0].auth = [];
  const emptyAuthRes = validateManifestObject(emptyAuth, { strict: true });
  assert.equal(emptyAuthRes.ok, false);
  assert.ok(emptyAuthRes.errors.some((e) => e.code === "server_auth_empty"));

  const dupAuth = structuredClone(stripe);
  dupAuth.servers[0].auth = ["stripe_app", "stripe_app"];
  const dupAuthRes = validateManifestObject(dupAuth, { strict: true });
  assert.equal(dupAuthRes.ok, false);
  assert.ok(dupAuthRes.errors.some((e) => e.code === "server_auth_duplicate"));

  const unknownBinding = structuredClone(stripe);
  unknownBinding.tools[0].context_bindings = ["contact.nonexistent"];
  const unknownBindingRes = validateManifestObject(unknownBinding, { strict: true });
  assert.equal(unknownBindingRes.ok, false);
  assert.ok(unknownBindingRes.errors.some((e) => e.code === "tool_context_binding_unknown"));

  const dupBindings = structuredClone(stripe);
  dupBindings.tools[0].context_bindings = ["contact.id", "contact.id"];
  const dupBindingsRes = validateManifestObject(dupBindings, { strict: true });
  assert.equal(dupBindingsRes.ok, false);
  assert.ok(dupBindingsRes.errors.some((e) => e.code === "tool_context_bindings_not_unique"));
});

test("all 5 starter templates exist, pass strict validation, and resolve local asset refs", () => {
  const { files, missing } = discoverManifestFiles([join(REPO_ROOT, "templates")]);
  assert.deepEqual(missing, []);
  const names = files.map((f) => f.replaceAll("\\", "/").split("/templates/")[1]);
  assert.deepEqual(names, [
    "full-ui/extension.json",
    "http-template/extension.json",
    "local-cli/extension.json",
    "remote-mcp/extension.json",
    "service-with-db/extension.json",
  ]);

  for (const file of files) {
    const res = validateManifestFile(file, { strict: true });
    assert.equal(res.ok, true, `${file}: ${JSON.stringify(res.errors, null, 2)}`);

    const manifest = JSON.parse(readFileSync(file, "utf8"));
    const dir = dirname(file);
    if (manifest.display?.icon) {
      assert.ok(existsSync(join(dir, manifest.display.icon)), `missing icon ${manifest.display.icon}`);
    }
    for (const srv of manifest.servers ?? []) {
      if (srv.openapi) {
        assert.ok(existsSync(join(dir, srv.openapi)), `missing openapi ${srv.openapi}`);
      }
    }
    for (const skill of manifest.skills ?? []) {
      assert.ok(existsSync(join(dir, skill.path)), `missing skill ${skill.path}`);
    }
  }
});

test("deriveRunsIn covers all six runtimes", () => {
  assert.equal(deriveRunsIn("http_template", "organization"), "third_party");
  assert.equal(deriveRunsIn("remote_mcp", "verified"), "third_party");
  assert.equal(deriveRunsIn("service", "first_party"), "danil_cloud");
  assert.equal(deriveRunsIn("service", "verified"), "third_party");
  assert.equal(deriveRunsIn("worker", "first_party"), "danil_cloud");
  assert.equal(deriveRunsIn("danil_api", "first_party"), "danil_cloud");
  assert.equal(deriveRunsIn("local_stdio", "verified"), "local");
  assert.equal(deriveRunsIn("unknown"), null);
});
