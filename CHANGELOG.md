# Changelog

All notable changes to `danil-labs/plugin-creator` are documented in this file.

## [Unreleased]

### Added

- `notifications[]` in the mirrored `extension-manifest-v1` contract: notices a plugin can raise in the Danil notification center, with `notification_*` diagnostic codes. Additive: existing manifests stay valid.
- Guide section 2.6 and an example notice in the `full-ui` template, without `permission`: a plugin's own scopes are not granted to people today.
- `event_type_reserved` in the diagnostic codes of `SPEC.md`.
- `ai.danil.atlassian` and `ai.danil.notion` in the mirrored conformance examples.
- `limitations[]` (`limitation_*` diagnostic codes) and `http_template.body_encoding` (`json` | `form_urlencoded`, `http_template_body_encoding_*` diagnostic codes) in the mirrored `extension-manifest-v1` contract, `SPEC.md`, and `GUIDE.md`. Additive: existing manifests stay valid.
- `approval.kind: "change"` and optional declarative `cli[].broker.approval_policy` (with `detail_fields[]`, fail-closed `default_write: "require_approval"`, and `cli_approval_policy_*` diagnostic codes) in the mirrored `extension-manifest-v1` contract and `SPEC.md`. Additive: existing manifests stay valid.

## [1.0.0] — 2026-12-15

### Added

- Public byte-exact mirror of `extension-manifest-v1` and `base-danil-v1` JSON Schemas, contract validators, and conformance vectors from `danil-labs/danil-contracts`, pinned with SHA-256 digests in `schema/mirror-sync.json`.
- Zero-dependency `plugin-creator` CLI (`validate`, `conformance`, `templates`) with `--strict` (default), `--lenient`, and `--json` modes.
- Five validated starter templates under `templates/`: `http-template`, `remote-mcp`, `local-cli`, `service-with-db`, and `full-ui`.
- Normative specification mirror (`SPEC.md`), complete authoring guide (`GUIDE.md`), `create-plugin` Agent Skill (`skills/create-plugin/SKILL.md`), and `AGENTS.md`.
- Automated Node.js test suite (`test/*.test.mjs`) and GitHub Actions CI workflow (`.github/workflows/validate.yml`) including `schema-sync` drift detection.
- Apache-2.0 `LICENSE` and `NOTICE`.
