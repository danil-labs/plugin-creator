#!/usr/bin/env node
// CLI for Danil Plugin Creator: validates extension-manifest-v1 files, runs conformance
// vectors, and lists starter templates. Zero external dependencies (Node.js >= 20).

import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import {
  REPO_ROOT,
  discoverManifestFiles,
  validateManifestFile,
  runConformanceSuite,
} from "../src/validator.mjs";

const pkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"));

const HELP_TEXT = `plugin-creator v${pkg.version} — Danil extension-manifest-v1 validator & toolkit

Usage:
  plugin-creator validate <path...> [--strict | --lenient] [--json]
  plugin-creator conformance [--json]
  plugin-creator templates [--json]
  plugin-creator --help | --version

Commands:
  validate      Validate one or more extension.json files or directories against
                the mirrored extension-manifest-v1 JSON Schema and contract rules.
                Default mode is --strict (rejects unknown fields, matching CI).
                Pass --lenient to validate in 1.x consumer mode.
  conformance   Run the mirrored danil-contracts conformance corpus (reference
                examples, manifest negative vectors, and Base Danil axes vectors).
  templates     List the built-in starter templates in this repository.

Exit codes:
  0  All manifests / vectors passed
  1  One or more validation or conformance failures
  2  CLI usage error or missing input path
`;

function parseArgs(argv) {
  const flags = {
    strict: true,
    json: false,
    help: false,
    version: false,
  };
  const positional = [];

  for (const arg of argv) {
    if (arg === "--strict") {
      flags.strict = true;
    } else if (arg === "--lenient") {
      flags.strict = false;
    } else if (arg === "--json") {
      flags.json = true;
    } else if (arg === "-h" || arg === "--help") {
      flags.help = true;
    } else if (arg === "-v" || arg === "--version") {
      flags.version = true;
    } else if (arg.startsWith("-")) {
      return { error: `Unknown option: ${arg}`, flags, positional };
    } else {
      positional.push(arg);
    }
  }

  return { error: null, flags, positional };
}

function displayPath(absPath) {
  const rel = relative(process.cwd(), absPath);
  return rel && !rel.startsWith("..") ? rel : absPath;
}

function cmdValidate(targets, flags) {
  if (targets.length === 0) {
    const msg = "validate requires at least one file or directory path.";
    if (flags.json) {
      console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
    } else {
      console.error(`Error: ${msg}\nRun 'plugin-creator --help' for usage.`);
    }
    return 2;
  }

  const { files, missing } = discoverManifestFiles(targets);
  if (missing.length > 0) {
    const msg = `Path not found: ${missing.join(", ")}`;
    if (flags.json) {
      console.log(JSON.stringify({ ok: false, error: msg, missing }, null, 2));
    } else {
      console.error(`Error: ${msg}`);
    }
    return 2;
  }

  if (files.length === 0) {
    const msg = `No manifest files found in: ${targets.join(", ")}`;
    if (flags.json) {
      console.log(JSON.stringify({ ok: false, error: msg }, null, 2));
    } else {
      console.error(`Error: ${msg}`);
    }
    return 2;
  }

  const results = files.map((file) => validateManifestFile(file, { strict: flags.strict }));
  const failed = results.filter((r) => !r.ok);
  const ok = failed.length === 0;

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ok,
          mode: flags.strict ? "strict" : "lenient",
          checked: results.length,
          passed: results.length - failed.length,
          failed: failed.length,
          results: results.map((r) => ({
            ...r,
            file: displayPath(r.file),
          })),
        },
        null,
        2,
      ),
    );
  } else {
    for (const r of results) {
      const shown = displayPath(r.file);
      if (r.ok) {
        console.log(`PASS  ${shown}  (${r.manifest_id ?? "unknown"})`);
      } else {
        console.error(`FAIL  ${shown}${r.manifest_id ? `  (${r.manifest_id})` : ""}`);
        for (const err of r.errors) {
          console.error(`  [${err.code}] ${err.path}: ${err.detail}`);
        }
      }
    }
    console.log(
      `\nChecked ${results.length} manifest(s) [${flags.strict ? "strict" : "lenient"}]: ${results.length - failed.length} passed, ${failed.length} failed.`,
    );
  }

  return ok ? 0 : 1;
}

function cmdConformance(flags) {
  const report = runConformanceSuite();
  if (flags.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    for (const check of report.checks) {
      if (check.ok) {
        console.log(`PASS  [${check.group}] ${check.name}`);
      } else {
        console.error(`FAIL  [${check.group}] ${check.name}: ${check.detail}`);
      }
    }
    console.log(
      `\nConformance: ${report.passed}/${report.total} passed, ${report.failed} failed.`,
    );
  }
  return report.ok ? 0 : 1;
}

function cmdTemplates(flags) {
  const templatesDir = join(REPO_ROOT, "templates");
  const entries = readdirSync(templatesDir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name));

  const list = entries.map((entry) => {
    const manifestPath = join(templatesDir, entry.name, "extension.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    return {
      name: entry.name,
      id: manifest.id,
      tier: manifest.publisher.tier,
      runtimes: manifest.servers.map((s) => s.runtime),
      auth_kinds: manifest.auth.map((a) => a.kind),
      summary: manifest.display.summary.en ?? manifest.display.summary.es,
      path: `templates/${entry.name}/extension.json`,
    };
  });

  if (flags.json) {
    console.log(JSON.stringify({ templates: list }, null, 2));
  } else {
    console.log("Available starter templates:\n");
    for (const t of list) {
      console.log(`  ${t.name.padEnd(18)} tier=${t.tier}  runtime=${t.runtimes.join(",")}  auth=${t.auth_kinds.join(",")}`);
      console.log(`  ${"".padEnd(18)} ${t.summary}`);
      console.log(`  ${"".padEnd(18)} -> ${t.path}\n`);
    }
  }
  return 0;
}

function main() {
  const { error, flags, positional } = parseArgs(process.argv.slice(2));
  if (error) {
    console.error(`Error: ${error}\nRun 'plugin-creator --help' for usage.`);
    process.exit(2);
  }
  if (flags.version) {
    console.log(pkg.version);
    process.exit(0);
  }
  if (flags.help || positional.length === 0) {
    console.log(HELP_TEXT);
    process.exit(0);
  }

  const [command, ...rest] = positional;
  if (command === "validate") {
    process.exit(cmdValidate(rest, flags));
  } else if (command === "conformance") {
    process.exit(cmdConformance(flags));
  } else if (command === "templates") {
    process.exit(cmdTemplates(flags));
  } else {
    console.error(`Unknown command: ${command}\nRun 'plugin-creator --help' for usage.`);
    process.exit(2);
  }
}

main();
