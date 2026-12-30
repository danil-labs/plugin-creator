# Conformance Corpus

This directory mirrors the normative conformance vectors and reference manifests from `danil-labs/danil-contracts` (`platform/extension-manifest-v1`, `platform/base-danil-v1`, and `platform/connectors-v1/registry/context-paths.v1.json`), tracked by SHA-256 in [`schema/mirror-sync.json`](../schema/mirror-sync.json).

## Contents

- `examples/` — valid reference manifests used as base fixtures for vector patching (`ai.danil.atlassian.json`, `ai.danil.cloudflare.json`, `ai.danil.github.json`, `ai.danil.gmail.json`, `ai.danil.google-calendar.json`, `ai.danil.google-drive.json`, `ai.danil.inventory.json`, `ai.danil.messaging.json`, `ai.danil.notion.json`, `ai.danil.stripe.json`, `com.google.calendar.json`, `mx.cliente.erp.json`).
- `vectors/manifests-v1.json` — valid, negative, and edge-case manifest vectors asserting strict acceptance and exact failure codes.
- `vectors/axes-v1.json` — valid and invalid Base Danil tool-axes vectors asserting derived `runs_in` and exact error codes.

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
