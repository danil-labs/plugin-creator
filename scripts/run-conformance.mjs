#!/usr/bin/env node
// Runs the mirrored danil-contracts conformance corpus and validates every starter template
// in strict mode.

import { join } from "node:path";
import {
  REPO_ROOT,
  discoverManifestFiles,
  validateManifestFile,
  runConformanceSuite,
} from "../src/validator.mjs";

const conformance = runConformanceSuite();
let failed = conformance.failed;

for (const check of conformance.checks) {
  if (check.ok) {
    console.log(`PASS  [${check.group}] ${check.name}`);
  } else {
    console.error(`FAIL  [${check.group}] ${check.name}: ${check.detail}`);
  }
}

const { files: templateFiles } = discoverManifestFiles([join(REPO_ROOT, "templates")]);
for (const file of templateFiles) {
  const res = validateManifestFile(file, { strict: true });
  const label = file.slice(REPO_ROOT.length + 1);
  if (res.ok) {
    console.log(`PASS  [template] ${label} (${res.manifest_id})`);
  } else {
    failed += 1;
    console.error(`FAIL  [template] ${label}`);
    for (const err of res.errors) {
      console.error(`        [${err.code}] ${err.path}: ${err.detail}`);
    }
  }
}

const total = conformance.total + templateFiles.length;
console.log(`\nSummary: ${total - failed}/${total} checks passed, ${failed} failed.`);
process.exit(failed === 0 ? 0 : 1);
