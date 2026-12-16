# plugin-creator

This repository publishes the public toolkit for declaring and validating Danil plugins (`extension-manifest-v1`): a byte-exact mirror of the normative JSON Schemas and contract validators from `danil-labs/danil-contracts`, the `plugin-creator` CLI, the conformance corpus, five starter templates, an authoring guide, and the `create-plugin` skill.

## Commands

All checks must pass before merging. They require **Node.js 20 or later** and zero external dependencies. CI runs them on Linux and Windows (`.github/workflows/validate.yml`).

```bash
npm test                                                 # full test suite (conformance, CLI, mirror sync)
node bin/plugin-creator.mjs validate templates --strict  # validate all 5 starter templates
node bin/plugin-creator.mjs conformance                  # run all mirrored danil-contracts vectors
node scripts/check-schema-sync.mjs                       # verify mirror lockfile integrity
```

When syncing against a local `danil-contracts` checkout:

```bash
node scripts/check-schema-sync.mjs --contracts-dir <path-to-danil-contracts>
node scripts/check-schema-sync.mjs --update --contracts-dir <path-to-danil-contracts>
```

## Rules

- **`danil-contracts` is the normative source.** Never edit mirrored files under `schema/`, `src/platform/`, or `conformance/{examples,vectors}/` by hand. Change `danil-contracts/platform/extension-manifest-v1` (or `base-danil-v1`) first, then sync with `scripts/check-schema-sync.mjs --update`.
- **Zero external dependencies.** The CLI, validator wrapper, sync script, and tests use the Node.js standard library only so anyone can run them with a plain Node 20+ install.
- **Everything in this repository is in English** (except required Spanish `es` fields inside valid `extension.json` manifests as mandated by `extension-manifest-v1`).
- **No internal or client data — ever.** This repository is **public**. Never include internal domains, internal routes (such as `/internal/*`), real organization/task/workspace IDs, secrets, credentials, or host filesystem paths. Use RFC 2606 `.example` / `.example.com` domains in all templates and tests.
- **License is Apache-2.0.** Keep `LICENSE` and `NOTICE` intact at the repository root.
- **Every template must pass `--strict`.** Any change to a template under `templates/` must pass `plugin-creator validate templates --strict` and `npm test`.
- **Branches:** `main` is the default branch; work lands in `dev` via pull request with green CI and review, and `main` is promoted from `dev`.

## Where each thing is documented

| File | What it answers |
|---|---|
| `README.md` | What `plugin-creator` is, quick start, CLI commands, and repository layout |
| `SPEC.md` | Normative specification mirror: fields, runtimes, axes, rules, and error codes |
| `GUIDE.md` | How to design plugins: 4 faces + Connections, axes, auth & proxy, hosts, publishing, local dev |
| `conformance/README.md` | How the mirrored conformance corpus works and how to verify readers against it |
| `templates/README.md` | Side-by-side guide to all 5 starter templates |
| `CONTRIBUTING.md` | How to contribute and where normative contract proposals go |
| `CHANGELOG.md` | Release history |

## Reference to `danil-workspace`

This repository is part of the Danil ecosystem. Universal engineering rules and cross-repo architecture live in [`danil-labs/danil-workspace`](https://github.com/danil-labs/danil-workspace):

- **Universal rules (`AGENTS.md` only, zero `CLAUDE.md`):** `danil-workspace/AGENTS.md` (`../AGENTS.md` in a local workspace).
- **Ecosystem map and architecture:** `danil-workspace/docs/architecture/SYSTEM.md` and `danil-workspace/docs/ARCHITECTURE.md`.
- **Reference codemap:** `danil-workspace/docs/codemap/plugin-creator.md` (indexed in `danil-workspace/docs/codemap/README.md`).

> Mandatory policy: keep `AGENTS.md` at the repository root as the sole agent guide across all models and tools. Do not create or maintain `CLAUDE.md` files.

- **Datos de clientes prohibidos:** Nunca uses nombres, dominios, correos, teléfonos ni `org_id` de clientes reales en código, ejemplos, placeholders, tests ni docs (validado en CI por `scripts/check-no-client-data.mjs`).
