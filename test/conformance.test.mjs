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
  deriveGenericApiCallClass,
  classifyRemoteMcpTool,
} from "../src/validator.mjs";

test("mirrored danil-contracts conformance corpus passes completely", () => {
  const report = runConformanceSuite();
  assert.equal(report.ok, true, JSON.stringify(report.checks.filter((c) => !c.ok), null, 2));
  assert.equal(report.failed, 0);
  assert.ok(report.total >= 151, `expected at least 151 conformance checks, got ${report.total}`);
});

test("ai.danil.stripe.json v2 validates platform_account, base_url_flag, remote_mcp payment_tools, and generic http_template payment_routes", () => {
  const stripePath = join(REPO_ROOT, "conformance", "examples", "ai.danil.stripe.json");
  const stripe = JSON.parse(readFileSync(stripePath, "utf8"));
  const okRes = validateManifestObject(stripe, { strict: true });
  assert.equal(okRes.ok, true, JSON.stringify(okRes.errors, null, 2));
  assert.equal(stripe.version, "2.0.0");
  assert.deepEqual(stripe.servers[0].auth, ["stripe_app", "stripe_connect", "link"]);
  assert.deepEqual(stripe.tools[0].context_bindings, ["contact.id", "conversation.id"]);
  assert.equal(stripe.cli[0].broker.base_url_flag, "--api-base");
  assert.equal(stripe.auth[1].kind, "platform_account");
  assert.equal(stripe.auth[1].account_header, "Stripe-Account");
  assert.equal(stripe.servers[1].runtime, "remote_mcp");
  assert.ok(Array.isArray(stripe.servers[1].payment_tools) && stripe.servers[1].payment_tools.length > 0);
  assert.equal(stripe.tools[2].http_template.derive_class_from_method, true);
  assert.ok(
    Array.isArray(stripe.tools[2].http_template.payment_routes) &&
      stripe.tools[2].http_template.payment_routes.length > 0,
  );

  // Runtime helpers mirrored from contract.mjs
  const mcpServer = stripe.servers[1];
  assert.deepEqual(classifyRemoteMcpTool(mcpServer, "send_money"), {
    ok: true,
    class: "payment",
    governance: "approval",
    action: "send_money",
  });
  assert.deepEqual(classifyRemoteMcpTool(mcpServer, "list_customers"), {
    ok: true,
    class: "write",
    governance: "free",
    action: null,
  });

  const genericTpl = stripe.tools[2].http_template;
  assert.equal(
    deriveGenericApiCallClass(genericTpl, { method: "GET", path: "/v1/customers" }).class,
    "read",
  );
  assert.equal(
    deriveGenericApiCallClass(genericTpl, { method: "POST", path: "/v1/customers" }).class,
    "write",
  );
  const chargeClass = deriveGenericApiCallClass(genericTpl, { method: "POST", path: "/v1/charges" });
  assert.equal(chargeClass.ok, true);
  assert.equal(chargeClass.class, "payment");
  assert.equal(chargeClass.matched_payment_route?.action, "charge");
  assert.equal(
    deriveGenericApiCallClass(genericTpl, { method: "POST", path: "/v1/oauth/token" }).code,
    "path_denied",
  );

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

  const conflictBaseUrl = structuredClone(stripe);
  conflictBaseUrl.cli[0].broker.base_url_env = "STRIPE_API_BASE";
  const conflictBaseUrlRes = validateManifestObject(conflictBaseUrl, { strict: true });
  assert.equal(conflictBaseUrlRes.ok, false);
  assert.ok(conflictBaseUrlRes.errors.some((e) => e.code === "cli_base_url_conflict"));

  const cliPlatformAuth = structuredClone(stripe);
  cliPlatformAuth.cli[0].auth = "stripe_connect";
  const cliPlatformAuthRes = validateManifestObject(cliPlatformAuth, { strict: true });
  assert.equal(cliPlatformAuthRes.ok, false);
  assert.ok(cliPlatformAuthRes.errors.some((e) => e.code === "cli_auth_kind_unsupported"));

  const nonRemotePaymentTools = structuredClone(stripe);
  nonRemotePaymentTools.servers[0].payment_tools = [{ name: "send_money", action: "send_money" }];
  const nonRemotePaymentToolsRes = validateManifestObject(nonRemotePaymentTools, { strict: true });
  assert.equal(nonRemotePaymentToolsRes.ok, false);
  assert.ok(
    nonRemotePaymentToolsRes.errors.some((e) => e.code === "remote_mcp_payment_tools_only_remote_mcp"),
  );

  const missingDeriveClass = structuredClone(stripe);
  delete missingDeriveClass.tools[2].http_template.derive_class_from_method;
  const missingDeriveClassRes = validateManifestObject(missingDeriveClass, { strict: true });
  assert.equal(missingDeriveClassRes.ok, false);
  assert.ok(
    missingDeriveClassRes.errors.some(
      (e) => e.code === "http_template_payment_routes_requires_derive_class",
    ),
  );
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
