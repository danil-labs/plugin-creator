# Plugin Templates

Five starter templates covering every supported plugin shape in `extension-manifest-v1`. Every template passes `plugin-creator validate --strict` out of the box.

| Template | Publisher tier | Runtime | Auth | Faces populated | When to use |
|---|---|---|---|---|---|
| [`http-template/`](http-template/) | `organization` | `http_template` | `secret` | Work, Channel, Auth | Private org integration against an existing REST API without hosting new infrastructure |
| [`remote-mcp/`](remote-mcp/) | `verified` | `remote_mcp` | `oauth2` | Work, Channel, Auth, Connections | Third-party or internal service that already exposes an MCP endpoint over HTTPS |
| [`local-cli/`](local-cli/) | `verified` | `local_stdio` | `oauth2`, `none` | Work (`clis` + `artifacts`), Auth | Local binary or CLI running on the user's machine/VM through Danil's local proxy with declared hosts |
| [`service-with-db/`](service-with-db/) | `verified` | `service` | `danil` | Work, Channel, Auth (+ `events`) | Stateful plugin with its own HTTPS backend and its own tenant-isolated database |
| [`full-ui/`](full-ui/) | `verified` | `service` | `danil`, `oauth2` | Work, Channel, UI (Level 1 + Level 2), Auth, Connections | Complete application plugin with iframe screens, chat components, skills, and connections |

## Quick start

1. Copy the template closest to your plugin into your repository.
2. Replace the `id`, `slug`, `publisher`, `display`, hosts, and tools.
3. Validate before publishing:

```bash
node bin/plugin-creator.mjs validate path/to/your-plugin/extension.json --strict
```
