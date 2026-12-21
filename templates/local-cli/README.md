# Template: Local CLI (`local_stdio` + `artifacts` + `clis`)

Use this template for tools that run on the user's machine or workspace VM (`runtime: "local_stdio"`), such as document converters, media processors, or developer CLIs.

## Security model

- **Content-addressed artifacts:** every binary archive in `artifacts[]` is pinned by target triple (`aarch64-apple-darwin`, `x86_64-unknown-linux-gnu`, etc.) with an HTTPS URL and an exact lowercase 64-hex `sha256`.
- **Local proxy + short-lived tokens:** CLIs never receive long-lived third-party secrets in environment variables or config files. Declare every outbound domain in `clis[].hosts` and `permissions.hosts`; Danil's local proxy enforces the declared host allowlist, exchanges credentials for short-lived tokens, and observes performed actions for audit.
- **Generic `cli[]` broker option (`first_party` / `verified`):** plugins declaring the generic `cli[]` face with `auth.kind: "oauth2"` or `"secret"` configure `cli[].broker` with exactly one mutually exclusive broker URL injector — `base_url_env` (environment variable) or `base_url_flag` (CLI flag such as `--api-base`) — and never `auth.kind: "platform_account"`.
- **No channel-agent execution:** `agent_connector.tools` is empty because local tools run on the user's machine (`runs_in: "local"`), not in unattended channel runs.

## Validate locally

```bash
node ../../bin/plugin-creator.mjs validate extension.json --strict
```
