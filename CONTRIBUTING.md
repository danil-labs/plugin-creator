# Contributing

Thank you for contributing to `plugin-creator`.

## Normative source rule

`danil-labs/danil-contracts` (`platform/extension-manifest-v1` and `platform/base-danil-v1`) is the normative source of truth for the JSON Schema, cross-field validation rules, and conformance vectors.

- **Mirrored files** (listed in [`schema/mirror-sync.json`](schema/mirror-sync.json)) are never edited directly in this repository. Changes to the manifest schema or contract rules land in `danil-contracts` first and are synced here via `scripts/check-schema-sync.mjs --update`.
- **Public proposals** for new manifest fields, runtimes, or diagnostic clarifications can be opened here using the [manifest proposal issue form](.github/ISSUE_TEMPLATE/manifest-proposal.yml).
- **Templates, CLI ergonomics, docs, and skills** can be proposed directly via pull request targeting `dev`.

## Before opening a pull request

Run all checks locally (requires Node.js 20+, zero dependencies):

```bash
npm test
node bin/plugin-creator.mjs validate templates --strict
node bin/plugin-creator.mjs conformance
node scripts/check-schema-sync.mjs
```

All checks must pass on both Linux and Windows in CI.

## Guidelines

- Keep `plugin-creator` zero-dependency (Node.js standard library only).
- Write documentation and code comments in clear, concise English.
- Never include real customer data, secrets, internal domains, or host paths; use RFC 2606 `.example` / `.example.com` domains in all templates and tests.

## License

By contributing, you agree that your contributions will be licensed under the [Apache License, Version 2.0](LICENSE).
