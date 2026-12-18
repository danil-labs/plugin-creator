// Validador normativo de referencia para `platform/extension-manifest-v1`.
// Implementa todas las reglas cruzadas que JSON Schema no expresa.

import { readFileSync } from "node:fs";
import { validateToolAxes } from "../base-danil-v1/contract.mjs";

const CONTEXT_PATHS_REGISTRY = JSON.parse(
  readFileSync(new URL("../connectors-v1/registry/context-paths.v1.json", import.meta.url), "utf8"),
);

export const CONTEXT_PATH_MAP = new Map(
  CONTEXT_PATHS_REGISTRY.paths.map((entry) => [entry.path, entry]),
);
export const CONTEXT_BINDINGS_ALLOWED_RUNTIMES = new Set(["worker", "service"]);

export const CORE_EXTENSION_ID = "ai.danil.core";
export const MESSAGING_EXTENSION_ID = "ai.danil.messaging";
export const INVENTORY_EXTENSION_ID = "ai.danil.inventory";
export const CLOUDFLARE_EXTENSION_ID = "ai.danil.cloudflare";
export const LIBREOFFICE_EXTENSION_ID = "ai.danil.libreoffice";

export const RUNTIMES = Object.freeze([
  "http_template",
  "remote_mcp",
  "service",
  "worker",
  "local_stdio",
  "danil_api",
]);

export const ORGANIZATION_ALLOWED_RUNTIMES = new Set(["http_template", "remote_mcp"]);

export const FORBIDDEN_CLI_ENV_VARS = Object.freeze([
  "PATH",
  "LD_PRELOAD",
  "LD_LIBRARY_PATH",
  "DYLD_INSERT_LIBRARIES",
  "DYLD_LIBRARY_PATH",
  "NODE_OPTIONS",
  "HOME",
  "SHELL",
  "USER",
  "DANIL_MCP_KEY",
  "DANIL_AUTH_SOCKET",
]);

const FORBIDDEN_CLI_ENV_SET = new Set(FORBIDDEN_CLI_ENV_VARS);
const CLI_NPM_PACKAGE_RE = /^(?:@[a-z0-9][a-z0-9._-]{0,63}\/)?[a-z0-9][a-z0-9._-]{0,127}$/;
const CLI_NPM_EXACT_VERSION_RE = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const CLI_NPM_INTEGRITY_RE = /^sha512-[A-Za-z0-9+/=]{86,90}$/;
const CLI_AUTH_PREFIX_RE = /^[\x20-\x7E]{0,32}$/;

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

function extractHttpsBaseUrlHost(urlStr) {
  if (typeof urlStr !== "string") return null;
  if (urlStr.includes("?") || urlStr.includes("#")) return null;
  let parsed;
  try {
    parsed = new URL(urlStr);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.port && parsed.port !== "443") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.search || parsed.hash) return null;
  return parsed.hostname.toLowerCase();
}

function parseRepeatingQuantifier(pattern, idx) {
  const ch = pattern[idx];
  if (ch === "+" || ch === "*") return idx + 1;
  if (ch === "{") {
    const m = /^\{(\d+)(?:,(\d*))?\}/.exec(pattern.slice(idx));
    if (m) {
      const min = Number(m[1]);
      const hasComma = m[0].includes(",");
      const max = m[2] === undefined ? min : m[2] === "" ? Infinity : Number(m[2]);
      if (max > 1 || (hasComma && m[2] === "")) {
        return idx + m[0].length;
      }
    }
  }
  return -1;
}

function hasUnsupportedRegexConstruct(pattern) {
  let inClass = false;
  const groupHasQuantifier = [];
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === "\\") {
      const next = pattern[i + 1];
      if (!inClass && next !== undefined && ((next >= "1" && next <= "9") || next === "k")) {
        return true;
      }
      i += 1;
      continue;
    }
    if (ch === "[") {
      inClass = true;
      continue;
    }
    if (ch === "]") {
      inClass = false;
      continue;
    }
    if (inClass) continue;

    if (ch === "(") {
      if (pattern[i + 1] === "?") {
        const third = pattern[i + 2];
        if (third === "=" || third === "!") return true;
        if (third === "<" && (pattern[i + 3] === "=" || pattern[i + 3] === "!")) return true;
      }
      groupHasQuantifier.push(false);
      continue;
    }
    if (ch === ")") {
      const innerHadQuantifier = groupHasQuantifier.length > 0 ? groupHasQuantifier.pop() : false;
      const quantEnd = parseRepeatingQuantifier(pattern, i + 1);
      if (quantEnd !== -1) {
        if (innerHadQuantifier) return true;
        if (groupHasQuantifier.length > 0) {
          groupHasQuantifier[groupHasQuantifier.length - 1] = true;
        }
        i = quantEnd - 1;
      } else if (innerHadQuantifier && groupHasQuantifier.length > 0) {
        groupHasQuantifier[groupHasQuantifier.length - 1] = true;
      }
      continue;
    }

    const quantEnd = parseRepeatingQuantifier(pattern, i);
    if (quantEnd !== -1) {
      if (groupHasQuantifier.length > 0) {
        groupHasQuantifier[groupHasQuantifier.length - 1] = true;
      }
      i = quantEnd - 1;
    }
  }
  return false;
}

function validateBrokerRegex(pattern, label, errors) {
  if (typeof pattern !== "string" || pattern.length === 0 || pattern.length > 256) {
    errors.push({
      code: "cli_regex_invalid",
      detail: `${label} debe ser una expresión regular no vacía de hasta 256 caracteres`,
    });
    return;
  }
  if (hasUnsupportedRegexConstruct(pattern)) {
    errors.push({
      code: "cli_regex_unsafe",
      detail: `${label} no admite lookarounds, backreferences ni cuantificadores anidados: '${pattern}'`,
    });
    return;
  }
  try {
    new RegExp(pattern);
  } catch {
    errors.push({
      code: "cli_regex_invalid",
      detail: `${label} no compila como RegExp válida: '${pattern}'`,
    });
  }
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

function collectInputSchemaKeys(node, out = new Set()) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) collectInputSchemaKeys(item, out);
    return out;
  }
  if (node.properties && typeof node.properties === "object" && !Array.isArray(node.properties)) {
    for (const [key, child] of Object.entries(node.properties)) {
      out.add(key);
      collectInputSchemaKeys(child, out);
    }
  }
  if (Array.isArray(node.required)) {
    for (const req of node.required) {
      if (typeof req === "string") out.add(req);
    }
  }
  for (const sub of ["items", "additionalProperties", "oneOf", "anyOf", "allOf", "$defs", "definitions"]) {
    if (node[sub] && typeof node[sub] === "object") {
      if (sub === "$defs" || sub === "definitions") {
        for (const def of Object.values(node[sub])) collectInputSchemaKeys(def, out);
      } else {
        collectInputSchemaKeys(node[sub], out);
      }
    }
  }
  return out;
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

  if (isCore && manifest.install_scope === "personal") {
    errors.push({
      code: "core_personal_scope_forbidden",
      detail: "ai.danil.core no puede declarar install_scope=personal",
    });
  }

  if (tier === "first_party" && !isCore && manifest.plan_minimum === "free") {
    errors.push({
      code: "free_plan_first_party_forbidden",
      detail: "Free no instala plugins de Danil; plan_minimum debe ser pro, team o enterprise",
    });
  }

  if (
    Array.isArray(manifest.default_installed_editions) &&
    manifest.default_installed_editions.length > 0 &&
    tier !== "first_party"
  ) {
    errors.push({
      code: "default_installed_editions_only_first_party",
      detail: "default_installed_editions está reservado a publisher.tier=first_party",
    });
  }

  if (
    Array.isArray(manifest.recommended_editions) &&
    manifest.recommended_editions.length > 0 &&
    tier !== "first_party"
  ) {
    errors.push({
      code: "recommended_editions_only_first_party",
      detail: "recommended_editions está reservado a publisher.tier=first_party",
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
  const authMap = new Map();
  for (const auth of manifest.auth ?? []) {
    if (authIds.has(auth.id)) {
      errors.push({ code: "auth_id_duplicate", detail: `auth.id duplicado: ${auth.id}` });
    }
    authIds.add(auth.id);
    if (!authMap.has(auth.id)) authMap.set(auth.id, auth);
    if (tier === "organization" && auth.kind === "oauth2") {
      errors.push({
        code: "organization_oauth2_forbidden",
        detail: `auth '${auth.id}': publisher.tier=organization no puede declarar auth kind=oauth2 (proveedores OAuth reservados a first_party y verified)`,
      });
    }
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

  // CLI face (genérica: binarios npm fijo o artefacto + broker HTTP local)
  if (Array.isArray(manifest.cli) && manifest.cli.length > 0) {
    if (tier !== "first_party" && tier !== "verified") {
      errors.push({
        code: "organization_cli_forbidden",
        detail: "la cara cli[] solo está permitida en publisher.tier=first_party o verified",
      });
    }

    const cliIds = new Set();
    const cliBinaryNames = new Set();

    for (const cliFace of manifest.cli) {
      if (!cliFace || typeof cliFace !== "object" || Array.isArray(cliFace)) {
        errors.push({
          code: "cli_invalid_entry",
          detail: "cada entrada de cli[] debe ser un objeto",
        });
        continue;
      }

      if (cliFace.id) {
        if (cliIds.has(cliFace.id)) {
          errors.push({
            code: "cli_id_duplicate",
            detail: `cli.id duplicado: '${cliFace.id}'`,
          });
        }
        cliIds.add(cliFace.id);
      }

      const cliAuth = cliFace.auth ? authMap.get(cliFace.auth) : undefined;
      if (!cliAuth) {
        errors.push({
          code: "cli_auth_unknown",
          detail: `cli '${cliFace.id}' referencia auth inexistente '${cliFace.auth}'`,
        });
      } else if (cliAuth.kind !== "oauth2" && cliAuth.kind !== "secret") {
        errors.push({
          code: "cli_auth_kind_unsupported",
          detail: `cli '${cliFace.id}' exige auth kind=oauth2 o secret (recibido: '${cliAuth.kind}')`,
        });
      } else if (
        cliAuth.kind === "oauth2" &&
        (typeof cliAuth.provider !== "string" || cliAuth.provider.trim().length === 0)
      ) {
        errors.push({
          code: "cli_auth_provider_required",
          detail: `cli '${cliFace.id}' con auth kind=oauth2 exige auth.provider no vacío`,
        });
      }

      const bins = Array.isArray(cliFace.binaries) ? cliFace.binaries : [];
      if (bins.length === 0) {
        errors.push({
          code: "cli_binaries_required",
          detail: `cli '${cliFace.id}' exige al menos un binario en binaries[]`,
        });
      }

      for (const bin of bins) {
        if (!bin || typeof bin !== "object" || Array.isArray(bin)) continue;
        if (bin.name) {
          if (cliBinaryNames.has(bin.name)) {
            errors.push({
              code: "cli_binary_name_duplicate",
              detail: `cli binary.name duplicado en la extensión: '${bin.name}'`,
            });
          }
          cliBinaryNames.add(bin.name);
        }

        if (bin.npm && bin.artifact) {
          errors.push({
            code: "cli_binary_source_ambiguous",
            detail: `cli '${cliFace.id}' binary '${bin.name}' no puede declarar npm y artifact a la vez`,
          });
        }

        if (bin.npm) {
          if (typeof bin.npm.package !== "string" || !CLI_NPM_PACKAGE_RE.test(bin.npm.package)) {
            errors.push({
              code: "cli_npm_package_invalid",
              detail: `cli '${cliFace.id}' binary '${bin.name}' tiene npm.package inválido`,
            });
          }
          if (typeof bin.npm.version !== "string" || !CLI_NPM_EXACT_VERSION_RE.test(bin.npm.version)) {
            errors.push({
              code: "cli_npm_version_invalid",
              detail: `cli '${cliFace.id}' binary '${bin.name}' exige npm.version exacta fija (sin rangos ni dist-tags): '${bin.npm.version}'`,
            });
          }
          if (
            bin.npm.integrity !== undefined &&
            (typeof bin.npm.integrity !== "string" || !CLI_NPM_INTEGRITY_RE.test(bin.npm.integrity))
          ) {
            errors.push({
              code: "cli_npm_integrity_invalid",
              detail: `cli '${cliFace.id}' binary '${bin.name}' exige npm.integrity SRI sha512 válido`,
            });
          }
        }

        if (bin.artifact && !artifactIds.has(bin.artifact)) {
          errors.push({
            code: "cli_artifact_unknown",
            detail: `cli '${cliFace.id}' binary '${bin.name}' referencia artifact inexistente '${bin.artifact}'`,
          });
        }

        if (bin.artifact_bin !== undefined) {
          const invalidArtifactBin =
            typeof bin.artifact_bin !== "string" ||
            bin.artifact_bin.length === 0 ||
            bin.artifact_bin.startsWith("/") ||
            bin.artifact_bin.includes("\\") ||
            bin.artifact_bin.includes("..");
          if (invalidArtifactBin) {
            errors.push({
              code: "cli_artifact_bin_invalid",
              detail: `cli '${cliFace.id}' binary '${bin.name}' tiene artifact_bin inválido (prohibido '..', '\\\\' o '/' inicial)`,
            });
          }
          if (!bin.artifact) {
            errors.push({
              code: "cli_artifact_bin_requires_artifact",
              detail: `cli '${cliFace.id}' binary '${bin.name}' declara artifact_bin sin artifact`,
            });
          }
        }
      }

      const broker = cliFace.broker;
      if (!broker || typeof broker !== "object" || Array.isArray(broker)) {
        errors.push({
          code: "cli_broker_required",
          detail: `cli '${cliFace.id}' exige objeto broker`,
        });
        continue;
      }

      if (targetsInferencePath(broker.upstream_base_url)) {
        errors.push({
          code: "ai_execution_forbidden",
          detail: `cli '${cliFace.id}' no puede apuntar a /v1/credits/inference`,
        });
      }

      const brokerHost = extractHttpsBaseUrlHost(broker.upstream_base_url);
      if (!brokerHost) {
        errors.push({
          code: "cli_broker_url_invalid",
          detail: `cli '${cliFace.id}' broker.upstream_base_url debe ser HTTPS estándar sin userinfo, query, fragment ni puerto no estándar`,
        });
      } else {
        validateDeclaredHost(brokerHost, `cli:${cliFace.id}`);
        if (!permHosts.has(brokerHost)) {
          errors.push({
            code: "host_not_in_permissions",
            detail: `host '${brokerHost}' de cli '${cliFace.id}' debe estar en permissions.hosts`,
          });
        }
      }

      for (const [envField, envVal] of [
        ["base_url_env", broker.base_url_env],
        ["token_env", broker.token_env],
        ["account_discovery.env", broker.account_discovery?.env],
      ]) {
        if (typeof envVal === "string" && FORBIDDEN_CLI_ENV_SET.has(envVal)) {
          errors.push({
            code: "cli_forbidden_env_var",
            detail: `cli '${cliFace.id}' ${envField} no puede usar la variable de entorno reservada '${envVal}'`,
          });
        }
      }

      for (const [listField, listVal] of [
        ["strip_env", broker.strip_env],
        ["isolated_config_env", broker.isolated_config_env],
      ]) {
        for (const envVal of listVal ?? []) {
          if (typeof envVal === "string" && FORBIDDEN_CLI_ENV_SET.has(envVal)) {
            errors.push({
              code: "cli_forbidden_env_var",
              detail: `cli '${cliFace.id}' ${listField} no puede incluir la variable de entorno reservada '${envVal}'`,
            });
          }
        }
      }

      if (broker.auth_prefix !== undefined) {
        if (typeof broker.auth_prefix !== "string" || !CLI_AUTH_PREFIX_RE.test(broker.auth_prefix)) {
          errors.push({
            code: "cli_auth_prefix_invalid",
            detail: `cli '${cliFace.id}' broker.auth_prefix solo admite ASCII imprimible (0x20-0x7E) de hasta 32 caracteres sin controles ni CRLF`,
          });
        }
      }

      if (
        typeof broker.base_url_env === "string" &&
        typeof broker.token_env === "string" &&
        broker.base_url_env === broker.token_env
      ) {
        errors.push({
          code: "cli_env_var_collision",
          detail: `cli '${cliFace.id}' base_url_env y token_env no pueden coincidir ('${broker.base_url_env}')`,
        });
      }

      for (const pat of broker.denied_path_patterns ?? []) {
        validateBrokerRegex(pat, `cli '${cliFace.id}' denied_path_patterns`, errors);
      }

      for (const rule of broker.confirm_destructive ?? []) {
        validateBrokerRegex(rule?.path_pattern, `cli '${cliFace.id}' confirm_destructive.path_pattern`, errors);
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

    if (typeof srv.auth === "string") {
      if (!authIds.has(srv.auth)) {
        errors.push({
          code: "server_auth_unknown",
          detail: `server '${srv.id}' referencia auth inexistente '${srv.auth}'`,
        });
      }
    } else if (Array.isArray(srv.auth)) {
      if (srv.auth.length === 0) {
        errors.push({
          code: "server_auth_empty",
          detail: `server '${srv.id}' exige al menos un id en auth[]`,
        });
      }
      const seenAuth = new Set();
      for (const authId of srv.auth) {
        if (typeof authId !== "string" || !authIds.has(authId)) {
          errors.push({
            code: "server_auth_unknown",
            detail: `server '${srv.id}' referencia auth inexistente '${authId}'`,
          });
        } else if (seenAuth.has(authId)) {
          errors.push({
            code: "server_auth_duplicate",
            detail: `server '${srv.id}' repite auth '${authId}'`,
          });
        } else {
          seenAuth.add(authId);
        }
      }
    } else {
      errors.push({
        code: "server_auth_unknown",
        detail: `server '${srv.id}' referencia auth inválida '${srv.auth}'`,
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

    if (srv.runtime === "local_stdio") {
      if (!srv.artifact) {
        errors.push({
          code: "local_stdio_artifact_required",
          detail: `server '${srv.id}' con runtime=local_stdio exige artifact declarado en artifacts[]`,
        });
      }
      if (!Array.isArray(srv.command) || srv.command.length === 0) {
        errors.push({
          code: "local_stdio_command_required",
          detail: `server '${srv.id}' con runtime=local_stdio exige command no vacío`,
        });
      } else {
        for (const arg of srv.command) {
          if (typeof arg !== "string") continue;
          for (const match of arg.matchAll(/\{artifact:([^}]+)\}/g)) {
            const refId = match[1];
            if (!artifactIds.has(refId)) {
              errors.push({
                code: "server_artifact_unknown",
                detail: `server '${srv.id}' referencia '{artifact:${refId}}' no declarado en artifacts[]`,
              });
            }
          }
        }
      }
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

    if (tool.context_bindings !== undefined) {
      if (!Array.isArray(tool.context_bindings)) {
        errors.push({
          code: "tool_context_bindings_invalid",
          detail: `tool '${tool.name}' context_bindings debe ser un arreglo de rutas`,
        });
      } else {
        if (srv && !CONTEXT_BINDINGS_ALLOWED_RUNTIMES.has(srv.runtime)) {
          errors.push({
            code: "tool_context_bindings_runtime_forbidden",
            detail: `tool '${tool.name}' solo puede declarar context_bindings en servidores worker o service (runtime: '${srv.runtime}')`,
          });
        }

        const seenBindings = new Set();
        let prevPath = null;
        let reportedUnsorted = false;

        for (const path of tool.context_bindings) {
          if (typeof path !== "string") {
            errors.push({
              code: "tool_context_bindings_invalid",
              detail: `tool '${tool.name}' contiene una ruta no textual en context_bindings`,
            });
            continue;
          }
          if (seenBindings.has(path)) {
            errors.push({
              code: "tool_context_bindings_not_unique",
              detail: `tool '${tool.name}' repite '${path}' en context_bindings`,
            });
          } else {
            seenBindings.add(path);
          }
          if (prevPath !== null && prevPath > path && !reportedUnsorted) {
            reportedUnsorted = true;
            errors.push({
              code: "tool_context_bindings_unsorted",
              detail: `tool '${tool.name}' debe ordenar context_bindings lexicográficamente`,
            });
          }
          prevPath = path;

          const entry = CONTEXT_PATH_MAP.get(path);
          if (!entry) {
            errors.push({
              code: "tool_context_binding_unknown",
              detail: `tool '${tool.name}' declara ruta context_bindings fuera del registro context-paths.v1: '${path}'`,
            });
          } else if (typeof tool.class === "string" && !entry.allowed_classes.includes(tool.class)) {
            errors.push({
              code: "tool_context_binding_class_forbidden",
              detail: `tool '${tool.name}' (class=${tool.class}) no puede vincular '${path}'`,
            });
          }
        }

        if (tool.context_bindings.length > 0) {
          const forbiddenInputKeys = new Set(["context"]);
          for (const path of seenBindings) {
            const underscored = path.replace(/\./g, "_");
            forbiddenInputKeys.add(path);
            forbiddenInputKeys.add(`context.${path}`);
            forbiddenInputKeys.add(underscored);
            forbiddenInputKeys.add(`danil_${underscored}`);
          }
          for (const inputKey of collectInputSchemaKeys(tool.input_schema)) {
            const lower = inputKey.toLowerCase();
            if (lower.startsWith("context.") || forbiddenInputKeys.has(lower)) {
              errors.push({
                code: "tool_context_binding_in_input_schema",
                detail: `tool '${tool.name}' no puede exponer '${inputKey}' en input_schema porque proviene de context_bindings`,
              });
            }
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

  // UI face (5 lugares cerrados + 2 niveles: declared por defecto / único para tier=organization, iframe solo revisados)
  const effectiveRender = (item) => {
    if (item?.render === "declared" || item?.render === "iframe") return item.render;
    if (item?.entry || item?.resource) return "iframe";
    return "declared";
  };

  const validateDeclaredView = (view, sourceLabel) => {
    if (!view || typeof view !== "object" || Array.isArray(view)) {
      errors.push({
        code: "ui_declared_view_required",
        detail: `${sourceLabel} con render=declared exige objeto view`,
      });
      return;
    }
    if (view.tool) {
      const t = toolMap.get(view.tool);
      if (!t) {
        errors.push({
          code: "ui_tool_unknown",
          detail: `${sourceLabel} referencia herramienta inexistente '${view.tool}'`,
        });
      } else if (!Array.isArray(t.axes?.actor) || !t.axes.actor.includes("person")) {
        errors.push({
          code: "ui_declared_tool_actor_forbidden",
          detail: `${sourceLabel} solo puede invocar herramientas con actor 'person' ('${view.tool}')`,
        });
      }
    }
    for (const act of view.actions ?? []) {
      if (act?.tool) {
        const t = toolMap.get(act.tool);
        if (!t) {
          errors.push({
            code: "ui_tool_unknown",
            detail: `${sourceLabel} acción '${act.id}' referencia herramienta inexistente '${act.tool}'`,
          });
        } else if (!Array.isArray(t.axes?.actor) || !t.axes.actor.includes("person")) {
          errors.push({
            code: "ui_declared_tool_actor_forbidden",
            detail: `${sourceLabel} acción '${act.id}' solo puede invocar herramientas con actor 'person' ('${act.tool}')`,
          });
        }
      }
    }
  };
  const UI_RESOURCE_RE = /^ui:\/\/[a-z0-9][a-z0-9._/-]{0,127}$/;

  const screens = manifest.ui?.screens ?? [];
  const railEntries = manifest.ui?.rail ?? [];
  const viewers = manifest.ui?.viewers ?? [];
  const chatEntries = manifest.ui?.chat ?? [];
  const menus = manifest.ui?.menus ?? [];

  const screenMap = new Map();
  for (const scr of screens) {
    if (scr?.id) {
      if (screenMap.has(scr.id)) {
        errors.push({
          code: "ui_screen_id_duplicate",
          detail: `ui.screens.id duplicado: '${scr.id}'`,
        });
      }
      screenMap.set(scr.id, scr);
    }
    const mode = effectiveRender(scr);
    if (mode === "iframe") {
      if (tier === "organization") {
        errors.push({
          code: "organization_iframe_forbidden",
          detail:
            "tier=organization no puede declarar pantallas iframe de nivel 1 (solo componentes declarados)",
        });
      }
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
      if (!scr.auth_mode) {
        errors.push({
          code: "ui_screen_auth_mode_required",
          detail: `screen '${scr.id}' con render=iframe exige auth_mode`,
        });
      }
    } else {
      if (scr.entry || scr.auth_mode) {
        errors.push({
          code: "ui_declared_entry_forbidden",
          detail: `screen '${scr.id}' con render=declared no puede declarar entry ni auth_mode`,
        });
      }
      validateDeclaredView(scr.view, `ui.screen '${scr.id}'`);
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

  const railIds = new Set();
  for (const rail of railEntries) {
    if (railIds.has(rail.id)) {
      errors.push({
        code: "ui_rail_id_duplicate",
        detail: `ui.rail.id duplicado: '${rail.id}'`,
      });
    }
    railIds.add(rail.id);
    const targetScreen = screenMap.get(rail.screen);
    if (tier === "organization" && (!targetScreen || effectiveRender(targetScreen) !== "declared")) {
      errors.push({
        code: "organization_iframe_forbidden",
        detail:
          "tier=organization no puede declarar entradas de riel sin pantalla declarada",
      });
    } else if (!targetScreen) {
      errors.push({
        code: "ui_rail_screen_unknown",
        detail: `ui.rail '${rail.id}' referencia pantalla inexistente '${rail.screen}'`,
      });
    }
    if (
      targetScreen &&
      effectiveRender(targetScreen) === "declared" &&
      rail.badge?.source === "bridge"
    ) {
      errors.push({
        code: "ui_rail_declared_bridge_badge_forbidden",
        detail: `ui.rail '${rail.id}' hacia pantalla declarada no puede usar badge.source=bridge`,
      });
    }
  }

  const viewerIds = new Set();
  for (const viewer of viewers) {
    if (viewer?.id) {
      if (viewerIds.has(viewer.id)) {
        errors.push({
          code: "ui_viewer_id_duplicate",
          detail: `ui.viewers.id duplicado: '${viewer.id}'`,
        });
      }
      viewerIds.add(viewer.id);
    }
    const hasExt = Array.isArray(viewer.extensions) && viewer.extensions.length > 0;
    const hasMime = Array.isArray(viewer.mime_types) && viewer.mime_types.length > 0;
    if (!hasExt && !hasMime) {
      errors.push({
        code: "ui_viewer_matcher_required",
        detail: `ui.viewer '${viewer.id}' exige al menos extensions o mime_types`,
      });
    }
    const mode = effectiveRender(viewer);
    if (mode === "iframe") {
      if (tier === "organization") {
        errors.push({
          code: "organization_iframe_forbidden",
          detail: "tier=organization no puede declarar visores iframe (solo componentes declarados)",
        });
      }
      const host = extractHttpsHost(viewer.entry);
      if (!host) {
        errors.push({
          code: "ui_viewer_url_invalid",
          detail: `ui.viewer '${viewer.id}' exige entry HTTPS válido`,
        });
      } else {
        validateDeclaredHost(host, `ui.viewer:${viewer.id}`);
        if (!permHosts.has(host)) {
          errors.push({
            code: "host_not_in_permissions",
            detail: `host '${host}' de ui.viewer '${viewer.id}' debe estar en permissions.hosts`,
          });
        }
      }
      if (!viewer.auth_mode) {
        errors.push({
          code: "ui_viewer_auth_mode_required",
          detail: `ui.viewer '${viewer.id}' con render=iframe exige auth_mode`,
        });
      }
    } else {
      if (viewer.entry || viewer.auth_mode) {
        errors.push({
          code: "ui_declared_entry_forbidden",
          detail: `ui.viewer '${viewer.id}' con render=declared no puede declarar entry ni auth_mode`,
        });
      }
      validateDeclaredView(viewer.view, `ui.viewer '${viewer.id}'`);
    }
    for (const toolName of viewer.tools ?? []) {
      if (!toolMap.has(toolName)) {
        errors.push({
          code: "ui_tool_unknown",
          detail: `ui.viewer '${viewer.id}' referencia herramienta inexistente '${toolName}'`,
        });
      }
    }
  }

  const chatIds = new Set();
  for (const comp of chatEntries) {
    if (comp?.id) {
      if (chatIds.has(comp.id)) {
        errors.push({
          code: "ui_chat_id_duplicate",
          detail: `ui.chat.id duplicado: '${comp.id}'`,
        });
      }
      chatIds.add(comp.id);
    }
    const mode = effectiveRender(comp);
    if (mode === "iframe") {
      if (tier === "organization") {
        errors.push({
          code: "organization_iframe_forbidden",
          detail: "tier=organization no puede declarar tarjetas iframe en chat (solo componentes declarados)",
        });
      }
      if (comp.entry && comp.resource) {
        errors.push({
          code: "ui_chat_ambiguous_target",
          detail: `ui.chat '${comp.id}' con render=iframe no puede declarar entry y resource simultáneamente`,
        });
      } else if (comp.entry) {
        const host = extractHttpsHost(comp.entry);
        if (!host) {
          errors.push({
            code: "ui_chat_url_invalid",
            detail: `ui.chat '${comp.id}' exige entry HTTPS válido`,
          });
        } else {
          validateDeclaredHost(host, `ui.chat:${comp.id}`);
          if (!permHosts.has(host)) {
            errors.push({
              code: "host_not_in_permissions",
              detail: `host '${host}' de ui.chat '${comp.id}' debe estar en permissions.hosts`,
            });
          }
        }
        if (comp.auth_mode !== "bridge" && comp.auth_mode !== "valet") {
          errors.push({
            code: "ui_chat_auth_mode_required",
            detail: `ui.chat '${comp.id}' con entry HTTPS exige auth_mode bridge o valet`,
          });
        }
      } else if (comp.resource) {
        if (typeof comp.resource !== "string" || !UI_RESOURCE_RE.test(comp.resource)) {
          errors.push({
            code: "ui_chat_resource_invalid",
            detail: `ui.chat '${comp.id}' exige resource ui:// válido`,
          });
        }
      } else {
        errors.push({
          code: "ui_chat_source_required",
          detail: `ui.chat '${comp.id}' con render=iframe exige resource ui:// o entry HTTPS`,
        });
      }
    } else {
      if (comp.entry || comp.resource || comp.auth_mode) {
        errors.push({
          code: "ui_declared_entry_forbidden",
          detail: `ui.chat '${comp.id}' con render=declared no puede declarar entry, resource ni auth_mode`,
        });
      }
      validateDeclaredView(comp.view, `ui.chat '${comp.id}'`);
    }
    for (const toolName of comp.for_tools ?? []) {
      if (!toolMap.has(toolName)) {
        errors.push({
          code: "ui_tool_unknown",
          detail: `ui.chat '${comp.id}' referencia herramienta inexistente '${toolName}'`,
        });
      }
    }
  }

  const menuIds = new Set();
  for (const menu of menus) {
    if (menu?.id) {
      if (menuIds.has(menu.id)) {
        errors.push({
          code: "ui_menu_id_duplicate",
          detail: `ui.menus.id duplicado: '${menu.id}'`,
        });
      }
      menuIds.add(menu.id);
    }
    const tool = toolMap.get(menu.tool);
    if (!tool) {
      errors.push({
        code: "ui_tool_unknown",
        detail: `ui.menu '${menu.id}' referencia herramienta inexistente '${menu.tool}'`,
      });
    } else if (!Array.isArray(tool.axes?.actor) || !tool.axes.actor.includes("person")) {
      errors.push({
        code: "ui_menu_actor_forbidden",
        detail: `ui.menu '${menu.id}' solo puede exponer herramientas con actor 'person' ('${menu.tool}')`,
      });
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
    if (
      (tool.axes?.effect === "payment" && tool.class !== "payment") ||
      (tool.class === "payment" && tool.axes?.effect !== "payment")
    ) {
      errors.push({
        code: "agent_connector_payment_class_mismatch",
        detail: `tool de pago '${toolName}' en agent_connector exige class='payment' y axes.effect='payment' (los topes max_amount y currency se fijan en el grant)`,
      });
    }
  }

  return { ok: errors.length === 0, errors };
}
