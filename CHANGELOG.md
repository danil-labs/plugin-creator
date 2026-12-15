# Changelog

All notable changes to `danil-labs/plugin-creator` are documented in this file.

## [1.0.0] — 2026-12-15

### Added

- Public byte-exact mirror of `extension-manifest-v1` and `base-danil-v1` JSON Schemas, contract validators, and conformance vectors from `danil-labs/danil-contracts`, pinned with SHA-256 digests in `schema/mirror-sync.json`.
- Zero-dependency `plugin-creator` CLI (`validate`, `conformance`, `templates`) with `--strict` (default), `--lenient`, and `--json` modes.
- Five validated starter templates under `templates/`: `http-template`, `remote-mcp`, `local-cli`, `service-with-db`, and `full-ui`.
- Normative specification mirror (`SPEC.md`), complete authoring guide (`GUIDE.md`), `create-plugin` Agent Skill (`skills/create-plugin/SKILL.md`), and `AGENTS.md`.
- Automated Node.js test suite (`test/*.test.mjs`) and GitHub Actions CI workflow (`.github/workflows/validate.yml`) including `schema-sync` drift detection.
- Apache-2.0 `LICENSE` and `NOTICE`.
