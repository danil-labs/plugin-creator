# Conformance Corpus

This directory mirrors the normative conformance vectors and reference manifests from `danil-labs/danil-contracts` (`platform/extension-manifest-v1` and `platform/base-danil-v1`), tracked by SHA-256 in [`schema/mirror-sync.json`](../schema/mirror-sync.json).

## Contents

- `examples/` — valid reference manifests used as base fixtures for negative vector patching (`ai.danil.inventory.json`, `com.google.calendar.json`, `mx.cliente.erp.json`).
- `vectors/manifests-v1.json` — negative and edge-case manifest vectors asserting exact failure codes (19 cases).
- `vectors/axes-v1.json` — valid (5 cases) and invalid (8 cases) Base Danil tool-axes vectors asserting derived `runs_in` and exact error codes.

## Running the corpus

```bash
node bin/plugin-creator.mjs conformance
node bin/plugin-creator.mjs conformance --json
```

Or via npm:

```bash
npm run conformance
```

## Updating

Never edit files in `conformance/examples/` or `conformance/vectors/` directly. Update the normative contract in `danil-labs/danil-contracts` first, then run:

```bash
node scripts/check-schema-sync.mjs --update --contracts-dir <path-to-danil-contracts>
```
