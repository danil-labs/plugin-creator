// Validador normativo de referencia para `platform/extension-manifest-v1`.
// Implementa todas las reglas cruzadas que JSON Schema no expresa.

import { validateToolAxes } from "../base-danil-v1/contract.mjs";

export const CORE_EXTENSION_ID = "ai.danil.core";
export const MESSAGING_EXTENSION_ID = "ai.danil.messaging";
export const INVENTORY_EXTENSION_ID = "ai.danil.inventory";

export const RUNTIMES = Object.freeze([
  "http_template",
  "remote_mcp",
  "service",
  "worker",
  "local_stdio",
  "danil_api",
]);

export const ORGANIZATION_ALLOWED_RUNTIMES = new Set(["http_template", "remote_mcp"]);

// Regla § 1.10 / ADR § 7: ningún plugin ejecuta IA por su cuenta.
export const FORBIDDEN_AI_HOSTS = Object.freeze([
  "api.openai.com",
  "api.anthropic.com",
  "generativelanguage.googleapis.com",
  "aiplatform.googleapis.com",
  "api.x.ai",
  "openrouter.ai",
  "api.groq.com",
  "api.together.xyz",
  "api.mistral.ai",
  "api.cohere.com",
  "api.deepseek.com",
  "ai-gateway.vercel.sh",
  "bedrock-runtime.us-east-1.amazonaws.com",
]);

const FORBIDDEN_AI_SCOPE_PATTERNS = [
  /^credits\.use$/,
  /^credits\.\*$/,
  /^ai-provider/,
  /^inference[.:]/,
];

const FORBIDDEN_INFERENCE_PATH_RE = /\/(?:v1\/)?credits\/inference(?:\/|$)/i;
const SECRET_TEMPLATE_RE = /(?:\{\{[^}]*\}\}|\$\{[^}]*\})/;
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const DANIL_INTERNAL_HOST_RE = /(?:^|\.)danil\.(?:ai|app)$/i;

function isForbiddenAiHost(host) {
  const lower = String(host).toLowerCase();
  if (FORBIDDEN_AI_HOSTS.includes(lower)) return true;
  if (/^bedrock-runtime\.[a-z0-9-]+\.amazonaws\.com$/.test(lower)) return true;
  if (lower.endsWith(".openai.azure.com")) return true;
  return false;
}

function extractHttpsHost(urlStr) {
  if (typeof urlStr !== "string") return null;
  let parsed;
  try {
    parsed = new URL(urlStr);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.port && parsed.port !== "443") return null;
  if (parsed.username || parsed.password) return null;
  return parsed.hostname.toLowerCase();
}

function targetsInferencePath(...parts) {
  const combined = parts
    .filter((p) => typeof p === "string" && p.length > 0)
    .map((p) => p.toLowerCase())
    .join("");
  return FORBIDDEN_INFERENCE_PATH_RE.test(combined);
}

function containsSecretTemplate(node) {
  if (typeof node === "string") return SECRET_TEMPLATE_RE.test(node);
  if (Array.isArray(node)) return node.some(containsSecretTemplate);
  if (node && typeof node === "object") {
    return Object.entries(node).some(
      ([k, v]) => SECRET_TEMPLATE_RE.test(k) || containsSecretTemplate(v),
    );
  }
  return false;
}

export function isSupportedManifestVersion(version) {
  if (version === 1) return true;
  if (typeof version === "string" && /^1\.[0-9]+$/.test(version)) return true;
  return false;
}

export function validateExtensionManifest(manifest) {
  const errors = [];
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return {
      ok: false,
      errors: [{ code: "manifest_invalid_object", detail: "manifiesto debe ser objeto" }],
    };
  }

  if (!isSupportedManifestVersion(manifest.manifest_version)) {
    errors.push({
      code: "manifest_version_unsupported",
      detail: `manifest_version no admitida: ${JSON.stringify(manifest.manifest_version)}`,
    });
  }

  if (containsSecretTemplate(manifest)) {
    errors.push({
      code: "secret_template_forbidden",
      detail:
        "prohibida la sintaxis {{...}} o ${...} en el manifiesto; los secretos viven solo en credentials",
    });
  }

  const id = typeof manifest.id === "string" ? manifest.id : "";
  const tier = manifest.publisher?.tier;
  const isCore = id === CORE_EXTENSION_ID;

  if (id.startsWith("ai.danil.") && tier !== "first_party") {
    errors.push({
      code: "reserved_danil_id",
      detail: "el prefijo ai.danil.* está reservado a publisher.tier=first_party",
    });
  }

  if (manifest.removable === false && !isCore) {
    errors.push({
      code: "non_removable_only_core",
      detail: "solo ai.danil.core puede declarar removable=false",
    });
  }

  if (tier === "first_party" && !isCore && manifest.plan_minimum === "free") {
    errors.push({
      code: "free_plan_first_party_forbidden",
      detail: "Free no instala plugins de Danil; plan_minimum debe ser pro, team o enterprise",
    });
  }

  // Billing: prohibida unidad conversación (decisión comercial firme)
  const meterIds = new Set();
  for (const m of manifest.billing?.meters ?? []) {
    if (m?.id) meterIds.add(m.id);
    if (typeof m?.unit === "string" && /^conversaci[oó]n|^conversation/i.test(m.unit.trim())) {
      errors.push({
        code: "conversation_billing_unit_forbidden",
        detail: "Danil nunca cobra por conversación",
      });
    }
  }

  const validateDeclaredHost = (hostRaw, sourceLabel) => {
    const host = String(hostRaw).toLowerCase();
    if (IPV4_RE.test(host) || host.includes(":")) {
      errors.push({ code: "ip_host_forbidden", detail: `host IP literal prohibido (${sourceLabel}): ${host}` });
    }
    if (isForbiddenAiHost(host)) {
      errors.push({
        code: "ai_execution_forbidden",
        detail: `host de proveedor de IA prohibido (${sourceLabel}): ${host}`,
      });
    }
    if (tier !== "first_party" && DANIL_INTERNAL_HOST_RE.test(host)) {
      errors.push({
        code: "danil_host_reserved",
        detail: `host *.danil.ai/*.danil.app reservado a first_party (${sourceLabel}): ${host}`,
      });
    }
    return host;
  };

  // Permisos: hosts, scopes, sin IA
  const permHosts = new Set();
  for (const rawHost of manifest.permissions?.hosts ?? []) {
    permHosts.add(validateDeclaredHost(rawHost, "permissions.hosts"));
  }

  const permScopes = manifest.permissions?.danil_scopes ?? [];
  for (const scope of permScopes) {
    if (FORBIDDEN_AI_SCOPE_PATTERNS.some((re) => re.test(scope))) {
      errors.push({
        code: "ai_execution_forbidden",
        detail: `scope de ejecución de IA prohibido en plugins: ${scope}`,
      });
    }
  }

  const permData = new Set(manifest.permissions?.data ?? []);

  // Auth face
  const authIds = new Set();
  for (const auth of manifest.auth ?? []) {
    if (authIds.has(auth.id)) {
      errors.push({ code: "auth_id_duplicate", detail: `auth.id duplicado: ${auth.id}` });
    }
    authIds.add(auth.id);
    if (auth.kind === "danil") {
      if (!isCore) {
        const expectedAud = `ext:${id}`;
        if (auth.audience !== expectedAud) {
          errors.push({
            code: "danil_auth_audience_mismatch",
            detail: `auth kind=danil exige audience='${expectedAud}'`,
          });
        }
      }
      for (const s of auth.scopes ?? []) {
        if (FORBIDDEN_AI_SCOPE_PATTERNS.some((re) => re.test(s))) {
          errors.push({
            code: "ai_execution_forbidden",
            detail: `scope de IA prohibido en auth: ${s}`,
          });
        }
        if (!permScopes.includes(s)) {
          errors.push({
            code: "auth_scope_not_in_permissions",
            detail: `scope '${s}' debe declararse también en permissions.danil_scopes`,
          });
        }
      }
    }
  }

  // Artifacts & CLIs
  const artifactIds = new Set();
  for (const art of manifest.artifacts ?? []) {
    artifactIds.add(art.id);
    for (const [targetName, target] of Object.entries(art.targets ?? {})) {
      const host = extractHttpsHost(target?.url);
      if (!host) {
        errors.push({
          code: "artifact_url_invalid",
          detail: `artifact '${art.id}' target '${targetName}' exige URL HTTPS estándar`,
        });
      } else {
        validateDeclaredHost(host, `artifact:${art.id}`);
        if (!permHosts.has(host)) {
          errors.push({
            code: "host_not_in_permissions",
            detail: `host '${host}' de artifact '${art.id}' debe estar en permissions.hosts`,
          });
        }
      }
    }
  }

  for (const cli of manifest.clis ?? []) {
    if (!artifactIds.has(cli.artifact)) {
      errors.push({
        code: "cli_artifact_unknown",
        detail: `cli '${cli.name}' referencia artifact inexistente '${cli.artifact}'`,
      });
    }
    for (const rawHost of cli.hosts ?? []) {
      const host = validateDeclaredHost(rawHost, `cli:${cli.name}`);
      if (!permHosts.has(host)) {
        errors.push({
          code: "host_not_in_permissions",
          detail: `host '${host}' de cli '${cli.name}' debe estar en permissions.hosts`,
        });
      }
    }
  }

  // Connections face
  for (const conn of manifest.connections ?? []) {
    if (conn.auth && !authIds.has(conn.auth)) {
      errors.push({
        code: "connection_auth_unknown",
        detail: `connection '${conn.id}' referencia auth inexistente '${conn.auth}'`,
      });
    }
  }

  // Servers
  const serverMap = new Map();
  for (const srv of manifest.servers ?? []) {
    if (serverMap.has(srv.id)) {
      errors.push({ code: "server_id_duplicate", detail: `server.id duplicado: ${srv.id}` });
    }
    serverMap.set(srv.id, srv);

    if (!authIds.has(srv.auth)) {
      errors.push({
        code: "server_auth_unknown",
        detail: `server '${srv.id}' referencia auth inexistente '${srv.auth}'`,
      });
    }

    if (srv.artifact && !artifactIds.has(srv.artifact)) {
      errors.push({
        code: "server_artifact_unknown",
        detail: `server '${srv.id}' referencia artifact inexistente '${srv.artifact}'`,
      });
    }

    if (tier === "organization" && !ORGANIZATION_ALLOWED_RUNTIMES.has(srv.runtime)) {
      errors.push({
        code: "organization_runtime_restricted",
        detail: `tier=organization solo admite http_template o remote_mcp (recibido: ${srv.runtime})`,
      });
    }

    if (srv.runtime === "remote_mcp" && !srv.remote_url) {
      errors.push({
        code: "remote_mcp_url_required",
        detail: `server '${srv.id}' con runtime=remote_mcp exige remote_url`,
      });
    }

    for (const urlField of ["base_url", "remote_url"]) {
      if (srv[urlField]) {
        if (targetsInferencePath(srv[urlField])) {
          errors.push({
            code: "ai_execution_forbidden",
            detail: "ningún plugin puede apuntar a /v1/credits/inference",
          });
        }
        const host = extractHttpsHost(srv[urlField]);
        if (!host) {
          errors.push({
            code: "server_url_invalid",
            detail: `${urlField} debe ser HTTPS estándar sin credenciales ni puerto no estándar`,
          });
        } else {
          validateDeclaredHost(host, `server:${srv.id}`);
          if (!permHosts.has(host)) {
            errors.push({
              code: "host_not_in_permissions",
              detail: `host '${host}' de server '${srv.id}' debe estar en permissions.hosts`,
            });
          }
        }
      }
    }
  }

  // Tools
  const toolMap = new Map();
  const permEffects = new Set(manifest.permissions?.effects ?? []);
  for (const tool of manifest.tools ?? []) {
    if (toolMap.has(tool.name)) {
      errors.push({ code: "tool_name_duplicate", detail: `tool duplicada: ${tool.name}` });
    }
    toolMap.set(tool.name, tool);

    const srv = serverMap.get(tool.server);
    if (!srv) {
      errors.push({
        code: "tool_server_unknown",
        detail: `tool '${tool.name}' referencia server inexistente '${tool.server}'`,
      });
    }

    if (tool.auth && !authIds.has(tool.auth)) {
      errors.push({
        code: "tool_auth_unknown",
        detail: `tool '${tool.name}' referencia auth inexistente '${tool.auth}'`,
      });
    }

    if (tool.meter && !meterIds.has(tool.meter)) {
      errors.push({
        code: "tool_meter_unknown",
        detail: `tool '${tool.name}' referencia meter inexistente '${tool.meter}'`,
      });
    }

    if (typeof tool.axes?.cost === "string" && tool.axes.cost.startsWith("meter:")) {
      const mId = tool.axes.cost.slice("meter:".length);
      if (!meterIds.has(mId)) {
        errors.push({
          code: "tool_meter_unknown",
          detail: `tool '${tool.name}' referencia cost meter inexistente '${mId}'`,
        });
      }
    }

    if (targetsInferencePath(srv?.base_url, tool.operation)) {
      errors.push({
        code: "ai_execution_forbidden",
        detail: `tool '${tool.name}' apunta a ruta de inferencia prohibida`,
      });
    }

    if (tool.http_template) {
      if (targetsInferencePath(tool.http_template.base_url, tool.http_template.path_template)) {
        errors.push({
          code: "ai_execution_forbidden",
          detail: `http_template de '${tool.name}' apunta a /v1/credits/inference`,
        });
      }
      if (tool.http_template.base_url) {
        const host = extractHttpsHost(tool.http_template.base_url);
        if (!host) {
          errors.push({
            code: "tool_url_invalid",
            detail: `http_template.base_url inválido en '${tool.name}'`,
          });
        } else {
          validateDeclaredHost(host, `tool:${tool.name}`);
          if (!permHosts.has(host)) {
            errors.push({
              code: "host_not_in_permissions",
              detail: `host '${host}' en tool '${tool.name}' debe estar en permissions.hosts`,
            });
          }
        }
      }
    }

    const axesRes = validateToolAxes(tool.axes, {
      pluginId: id,
      toolClass: tool.class,
      runtime: srv?.runtime,
      publisherTier: tier,
    });
    for (const err of axesRes.errors) {
      errors.push({ code: err.code, detail: `tool '${tool.name}': ${err.detail}` });
    }

    if (tool.axes?.effect && !permEffects.has(tool.axes.effect)) {
      errors.push({
        code: "tool_effect_not_in_permissions",
        detail: `effect '${tool.axes.effect}' de tool '${tool.name}' debe declararse en permissions.effects`,
      });
    }

    for (const d of tool.axes?.data ?? []) {
      if (d !== "none" && !permData.has(d)) {
        errors.push({
          code: "tool_data_not_in_permissions",
          detail: `data '${d}' de tool '${tool.name}' debe declararse en permissions.data`,
        });
      }
    }
  }

  // UI face (incluye referencias cruzadas a tools)
  const screens = manifest.ui?.screens ?? [];
  if (tier === "organization" && screens.length > 0) {
    errors.push({
      code: "organization_iframe_forbidden",
      detail:
        "tier=organization no puede declarar pantallas iframe de nivel 1 (solo componentes declarados)",
    });
  }
  for (const scr of screens) {
    const host = extractHttpsHost(scr.entry);
    if (!host) {
      errors.push({
        code: "ui_screen_url_invalid",
        detail: `screen '${scr.id}' exige entry HTTPS válido`,
      });
    } else {
      validateDeclaredHost(host, `ui.screen:${scr.id}`);
      if (!permHosts.has(host)) {
        errors.push({
          code: "host_not_in_permissions",
          detail: `host '${host}' de ui.screen '${scr.id}' debe estar en permissions.hosts`,
        });
      }
    }
    for (const toolName of scr.tools ?? []) {
      if (!toolMap.has(toolName)) {
        errors.push({
          code: "ui_tool_unknown",
          detail: `ui.screen '${scr.id}' referencia herramienta inexistente '${toolName}'`,
        });
      }
    }
  }
  for (const comp of manifest.ui?.chat ?? []) {
    for (const toolName of comp.for_tools ?? []) {
      if (!toolMap.has(toolName)) {
        errors.push({
          code: "ui_tool_unknown",
          detail: `ui.chat '${comp.id}' referencia herramienta inexistente '${toolName}'`,
        });
      }
    }
  }

  // Canal face (agent_connector)
  const reviewedDestructive = new Set(
    manifest.agent_connector?.constraints?.reviewed_destructive_tools ?? [],
  );
  for (const toolName of manifest.agent_connector?.tools ?? []) {
    const tool = toolMap.get(toolName);
    if (!tool) {
      errors.push({
        code: "agent_connector_unknown_tool",
        detail: `agent_connector referencia herramienta inexistente '${toolName}'`,
      });
      continue;
    }
    if (Array.isArray(tool.axes?.actor) && !tool.axes.actor.includes("channel_agent")) {
      errors.push({
        code: "agent_connector_actor_mismatch",
        detail: `tool '${toolName}' en agent_connector no incluye channel_agent en axes.actor`,
      });
    }
    if (tool.class === "destructive" && !reviewedDestructive.has(toolName)) {
      errors.push({
        code: "agent_connector_destructive_forbidden",
        detail: `tool destructiva '${toolName}' no entra en agent_connector sin reviewed_destructive_tools`,
      });
    }
  }

  return { ok: errors.length === 0, errors };
}
