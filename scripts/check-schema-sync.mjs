#!/usr/bin/env node
// Verifies alignment between this public mirror and the normative source in
// danil-labs/danil-contracts (platform/extension-manifest-v1, platform/base-danil-v1,
// and platform/connectors-v1/registry/context-paths.v1.json).
//
// Modes:
//   1. Default (no --contracts-dir): verifies every mirrored file's SHA-256 against
//      schema/mirror-sync.json so mirrored files cannot be edited out-of-band.
//   2. Upstream diff (--contracts-dir <path> or DANIL_CONTRACTS_DIR): compares every
//      mirrored file byte-for-byte against the canonical danil-contracts checkout and
//      fails on any misalignment.
//   3. Update (--update --contracts-dir <path>): copies canonical files from
//      danil-contracts and refreshes schema/mirror-sync.json.

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, "..");
const LOCKFILE_PATH = join(REPO_ROOT, "schema", "mirror-sync.json");

export const MIRRORED_FILES = [
  {
    local: "schema/base-danil-v1/schemas/base-danil.v1.schema.json",
    upstream: "platform/base-danil-v1/schemas/base-danil.v1.schema.json",
  },
  {
    local: "schema/extension-manifest-v1/schemas/extension-manifest.v1.schema.json",
    upstream: "platform/extension-manifest-v1/schemas/extension-manifest.v1.schema.json",
  },
  {
    local: "src/platform/base-danil-v1/contract.mjs",
    upstream: "platform/base-danil-v1/contract.mjs",
  },
  {
    local: "src/platform/extension-manifest-v1/contract.mjs",
    upstream: "platform/extension-manifest-v1/contract.mjs",
  },
  {
    local: "src/platform/extension-manifest-v1/lib/schema-subset.mjs",
    upstream: "platform/extension-manifest-v1/lib/schema-subset.mjs",
  },
  {
    local: "src/platform/connectors-v1/registry/context-paths.v1.json",
    upstream: "platform/connectors-v1/registry/context-paths.v1.json",
  },
  {
    local: "conformance/vectors/axes-v1.json",
    upstream: "platform/base-danil-v1/vectors/axes-v1.json",
  },
  {
    local: "conformance/vectors/manifests-v1.json",
    upstream: "platform/extension-manifest-v1/vectors/manifests-v1.json",
  },
  {
    local: "conformance/examples/ai.danil.atlassian.json",
    upstream: "platform/extension-manifest-v1/examples/ai.danil.atlassian.json",
  },
  {
    local: "conformance/examples/ai.danil.cloudflare.json",
    upstream: "platform/extension-manifest-v1/examples/ai.danil.cloudflare.json",
  },
  {
    local: "conformance/examples/ai.danil.github.json",
    upstream: "platform/extension-manifest-v1/examples/ai.danil.github.json",
  },
  {
    local: "conformance/examples/ai.danil.gmail.json",
    upstream: "platform/extension-manifest-v1/examples/ai.danil.gmail.json",
  },
  {
    local: "conformance/examples/ai.danil.google-calendar.json",
    upstream: "platform/extension-manifest-v1/examples/ai.danil.google-calendar.json",
  },
  {
    local: "conformance/examples/ai.danil.google-drive.json",
    upstream: "platform/extension-manifest-v1/examples/ai.danil.google-drive.json",
  },
  {
    local: "conformance/examples/ai.danil.inventory.json",
    upstream: "platform/extension-manifest-v1/examples/ai.danil.inventory.json",
  },
  {
    local: "conformance/examples/ai.danil.messaging.json",
    upstream: "platform/extension-manifest-v1/examples/ai.danil.messaging.json",
  },
  {
    local: "conformance/examples/ai.danil.notion.json",
    upstream: "platform/extension-manifest-v1/examples/ai.danil.notion.json",
  },
  {
    local: "conformance/examples/ai.danil.stripe.json",
    upstream: "platform/extension-manifest-v1/examples/ai.danil.stripe.json",
  },
  {
    local: "conformance/examples/com.google.calendar.json",
    upstream: "platform/extension-manifest-v1/examples/com.google.calendar.json",
  },
  {
    local: "conformance/examples/mx.cliente.erp.json",
    upstream: "platform/extension-manifest-v1/examples/mx.cliente.erp.json",
  },
];

function sha256File(filePath) {
  const bytes = readFileSync(filePath);
  return createHash("sha256").update(bytes).digest("hex");
}

function gitHeadSha(dir) {
  try {
    return execFileSync("git", ["-C", dir, "rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

function parseCliArgs(argv) {
  let contractsDir = process.env.DANIL_CONTRACTS_DIR || null;
  let update = false;
  let sourceRef = "dev";
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--contracts-dir" && argv[i + 1]) {
      contractsDir = argv[i + 1];
      i += 1;
    } else if (arg === "--source-ref" && argv[i + 1]) {
      sourceRef = argv[i + 1];
      i += 1;
    } else if (arg === "--update") {
      update = true;
    } else if (arg === "-h" || arg === "--help") {
      console.log(
        "Usage: node scripts/check-schema-sync.mjs [--contracts-dir <path>] [--update] [--source-ref <ref>]",
      );
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(2);
    }
  }
  return { contractsDir, update, sourceRef };
}

function runUpdate(contractsDir, sourceRef) {
  if (!contractsDir) {
    console.error("Error: --update requires --contracts-dir <path> or DANIL_CONTRACTS_DIR.");
    process.exit(2);
  }
  const absContracts = resolve(contractsDir);
  const files = {};

  for (const entry of MIRRORED_FILES) {
    const src = join(absContracts, entry.upstream);
    const dst = join(REPO_ROOT, entry.local);
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(src, dst);
    files[entry.local] = {
      upstream: entry.upstream,
      sha256: sha256File(dst),
    };
  }

  const lock = {
    source_repo: "danil-labs/danil-contracts",
    source_ref: sourceRef,
    source_commit: gitHeadSha(absContracts),
    files,
  };
  writeFileSync(LOCKFILE_PATH, `${JSON.stringify(lock, null, 2)}\n`, "utf8");
  console.log(
    `Updated ${MIRRORED_FILES.length} mirrored file(s) from ${lock.source_repo}@${lock.source_commit ?? sourceRef}.`,
  );
}

export function verifyMirrorSync({ repoRoot = REPO_ROOT, contractsDir = null } = {}) {
  const lockPath = join(repoRoot, "schema", "mirror-sync.json");
  const lock = JSON.parse(readFileSync(lockPath, "utf8"));
  const failures = [];

  for (const entry of MIRRORED_FILES) {
    const lockEntry = lock.files?.[entry.local];
    if (!lockEntry) {
      failures.push(`Missing lockfile entry for ${entry.local}`);
      continue;
    }
    if (lockEntry.upstream !== entry.upstream) {
      failures.push(
        `Upstream path mismatch for ${entry.local}: lock=${lockEntry.upstream} expected=${entry.upstream}`,
      );
    }
    const localAbs = join(repoRoot, entry.local);
    let actualSha;
    try {
      actualSha = sha256File(localAbs);
    } catch (err) {
      failures.push(`Missing mirrored file ${entry.local}: ${err.message}`);
      continue;
    }
    if (actualSha !== lockEntry.sha256) {
      failures.push(
        `Local drift detected in ${entry.local}: actual=${actualSha} lock=${lockEntry.sha256}`,
      );
    }

    if (contractsDir) {
      const upstreamAbs = join(resolve(contractsDir), entry.upstream);
      let upstreamSha;
      try {
        upstreamSha = sha256File(upstreamAbs);
      } catch (err) {
        failures.push(`Missing upstream file ${entry.upstream}: ${err.message}`);
        continue;
      }
      if (actualSha !== upstreamSha) {
        failures.push(
          `Upstream misalignment for ${entry.local} vs danil-contracts/${entry.upstream}: mirror=${actualSha} upstream=${upstreamSha}`,
        );
      }
    }
  }

  const extraLockKeys = Object.keys(lock.files ?? {}).filter(
    (k) => !MIRRORED_FILES.some((e) => e.local === k),
  );
  for (const extra of extraLockKeys) {
    failures.push(`Unexpected extra entry in mirror-sync.json: ${extra}`);
  }

  return {
    ok: failures.length === 0,
    checked: MIRRORED_FILES.length,
    upstream_checked: Boolean(contractsDir),
    source_commit: lock.source_commit ?? null,
    failures,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { contractsDir, update, sourceRef } = parseCliArgs(process.argv.slice(2));
  if (update) {
    runUpdate(contractsDir, sourceRef);
    process.exit(0);
  }
  const result = verifyMirrorSync({ contractsDir });
  if (!result.ok) {
    console.error("Schema mirror alignment check FAILED:");
    for (const f of result.failures) {
      console.error(`  - ${f}`);
    }
    console.error(
      "\nRe-sync from danil-labs/danil-contracts using:\n  node scripts/check-schema-sync.mjs --update --contracts-dir <path-to-danil-contracts>",
    );
    process.exit(1);
  }
  const scope = result.upstream_checked
    ? "local lockfile + live danil-contracts checkout"
    : `local lockfile (${result.source_commit ?? "unpinned"})`;
  console.log(`PASS  Schema mirror aligned (${result.checked} files verified against ${scope}).`);
}
