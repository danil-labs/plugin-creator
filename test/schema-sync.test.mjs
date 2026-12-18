import test from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO_ROOT } from "../src/validator.mjs";
import { verifyMirrorSync, MIRRORED_FILES } from "../scripts/check-schema-sync.mjs";

test("local mirror lockfile matches every mirrored file byte-for-byte", () => {
  const result = verifyMirrorSync({ repoRoot: REPO_ROOT });
  assert.equal(result.ok, true, JSON.stringify(result.failures, null, 2));
  assert.equal(result.checked, MIRRORED_FILES.length);
  assert.ok(
    MIRRORED_FILES.some(
      (entry) =>
        entry.local === "src/platform/connectors-v1/registry/context-paths.v1.json" &&
        entry.upstream === "platform/connectors-v1/registry/context-paths.v1.json",
    ),
    "context-paths.v1.json must be tracked as a byte-exact mirror",
  );
});

test("verifyMirrorSync detects local drift and upstream misalignment", () => {
  const dir = mkdtempSync(join(tmpdir(), "plugin-creator-sync-"));
  const fakeMirror = join(dir, "mirror");
  const fakeUpstream = join(dir, "contracts");
  try {
    // Copy mirror files into fakeMirror and fakeUpstream
    cpSync(join(REPO_ROOT, "schema"), join(fakeMirror, "schema"), { recursive: true });
    cpSync(join(REPO_ROOT, "src"), join(fakeMirror, "src"), { recursive: true });
    cpSync(join(REPO_ROOT, "conformance"), join(fakeMirror, "conformance"), { recursive: true });

    for (const entry of MIRRORED_FILES) {
      cpSync(join(REPO_ROOT, entry.local), join(fakeUpstream, entry.upstream), { recursive: true });
    }

    // Aligned against fake upstream passes
    const aligned = verifyMirrorSync({ repoRoot: fakeMirror, contractsDir: fakeUpstream });
    assert.equal(aligned.ok, true, JSON.stringify(aligned.failures));
    assert.equal(aligned.upstream_checked, true);

    // Mutate upstream schema to simulate danil-contracts advancing ahead of mirror
    const upstreamSchema = join(
      fakeUpstream,
      "platform/extension-manifest-v1/schemas/extension-manifest.v1.schema.json",
    );
    writeFileSync(upstreamSchema, `${readFileSync(upstreamSchema, "utf8")}\n`);
    const upstreamDrift = verifyMirrorSync({ repoRoot: fakeMirror, contractsDir: fakeUpstream });
    assert.equal(upstreamDrift.ok, false);
    assert.ok(
      upstreamDrift.failures.some((f) => f.includes("Upstream misalignment")),
      JSON.stringify(upstreamDrift.failures),
    );

    // Mutate local mirror file to simulate un-synced local edit
    const localSchema = join(
      fakeMirror,
      "schema/extension-manifest-v1/schemas/extension-manifest.v1.schema.json",
    );
    writeFileSync(localSchema, `${readFileSync(localSchema, "utf8")}\n`);
    const localDrift = verifyMirrorSync({ repoRoot: fakeMirror });
    assert.equal(localDrift.ok, false);
    assert.ok(
      localDrift.failures.some((f) => f.includes("Local drift detected")),
      JSON.stringify(localDrift.failures),
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
