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
export const STRIPE_EXTENSION_ID = "ai.danil.stripe";

export const RUNTIMES = Object.freeze([
  "http_template",
  "remote_mcp",
  "service",
  "worker",
  "local_stdio",
  "danil_api",
]);

export const ORGANIZATION_ALLOWED_RUNTIMES = new Set(["http_template", "remote_mcp"]);

export const HTTP_TEMPLATE_ALLOWED_METHODS = Object.freeze([
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
]);
const HTTP_TEMPLATE_ALLOWED_METHODS_SET = new Set(HTTP_TEMPLATE_ALLOWED_METHODS);

export const APPROVAL_KINDS = Object.freeze(["delete", "send", "money", "change", "install_plugin"]);
const APPROVAL_KINDS_SET = new Set(APPROVAL_KINDS);

export const CLI_APPROVAL_PRIVATE_RESERVED_TOKENS = Object.freeze([
  "secrets",
  "keys",
  "tokens",
  "permissions",
  "collaborators",
  "members",
  "roles",
  "hooks",
  "webhooks",
  "billing",
  "transfer",
  "visibility",
  "protection",
  "rulesets",
  "workflows",
]);

export const DELETE_VERBS = Object.freeze([
  "delete",
  "remove",
  "purge",
  "destroy",
  "drop",
  "wipe",
  "revoke",
]);
const DELETE_VERB_SET = new Set(DELETE_VERBS);

const APPROVAL_TEXT_MAX_LENGTH = 160;
const APPROVAL_CONTROL_OR_NEWLINE_RE = /[\r\n\x00-\x1f\x7f]/;
const APPROVAL_OBJECT_TYPE_RE = /^[a-z][a-z0-9_-]{0,63}$/;
const APPROVAL_ARG_PATH_RE = /^arguments\.[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*$/;
const APPROVAL_ALLOWED_VAR_RE =
  /^(?:arguments\.[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*|object\.[A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*|workspace\.name|organization\.name)$/;
const APPROVAL_ALLOWED_KEYS = new Set(["kind", "title", "where", "loses", "object"]);

/**
 * Una herramienta es de PELIGRO si `class` es `destructive` o `payment`,
 * o si `axes.governance` es `approval`.
 */
export function isDangerTool(tool) {
  return (
    tool?.class === "destructive" ||
    tool?.class === "payment" ||
    tool?.axes?.governance === "approval"
  );
}

/**
 * Detecta verbos de borrado (`delete|remove|purge|destroy|drop|wipe|revoke`)
 * en nombres de herramientas o `remote_tool` (snake_case, kebab-case, camelCase o con delimitadores).
 */
export function hasDeleteVerb(identifier) {
  if (typeof identifier !== "string" || identifier.length === 0) return false;
  const tokens = identifier
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  return tokens.some((tok) => DELETE_VERB_SET.has(tok));
}

/**
 * Valida las variables de plantilla `{ruta.punto}` en textos de `tool.approval`.
 * Solo se admiten `arguments.*`, `object.*`, `workspace.name` y `organization.name`;
 * cualquier otra variable o llave desbalanceada se rechaza.
 */
export function validateApprovalTemplateVars(text) {
  if (typeof text !== "string") return { ok: false, invalid: ["<non-string>"] };
  const invalid = [];
  const stripped = text.replace(/\{([^{}]*)\}/g, (_match, expr) => {
    if (!APPROVAL_ALLOWED_VAR_RE.test(expr)) {
      invalid.push(expr);
    }
    return "";
  });
  if (stripped.includes("{") || stripped.includes("}")) {
    invalid.push("unbalanced_braces");
  }
  return { ok: invalid.length === 0, invalid };
}

function validateApprovalLocalizedField(val, label, errors) {
  if (!val || typeof val !== "object" || Array.isArray(val)) {
    errors.push({
      code: "tool_approval_text_invalid",
      detail: `${label} debe ser un objeto localizedText { es, en? }`,
    });
    return;
  }
  for (const key of Object.keys(val)) {
    if (key !== "es" && key !== "en") {
      errors.push({
        code: "tool_approval_text_invalid",
        detail: `${label} solo admite claves 'es' y 'en' (recibido: '${key}')`,
      });
    }
  }
  if (typeof val.es !== "string") {
    errors.push({
      code: "tool_approval_text_invalid",
      detail: `${label}.es es obligatorio y debe ser texto plano`,
    });
  }
  for (const locale of ["es", "en"]) {
    if (val[locale] === undefined) continue;
    const text = val[locale];
    if (
      typeof text !== "string" ||
      text.length === 0 ||
      [...text].length > APPROVAL_TEXT_MAX_LENGTH ||
      APPROVAL_CONTROL_OR_NEWLINE_RE.test(text)
    ) {
      errors.push({
        code: "tool_approval_text_invalid",
        detail: `${label}.${locale} debe ser texto plano de 1..${APPROVAL_TEXT_MAX_LENGTH} caracteres sin saltos de línea ni controles`,
      });
      continue;
    }
    const tplCheck = validateApprovalTemplateVars(text);
    if (!tplCheck.ok) {
      errors.push({
        code: "tool_approval_template_var_forbidden",
        detail: `${label}.${locale} contiene variables de plantilla no permitidas (${tplCheck.invalid.join(", ")}); solo se admiten arguments.*, object.*, workspace.name y organization.name`,
      });
    }
  }
}

// Regla Google OAuth (propuesta 2026-12-19-plugins-google § 3.1 y § 4): lista cerrada de scopes mínimos y hosts permitidos.
export const GOOGLE_OAUTH_ALLOWED_SCOPES = Object.freeze([
  "openid",
  "email",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.freebusy",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/gmail.send",
]);
const GOOGLE_OAUTH_ALLOWED_SCOPES_SET = new Set(GOOGLE_OAUTH_ALLOWED_SCOPES);

export const GOOGLE_ALLOWED_HOSTS = Object.freeze([
  "www.googleapis.com",
  "gmail.googleapis.com",
]);
const GOOGLE_ALLOWED_HOSTS_SET = new Set(GOOGLE_ALLOWED_HOSTS);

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
  "GIT_CONFIG_COUNT",
  "GIT_ASKPASS",
  "GIT_SSH_COMMAND",
  "GIT_EXEC_PATH",
  "SSH_ASKPASS",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
]);

const FORBIDDEN_CLI_ENV_SET = new Set(FORBIDDEN_CLI_ENV_VARS);
const FORBIDDEN_CLI_STRIP_ENV_SET = new Set([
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

function isForbiddenCliInjectEnvVar(envName) {
  const upper = envName.toUpperCase();
  return (
    FORBIDDEN_CLI_ENV_SET.has(upper) ||
    upper.startsWith("GIT_") ||
    upper.startsWith("DANIL_") ||
    upper.startsWith("SELDON_")
  );
}

function isForbiddenCliStripEnvVar(envName) {
  const upper = envName.toUpperCase();
  return (
    FORBIDDEN_CLI_STRIP_ENV_SET.has(upper) ||
    upper.startsWith("GIT_") ||
    upper.startsWith("DANIL_") ||
    upper.startsWith("SELDON_")
  );
}
const CLI_NPM_PACKAGE_RE = /^(?:@[a-z0-9][a-z0-9._-]{0,63}\/)?[a-z0-9][a-z0-9._-]{0,127}$/;
const CLI_NPM_EXACT_VERSION_RE = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const CLI_NPM_INTEGRITY_RE = /^sha512-[A-Za-z0-9+/=]{86,90}$/;
const CLI_AUTH_PREFIX_RE = /^[\x20-\x7E]{0,32}$/;
const CLI_AUTH_BASIC_USERNAME_RE = /^[A-Za-z0-9._-]{1,64}$/;
const CLI_BASE_URL_FLAG_RE = /^--[a-z][a-z0-9_-]{0,61}$/;
const HEADER_NAME_RE = /^[A-Za-z][A-Za-z0-9-]{0,63}$/;
const REMOTE_MCP_TOOL_NAME_RE = /^[A-Za-z0-9_.:/-]{1,128}$/;
const LICENSE_SPDX_RE = /^[A-Za-z0-9][A-Za-z0-9.+-]*(?: (?:OR|AND|WITH) [A-Za-z0-9][A-Za-z0-9.+-]*)*$/;
const PAYMENT_ROUTE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const FORBIDDEN_PLATFORM_ACCOUNT_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "host",
  "content-length",
  "transfer-encoding",
  "connection",
  "te",
  "trailer",
  "upgrade",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-forwarded-proto",
]);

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
const CONFIG_PLACEHOLDER_RE = /\{config\.([a-z][a-z0-9_]*)\}/g;
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const DANIL_INTERNAL_HOST_RE = /(?:^|\.)danil\.(?:ai|app)$/i;

function isForbiddenAiHost(host) {
  const lower = String(host).toLowerCase();
  if (FORBIDDEN_AI_HOSTS.includes(lower)) return true;
  if (/^bedrock-runtime\.[a-z0-9-]+\.amazonaws\.com$/.test(lower)) return true;
  if (lower.endsWith(".openai.azure.com")) return true;
  return false;
}

function isBlockedInternalHost(host) {
  return (
    !host ||
    host.endsWith(".") ||
    !host.includes(".") ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  );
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
  const host = parsed.hostname.toLowerCase();
  if (isBlockedInternalHost(host)) return null;
  return host;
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
  const host = parsed.hostname.toLowerCase();
  if (isBlockedInternalHost(host)) return null;
  return host;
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

function isAnchoredRegex(pattern) {
  if (typeof pattern !== "string" || !pattern.startsWith("^") || !pattern.endsWith("$")) {
    return false;
  }
  let backslashes = 0;
  for (let i = pattern.length - 2; i >= 0 && pattern[i] === "\\"; i -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 0;
}

function validateSafeRegex(pattern, label, errors, { invalidCode, unsafeCode, requireAnchors = false }) {
  if (
    typeof pattern !== "string" ||
    pattern.length === 0 ||
    pattern.length > 256 ||
    /[\x00-\x1f\x7f]/.test(pattern)
  ) {
    errors.push({
      code: invalidCode,
      detail: `${label} debe ser una expresión regular no vacía de hasta 256 caracteres sin caracteres de control`,
    });
    return;
  }
  if (requireAnchors && !isAnchoredRegex(pattern)) {
    errors.push({
      code: invalidCode,
      detail: `${label} debe empezar con '^' y terminar en '$' sin escapar: '${pattern}'`,
    });
    return;
  }
  if (hasUnsupportedRegexConstruct(pattern)) {
    errors.push({
      code: unsafeCode,
      detail: `${label} no admite lookarounds, backreferences ni cuantificadores anidados: '${pattern}'`,
    });
    return;
  }
  try {
    new RegExp(pattern);
  } catch {
    errors.push({
      code: invalidCode,
      detail: `${label} no compila como RegExp válida: '${pattern}'`,
    });
  }
}

const CLI_PATH_TEMPLATE_LITERAL_RE = /^[A-Za-z0-9._-]+$/;
const CLI_PATH_TEMPLATE_PARAM_RE = /^\{[a-z][a-z0-9_]{0,31}\}$/;

/**
 * Valida una plantilla de ruta por segmentos de `cli[].broker.approval_policy` (sin expresiones regulares).
 *
 * Gramática normativa (compartida por Hub y motor):
 * - ASCII no vacío de 1..256 caracteres que empieza con `/`, sin `/` final, sin `//`, sin espacios ni controles.
 * - Cada segmento entre `/` debe ser:
 *   - literal (`[A-Za-z0-9._-]+`, nunca `.` ni `..`);
 *   - parámetro (`{nombre}` con `[a-z][a-z0-9_]{0,31}`, coincide con exactamente un segmento no vacío);
 *   - comodín final `**` (solo permitido como último segmento, con al menos un segmento previo, y
 *     prohibido cuando `allowTrailingWildcard` es `false`, p. ej. en `allow_writes`).
 */
export function validateCliPathTemplate(pattern, { allowTrailingWildcard = false } = {}) {
  if (
    typeof pattern !== "string" ||
    pattern.length === 0 ||
    pattern.length > 256 ||
    !pattern.startsWith("/") ||
    pattern.length === 1 ||
    pattern.endsWith("/") ||
    pattern.includes("//") ||
    /[\x00-\x20\x7f?#\\%^$()[\]|+]/.test(pattern)
  ) {
    return { ok: false, reason: "invalid_syntax" };
  }
  const segments = pattern.slice(1).split("/");
  if (segments.length === 0 || segments.length > 32) {
    return { ok: false, reason: "invalid_segments" };
  }
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (seg === "**") {
      if (!allowTrailingWildcard) {
        return { ok: false, reason: "wildcard_not_allowed" };
      }
      if (i !== segments.length - 1 || i === 0) {
        return { ok: false, reason: "wildcard_position" };
      }
      continue;
    }
    if (seg === "." || seg === "..") {
      return { ok: false, reason: "dot_segment" };
    }
    if (CLI_PATH_TEMPLATE_PARAM_RE.test(seg)) {
      continue;
    }
    if (CLI_PATH_TEMPLATE_LITERAL_RE.test(seg)) {
      continue;
    }
    return { ok: false, reason: "invalid_segment" };
  }
  return { ok: true, segments };
}

/**
 * Evalúa si una ruta REST ya normalizada (`normalizedPath`) coincide con una plantilla de ruta por segmentos.
 * `/**` al final coincide con 0 o más segmentos restantes.
 */
export function matchCliPathTemplate(template, normalizedPath) {
  const parsed = validateCliPathTemplate(template, { allowTrailingWildcard: true });
  if (!parsed.ok) return false;
  if (
    typeof normalizedPath !== "string" ||
    !normalizedPath.startsWith("/") ||
    normalizedPath.includes("//") ||
    /[\x00-\x20\x7f?#\\]/.test(normalizedPath)
  ) {
    return false;
  }
  const pathSegs = normalizedPath === "/" ? [] : normalizedPath.slice(1).split("/");
  if (pathSegs.some((s) => s.length === 0)) return false;
  const tplSegs = parsed.segments;
  const hasWildcard = tplSegs[tplSegs.length - 1] === "**";
  const prefixLen = hasWildcard ? tplSegs.length - 1 : tplSegs.length;
  if (hasWildcard) {
    if (pathSegs.length < prefixLen) return false;
  } else if (pathSegs.length !== prefixLen) {
    return false;
  }
  for (let i = 0; i < prefixLen; i += 1) {
    const t = tplSegs[i];
    if (t.startsWith("{") && t.endsWith("}")) {
      if (pathSegs[i].length === 0) return false;
    } else if (pathSegs[i] !== t) {
      return false;
    }
  }
  return true;
}

function isOpenWildcardAllowPattern(pattern) {
  const parsed = validateCliPathTemplate(pattern, { allowTrailingWildcard: false });
  if (!parsed.ok) return true;
  // Exigir al menos un segmento literal con >= 2 caracteres alfanuméricos (evita `/{a}/{b}`).
  return !parsed.segments.some(
    (seg) => !seg.startsWith("{") && seg !== "**" && /[A-Za-z0-9]{2,}/.test(seg),
  );
}

function containsReservedPrivateToken(raw) {
  if (typeof raw !== "string") return null;
  const lower = raw.toLowerCase();
  for (const tok of CLI_APPROVAL_PRIVATE_RESERVED_TOKENS) {
    if (lower.includes(tok)) return tok;
  }
  return null;
}

function collectRulePathPatterns(rule) {
  const out = [];
  if (rule.path_pattern !== undefined) out.push(rule.path_pattern);
  if (Array.isArray(rule.path_patterns)) out.push(...rule.path_patterns);
  return out;
}

function validateCliApprovalPolicy(policy, cliId, tier, errors) {
  if (!policy || typeof policy !== "object" || Array.isArray(policy)) {
    errors.push({
      code: "cli_approval_policy_invalid",
      detail: `cli '${cliId}' broker.approval_policy debe ser un objeto`,
    });
    return;
  }
  if (policy.default_write !== "require_approval") {
    errors.push({
      code: "cli_approval_policy_default_write_invalid",
      detail: `cli '${cliId}' broker.approval_policy.default_write debe ser 'require_approval'`,
    });
  }
  const isPrivate = tier === "organization";
  for (const rule of policy.allow_writes ?? []) {
    if (!rule || typeof rule !== "object") continue;
    if (rule.channel === "rest") {
      if (typeof rule.method !== "string" || !rule.method) {
        errors.push({
          code: "cli_approval_policy_allow_missing_method",
          detail: `cli '${cliId}' approval_policy.allow_writes (channel='rest') exige un método HTTP explícito`,
        });
      }
      if (typeof rule.path_pattern !== "string" || !rule.path_pattern) {
        errors.push({
          code: "cli_approval_policy_allow_missing_path",
          detail: `cli '${cliId}' approval_policy.allow_writes (channel='rest') exige path_pattern explícito`,
        });
      }
    }
    if (rule.channel === "graphql") {
      if (typeof rule.mutation_name !== "string" || !rule.mutation_name) {
        errors.push({
          code: "cli_approval_policy_allow_missing_mutation",
          detail: `cli '${cliId}' approval_policy.allow_writes (channel='graphql') exige mutation_name explícito`,
        });
      }
    }
    if (rule.path_pattern !== undefined) {
      const check = validateCliPathTemplate(rule.path_pattern, { allowTrailingWildcard: false });
      if (!check.ok) {
        errors.push({
          code: "cli_path_template_invalid",
          detail: `cli '${cliId}' approval_policy.allow_writes.path_pattern debe ser una plantilla de ruta por segmentos sin comodines ni regex ('${rule.path_pattern}'): ${check.reason}`,
        });
      }
    }
    if (isPrivate) {
      if (rule.method === "DELETE") {
        errors.push({
          code: "cli_approval_policy_private_delete_allow",
          detail: `cli '${cliId}' (plugin privado): allow_writes no puede eximir peticiones DELETE`,
        });
      }
      if (rule.channel === "rest" && isOpenWildcardAllowPattern(rule.path_pattern)) {
        errors.push({
          code: "cli_approval_policy_private_wildcard_allow",
          detail: `cli '${cliId}' (plugin privado): allow_writes no admite plantillas sin segmento literal o con comodín ('${rule.path_pattern ?? ""}')`,
        });
      }
      const reservedPath = containsReservedPrivateToken(rule.path_pattern);
      const reservedMut = containsReservedPrivateToken(rule.mutation_name);
      if (reservedPath || reservedMut) {
        errors.push({
          code: "cli_approval_policy_private_reserved_allow",
          detail: `cli '${cliId}' (plugin privado): allow_writes no puede eximir la ruta/mutación sensible '${reservedPath ?? reservedMut}'`,
        });
      }
    }
  }
  for (const rule of policy.require_approval ?? []) {
    if (!rule || typeof rule !== "object") continue;
    for (const pat of collectRulePathPatterns(rule)) {
      const check = validateCliPathTemplate(pat, { allowTrailingWildcard: true });
      if (!check.ok) {
        errors.push({
          code: "cli_path_template_invalid",
          detail: `cli '${cliId}' approval_policy.require_approval '${rule.action_id}' plantilla de ruta inválida ('${pat}'): ${check.reason}`,
        });
      }
    }
    if (isPrivate && rule.bind_body_hash === false) {
      errors.push({
        code: "cli_approval_policy_private_unbind_body_hash",
        detail: `cli '${cliId}' (plugin privado): require_approval '${rule.action_id}' no puede fijar bind_body_hash=false`,
      });
    }
  }
  for (const rule of policy.manual_only ?? []) {
    if (!rule || typeof rule !== "object") continue;
    for (const pat of collectRulePathPatterns(rule)) {
      const check = validateCliPathTemplate(pat, { allowTrailingWildcard: true });
      if (!check.ok) {
        errors.push({
          code: "cli_path_template_invalid",
          detail: `cli '${cliId}' approval_policy.manual_only '${rule.code}' plantilla de ruta inválida ('${pat}'): ${check.reason}`,
        });
      }
    }
  }
}

function validateBrokerRegex(pattern, label, errors, { requireAnchors = false } = {}) {
  validateSafeRegex(pattern, label, errors, {
    invalidCode: "cli_regex_invalid",
    unsafeCode: "cli_regex_unsafe",
    requireAnchors,
  });
}

function isValidGenericPathPrefix(prefix) {
  if (typeof prefix !== "string" || prefix.length === 0 || prefix.length > 256) return false;
  if (!prefix.startsWith("/")) return false;
  if (/[\x00-\x1f\x7f\s?#\\@;]/.test(prefix)) return false;
  if (prefix.includes("//") || prefix.includes("..")) return false;
  const rawSegments = prefix.split("/");
  if (rawSegments.some((s) => s === "." || s === ".." || s.startsWith(".") || s.endsWith("."))) {
    return false;
  }
  if (prefix.includes("%")) {
    if (/%25|%2f|%5c|%2e|%3b|%3f|%23|%40|%20|%0[0-9a-f]|%1[0-9a-f]|%7f/i.test(prefix)) return false;
    let decoded;
    try {
      decoded = decodeURIComponent(prefix);
    } catch {
      return false;
    }
    if (/[\x00-\x1f\x7f\s?#\\@;]/.test(decoded)) return false;
    if (decoded.includes("//") || decoded.includes("..")) return false;
    const decSegments = decoded.split("/");
    if (decSegments.some((s) => s === "." || s === ".." || s.startsWith(".") || s.endsWith("."))) {
      return false;
    }
  }
  return true;
}

function isValidDeniedPathPrefix(prefix) {
  if (typeof prefix !== "string" || prefix.length === 0 || prefix.length > 256) return false;
  if (!prefix.startsWith("/")) return false;
  if (/[\x00-\x1f\x7f]/.test(prefix)) return false;
  return true;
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

function collectConfigPlaceholders(node, out = new Set()) {
  if (typeof node === "string") {
    for (const m of node.matchAll(CONFIG_PLACEHOLDER_RE)) out.add(m[1]);
    return out;
  }
  if (Array.isArray(node)) {
    for (const item of node) collectConfigPlaceholders(item, out);
    return out;
  }
  if (node && typeof node === "object") {
    for (const v of Object.values(node)) collectConfigPlaceholders(v, out);
  }
  return out;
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

// auth[].permissions: lo que ve la persona en lugar de los scopes. Si se declara, cubre cada scope
// exactamente una vez y lleva es/en (oauth2 y mcp_oauth solo existen en first_party y verified).
function validateAuthPermissions(auth, errors) {
  const label = `auth '${auth.id}'.permissions`;
  if (auth.kind !== "oauth2" && auth.kind !== "mcp_oauth") {
    errors.push({
      code: "auth_permissions_kind_forbidden",
      detail: `${label}: solo se admite en auth kind=oauth2 o mcp_oauth`,
    });
    return;
  }
  const declared = new Set(auth.scopes ?? []);
  const explained = new Set();
  for (const entry of auth.permissions) {
    for (const locale of ["es", "en"]) {
      const text = entry?.label?.[locale];
      if (typeof text !== "string" || text.trim().length === 0) {
        errors.push({
          code: "auth_permission_label_required",
          detail: `${label}: falta label.${locale}`,
        });
      }
    }
    for (const scope of entry?.scopes ?? []) {
      if (!declared.has(scope)) {
        errors.push({
          code: "auth_permission_scope_unknown",
          detail: `${label}: '${scope}' no está en auth.scopes`,
        });
      }
      if (explained.has(scope)) {
        errors.push({
          code: "auth_permission_scope_duplicate",
          detail: `${label}: '${scope}' aparece más de una vez`,
        });
      }
      explained.add(scope);
    }
  }
  for (const scope of declared) {
    if (!explained.has(scope)) {
      errors.push({
        code: "auth_permission_scope_missing",
        detail: `${label}: falta explicar '${scope}'`,
      });
    }
  }
}

const NOTIFICATION_LINK_RE = /:\/\/|\bwww\.|\]\(|\b[a-z0-9-]+\.(?:com|net|org|io|ai|app|dev|mx|co|me|ly|gl)\b/i;
const NOTIFICATION_HIDDEN_RE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const EXTENSION_EVENT_PREFIX = "ai.danil.extensions.";

/** Variables `{ruta}` de un texto de aviso. Una llave suelta cuenta como variable inválida. */
export function notificationTextVariables(text) {
  const found = [];
  const rest = String(text).replace(/\{([^{}]*)\}/g, (_match, name) => {
    found.push(name);
    return "";
  });
  return /[{}]/.test(rest) ? [...found, "unbalanced_braces"] : found;
}

/** Abrir gana: un cierre no se cumple nunca si todo lo que lo cumple también cumple `opens_on`. */
function alwaysOpens(opens, close) {
  if (!opens || close?.event !== opens.event) return false;
  if (opens.when === undefined) return true;
  const codes = Array.isArray(close.when?.in) ? close.when.in : [];
  return (
    close.when?.field === opens.when.field && codes.length > 0 && codes.every((code) => (opens.when.in ?? []).includes(code))
  );
}

/**
 * `notifications[]`: reglas cruzadas que el JSON Schema no expresa.
 *
 * Un plugin solo escucha sus propios hechos (`ai.danil.extensions.<slug>.*`). Un plugin first_party puede
 * escuchar además los de un servicio del núcleo (`ai.danil.<servicio>.*`); quién los emitió lo comprueba
 * `danil-notifications` con el token de servicio.
 */
function validateNotifications(manifest, { id, tier, errors }) {
  const firstParty = tier === "first_party";
  const fail = (code, detail) => errors.push({ code, detail });
  const ownPrefix = `${EXTENSION_EVENT_PREFIX}${manifest.slug ?? id.split(".").at(-1)}.`;
  const types = (Array.isArray(manifest.events) ? manifest.events : []).map((e) => String(e?.type));
  for (const type of types) {
    if (!firstParty && !type.startsWith(EXTENSION_EVENT_PREFIX))
      fail("event_type_reserved", `'${type}': los hechos del núcleo son solo de plugins first_party`);
  }
  if (manifest.notifications === undefined) return;
  if (!Array.isArray(manifest.notifications)) {
    fail("notification_invalid", "notifications debe ser un arreglo");
    return;
  }
  const events = new Set(types);
  const screens = new Set((manifest.ui?.screens ?? []).map((screen) => screen?.id));
  const scopes = new Set(manifest.permissions?.danil_scopes ?? []);
  const tools = new Map((manifest.tools ?? []).map((tool) => [tool?.name, tool]));
  const keys = new Set();
  for (const spec of manifest.notifications) {
    const label = `notifications['${spec?.key}']`;
    if (!spec || typeof spec !== "object") {
      fail("notification_invalid", "cada aviso debe ser un objeto");
      continue;
    }
    if (keys.has(spec.key)) fail("notification_duplicate_key", `${label}: clave repetida`);
    keys.add(spec.key);
    if (!Array.isArray(spec.closes_on) || spec.closes_on.length === 0)
      fail("notification_without_close", `${label}: falta el hecho que lo cierra`);
    for (const trigger of [spec.opens_on, ...(Array.isArray(spec.closes_on) ? spec.closes_on : [])]) {
      const type = String(trigger?.event);
      if (!events.has(type))
        fail("notification_event_undeclared", `${label}: '${type}' no está en events[]`);
      else if (type.startsWith(EXTENSION_EVENT_PREFIX) && !type.startsWith(ownPrefix))
        fail("notification_foreign_event", `${label}: '${type}' es de otro plugin; el suyo empieza con '${ownPrefix}'`);
    }
    if ((Array.isArray(spec.closes_on) ? spec.closes_on : []).some((close) => alwaysOpens(spec.opens_on, close)))
      fail("notification_never_closes", `${label}: un hecho de closes_on siempre abre; nunca llegaría a cerrar`);
    if (!screens.has(spec.screen))
      fail("notification_unknown_screen", `${label}: '${spec.screen}' no está en ui.screens[]`);
    if (spec.permission === undefined) {
      if (firstParty) fail("notification_permission_required", `${label}: first_party declara quién puede verlo`);
    } else if (!scopes.has(spec.permission))
      fail("notification_permission_undeclared", `${label}: '${spec.permission}' no está en permissions.danil_scopes`);

    const subject = spec.subject;
    if (subject?.type === "conversation") {
      if (!firstParty) fail("notification_subject_reserved", `${label}: 'conversation' es solo de first_party`);
      if (subject.name_from !== undefined)
        fail("notification_name_source_invalid", `${label}: Danil ya resuelve el nombre de una conversación`);
    } else if (subject?.name_from !== undefined) {
      const tool = tools.get(subject.name_from.tool);
      const actors = Array.isArray(tool?.axes?.actor) ? tool.axes.actor : [];
      if (tool?.class !== "read" || !actors.includes("person"))
        fail("notification_name_source_invalid", `${label}: name_from exige una herramienta propia de lectura con actor person`);
    }

    const declared = new Set(Object.keys(spec.variables ?? {}).map((name) => `var.${name}`));
    const used = new Set();
    const checkText = (text, field, allowed) => {
      for (const locale of ["es", "en"]) {
        const value = text?.[locale];
        if (typeof value !== "string" || value.trim() === "") {
          fail("notification_text_invalid", `${label}.${field}.${locale}: falta el texto`);
          continue;
        }
        if (NOTIFICATION_HIDDEN_RE.test(value))
          fail("notification_text_invalid", `${label}.${field}.${locale}: lleva caracteres invisibles o de dirección`);
        if (NOTIFICATION_LINK_RE.test(value))
          fail("notification_link_forbidden", `${label}.${field}.${locale}: un aviso no lleva enlaces`);
        for (const name of notificationTextVariables(value)) {
          used.add(name);
          if (!allowed.has(name))
            fail("notification_variable_forbidden", `${label}.${field}.${locale}: '{${name}}' no está permitida`);
        }
      }
    };
    // El título no depende del evento: un código nuevo o ausente deja el aviso sin `body`, nunca sin título.
    const names = ["workspace.name"];
    if (subject?.type === "conversation" || subject?.name_from !== undefined) names.push("subject.name");
    checkText(spec.title, "title", new Set(names));
    if (spec.body !== undefined) checkText(spec.body, "body", new Set([...names, ...declared]));
    checkText(spec.group?.title, "group.title", new Set(["count", "workspace.name"]));
    for (const name of declared)
      if (!used.has(name)) fail("notification_variable_unused", `${label}: '{${name}}' no aparece en ningún texto`);
    for (const [name, variable] of Object.entries(spec.variables ?? {}))
      for (const [code, text] of Object.entries(variable?.labels ?? {}))
        checkText(text, `variables.${name}.${code}`, new Set());
    checkText(subject?.fallback, "subject.fallback", new Set());
  }
}

const LIMITATION_ID_RE = /^[a-z][a-z0-9_-]{0,63}$/;
const LIMITATION_REASONS = new Set(["provider", "decision"]);
const LIMITATION_ALLOWED_KEYS = new Set(["id", "reason", "summary", "why", "doc_url"]);
const MAX_LIMITATIONS = 16;
const LIMITATION_TEXT_MAX_LENGTH = 240;

/**
 * `limitations[]` (opcional, aditivo en v1): limitaciones explícitas declaradas para la ficha del plugin.
 * Cada entrada explica qué no puede hacer el plugin (`summary`), por qué (`why`) y si proviene de un límite
 * del proveedor (`provider`) o de una decisión explícita (`decision`), con enlace HTTPS opcional (`doc_url`).
 */
function validateLimitations(manifest, { tier, errors, validateDeclaredHost }) {
  if (manifest.limitations === undefined) return;
  const fail = (code, detail) => errors.push({ code, detail });
  if (!Array.isArray(manifest.limitations)) {
    fail("limitation_invalid", "limitations debe ser un arreglo");
    return;
  }
  if (manifest.limitations.length > MAX_LIMITATIONS) {
    fail("limitation_too_many", `limitations admite como máximo ${MAX_LIMITATIONS} entradas`);
  }
  const requireEn = tier === "first_party" || tier === "verified";
  const seenIds = new Set();
  for (let i = 0; i < manifest.limitations.length; i += 1) {
    const entry = manifest.limitations[i];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      fail("limitation_invalid", `limitations[${i}] debe ser un objeto`);
      continue;
    }
    const label = `limitations[${typeof entry.id === "string" ? `'${entry.id}'` : i}]`;
    for (const key of Object.keys(entry)) {
      if (!LIMITATION_ALLOWED_KEYS.has(key)) {
        fail("limitation_invalid", `${label}.${key}: clave no admitida`);
      }
    }
    if (typeof entry.id !== "string" || !LIMITATION_ID_RE.test(entry.id)) {
      fail("limitation_id_invalid", `${label}: id inválido`);
    } else if (seenIds.has(entry.id)) {
      fail("limitation_duplicate_id", `${label}: id repetido`);
    } else {
      seenIds.add(entry.id);
    }
    if (typeof entry.reason !== "string" || !LIMITATION_REASONS.has(entry.reason)) {
      fail("limitation_reason_invalid", `${label}: reason debe ser 'provider' o 'decision'`);
    }
    const checkLocalized = (value, field) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) {
        fail("limitation_text_invalid", `${label}.${field} debe ser un objeto localizado { es, en? }`);
        return;
      }
      for (const key of Object.keys(value)) {
        if (key !== "es" && key !== "en") {
          fail("limitation_text_invalid", `${label}.${field}.${key}: idioma no admitido`);
        }
      }
      for (const locale of ["es", "en"]) {
        const raw = value[locale];
        const mustExist = locale === "es" || requireEn;
        if (raw === undefined) {
          if (mustExist) fail("limitation_text_invalid", `${label}.${field}.${locale}: falta el texto`);
          continue;
        }
        if (
          typeof raw !== "string" ||
          raw.trim().length === 0 ||
          [...raw].length > LIMITATION_TEXT_MAX_LENGTH ||
          NOTIFICATION_HIDDEN_RE.test(raw)
        ) {
          fail(
            "limitation_text_invalid",
            `${label}.${field}.${locale}: exige texto plano no vacío (<= ${LIMITATION_TEXT_MAX_LENGTH} caracteres, sin controles ni saltos de línea)`,
          );
          continue;
        }
        if (NOTIFICATION_LINK_RE.test(raw)) {
          fail(
            "limitation_link_forbidden",
            `${label}.${field}.${locale}: no admite enlaces embebidos; usa doc_url`,
          );
        }
      }
    };
    checkLocalized(entry.summary, "summary");
    checkLocalized(entry.why, "why");
    if (entry.doc_url !== undefined) {
      if (typeof entry.doc_url !== "string" || /\s|[\x00-\x1f\x7f]/.test(entry.doc_url)) {
        fail(
          "limitation_doc_url_invalid",
          `${label}.doc_url exige URL HTTPS estándar sin espacios, saltos de línea ni caracteres de control`,
        );
        continue;
      }
      if (targetsInferencePath(entry.doc_url)) {
        fail("ai_execution_forbidden", `${label}.doc_url no puede apuntar a /v1/credits/inference`);
      }
      const docHost = extractHttpsBaseUrlHost(entry.doc_url);
      if (!docHost) {
        fail(
          "limitation_doc_url_invalid",
          `${label}.doc_url exige URL HTTPS estándar sin userinfo, puerto no estándar, query ni fragment`,
        );
      } else {
        validateDeclaredHost(docHost, `${label}.doc_url`);
      }
    }
  }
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

  // Licencia opcional (p. ej. cumplimiento GPL con identificador SPDX y enlace HTTPS al código fuente)
  if (manifest.license !== undefined) {
    if (!manifest.license || typeof manifest.license !== "object" || Array.isArray(manifest.license)) {
      errors.push({
        code: "license_invalid",
        detail: "license debe ser un objeto con spdx y source_url",
      });
    } else {
      if (
        typeof manifest.license.spdx !== "string" ||
        manifest.license.spdx.length === 0 ||
        manifest.license.spdx.length > 128 ||
        !LICENSE_SPDX_RE.test(manifest.license.spdx)
      ) {
        errors.push({
          code: "license_spdx_invalid",
          detail: `license.spdx inválido: ${JSON.stringify(manifest.license.spdx)}`,
        });
      }
      if (targetsInferencePath(manifest.license.source_url)) {
        errors.push({
          code: "ai_execution_forbidden",
          detail: "license.source_url no puede apuntar a /v1/credits/inference",
        });
      }
      const licenseHost = extractHttpsBaseUrlHost(manifest.license.source_url);
      if (!licenseHost) {
        errors.push({
          code: "license_source_url_invalid",
          detail:
            "license.source_url exige URL HTTPS estándar sin userinfo, puerto no estándar, query ni fragment",
        });
      } else {
        validateDeclaredHost(licenseHost, "license.source_url");
      }
    }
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
  let hasGoogleProvider = false;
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
    if (auth.kind === "mcp_oauth") {
      if (tier === "organization") {
        errors.push({
          code: "organization_mcp_oauth_forbidden",
          detail: `auth '${auth.id}': publisher.tier=organization no puede declarar auth kind=mcp_oauth (reservado a first_party y verified con manifiesto revisado)`,
        });
      }
      if (auth.provider !== undefined) {
        errors.push({
          code: "mcp_oauth_provider_forbidden",
          detail: `auth '${auth.id}' (kind=mcp_oauth) no admite provider fijo; el destino se deriva de servers[].remote_url`,
        });
      }
      if (auth.slots !== undefined) {
        errors.push({
          code: "mcp_oauth_slots_forbidden",
          detail: `auth '${auth.id}' (kind=mcp_oauth) no admite slots`,
        });
      }
      if (auth.audience !== undefined) {
        errors.push({
          code: "mcp_oauth_audience_forbidden",
          detail: `auth '${auth.id}' (kind=mcp_oauth) no admite audience`,
        });
      }
      for (const s of auth.scopes ?? []) {
        if (typeof s !== "string" || s.length === 0 || /\s/.test(s)) {
          errors.push({
            code: "mcp_oauth_scope_invalid",
            detail: `auth '${auth.id}' (kind=mcp_oauth) declara scope inválido con espacios o vacío: ${JSON.stringify(s)}`,
          });
        }
        if (FORBIDDEN_AI_SCOPE_PATTERNS.some((re) => re.test(s))) {
          errors.push({
            code: "ai_execution_forbidden",
            detail: `scope de IA prohibido en auth: ${s}`,
          });
        }
      }
    }
    if (auth.permissions !== undefined) validateAuthPermissions(auth, errors);
    if (auth.kind === "platform_account") {
      if (tier !== "first_party") {
        errors.push({
          code: "platform_account_only_first_party",
          detail: `auth '${auth.id}': auth kind=platform_account está reservado a publisher.tier=first_party`,
        });
      }
      if (typeof auth.provider !== "string" || auth.provider.trim().length === 0) {
        errors.push({
          code: "platform_account_provider_required",
          detail: `auth '${auth.id}' (kind=platform_account) exige provider no vacío`,
        });
      }
      if (typeof auth.account_header !== "string" || !HEADER_NAME_RE.test(auth.account_header)) {
        errors.push({
          code: "platform_account_header_invalid",
          detail: `auth '${auth.id}' (kind=platform_account) exige account_header HTTP válido (p. ej. 'Stripe-Account')`,
        });
      } else if (FORBIDDEN_PLATFORM_ACCOUNT_HEADERS.has(auth.account_header.toLowerCase())) {
        errors.push({
          code: "platform_account_header_forbidden",
          detail: `auth '${auth.id}' (kind=platform_account) no puede usar la cabecera prohibida '${auth.account_header}'`,
        });
      }
      if (auth.slots !== undefined) {
        errors.push({
          code: "platform_account_slots_forbidden",
          detail: `auth '${auth.id}' (kind=platform_account) no admite slots; la llave de plataforma vive exclusivamente en credentials`,
        });
      }
    } else if (auth.account_header !== undefined) {
      errors.push({
        code: "auth_account_header_only_platform_account",
        detail: `auth '${auth.id}': account_header solo está permitido en kind=platform_account`,
      });
    }
    if (auth.provider === "google") {
      hasGoogleProvider = true;
      if (!Array.isArray(auth.scopes) || auth.scopes.length === 0) {
        errors.push({
          code: "google_scope_not_allowed",
          detail: `auth '${auth.id}' (provider=google) exige declarar scopes de la lista cerrada`,
        });
      } else {
        for (const s of auth.scopes) {
          if (!GOOGLE_OAUTH_ALLOWED_SCOPES_SET.has(s)) {
            errors.push({
              code: "google_scope_not_allowed",
              detail: `auth '${auth.id}' (provider=google) declara scope fuera de la lista cerrada: '${s}'`,
            });
          }
        }
      }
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

  if (hasGoogleProvider) {
    for (const host of permHosts) {
      if (!GOOGLE_ALLOWED_HOSTS_SET.has(host)) {
        errors.push({
          code: "google_host_not_allowed",
          detail: `plugin con provider=google solo admite hosts de Google (${GOOGLE_ALLOWED_HOSTS.join(", ")}); recibido: '${host}'`,
        });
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

  // CLI face (genérica: binarios npm fijo o artefacto + broker HTTP local, o binarios locales verificados sin broker con auth kind=none)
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
      } else if (cliAuth.kind !== "oauth2" && cliAuth.kind !== "secret" && cliAuth.kind !== "none") {
        errors.push({
          code: "cli_auth_kind_unsupported",
          detail: `cli '${cliFace.id}' exige auth kind=oauth2, secret o none (recibido: '${cliAuth.kind}')`,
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
      const isGitHttps =
        cliFace.broker !== null &&
        typeof cliFace.broker === "object" &&
        !Array.isArray(cliFace.broker) &&
        cliFace.broker.git_https === true;
      if (isGitHttps) {
        if (bins.length > 0) {
          errors.push({
            code: "cli_git_https_conflict",
            detail: `cli '${cliFace.id}' con broker.git_https=true debe declarar binaries: [] (no enmascara el binario git del sistema)`,
          });
        }
      } else if (
        bins.length === 0 &&
        !(cliFace.broker?.base_url_env !== undefined && cliFace.broker.allowed_path_patterns?.length > 0)
      ) {
        errors.push({
          code: "cli_binaries_required",
          detail: `cli '${cliFace.id}' exige al menos un binario en binaries[], o broker.base_url_env con allowed_path_patterns`,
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

        if (cliAuth?.kind === "none") {
          if (!bin.artifact && !bin.npm) {
            errors.push({
              code: "cli_binary_artifact_required",
              detail: `cli '${cliFace.id}' binary '${bin.name}' con auth kind=none exige artifact verificado por SHA-256 en artifacts[] (o npm con integrity SRI sha512)`,
            });
          } else if (bin.npm && !bin.artifact && bin.npm.integrity === undefined) {
            errors.push({
              code: "cli_npm_integrity_required",
              detail: `cli '${cliFace.id}' binary '${bin.name}' con auth kind=none exige npm.integrity SRI sha512 si usa paquete npm`,
            });
          }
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

      if (cliAuth?.kind === "none") {
        if (cliFace.broker !== undefined) {
          errors.push({
            code: "cli_broker_forbidden",
            detail: `cli '${cliFace.id}' con auth kind=none no puede declarar broker`,
          });
        }
        continue;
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

      const hasBaseUrlEnv = broker.base_url_env !== undefined;
      const hasBaseUrlFlag = broker.base_url_flag !== undefined;
      if (broker.git_https !== undefined && broker.git_https !== true) {
        errors.push({
          code: "cli_git_https_invalid",
          detail: `cli '${cliFace.id}' broker.git_https solo admite true cuando se declara`,
        });
      }
      if (isGitHttps) {
        if (brokerHost && typeof broker.upstream_base_url === "string") {
          try {
            const parsedBrokerUrl = new URL(broker.upstream_base_url);
            if (parsedBrokerUrl.pathname !== "/" && parsedBrokerUrl.pathname !== "") {
              errors.push({
                code: "cli_git_https_url_invalid",
                detail: `cli '${cliFace.id}' broker.upstream_base_url con git_https=true no admite ruta distinta de '/'`,
              });
            }
          } catch {
            // Ya reportado por cli_broker_url_invalid.
          }
        }
        const forbiddenGitFields = [
          ["base_url_env", broker.base_url_env !== undefined],
          ["base_url_flag", broker.base_url_flag !== undefined],
          ["token_env", broker.token_env !== undefined],
          ["blocked_subcommands", broker.blocked_subcommands !== undefined],
          ["account_discovery", broker.account_discovery !== undefined],
          ["isolated_config_env", broker.isolated_config_env !== undefined],
          ["allowed_path_patterns", broker.allowed_path_patterns !== undefined],
        ].filter(([, present]) => present);
        if (forbiddenGitFields.length > 0) {
          errors.push({
            code: "cli_git_https_conflict",
            detail: `cli '${cliFace.id}' broker con git_https=true no admite ${forbiddenGitFields.map(([k]) => k).join(", ")}`,
          });
        }
      } else {
        if (hasBaseUrlEnv && hasBaseUrlFlag) {
          errors.push({
            code: "cli_base_url_conflict",
            detail: `cli '${cliFace.id}' broker no puede declarar base_url_env y base_url_flag a la vez`,
          });
        } else if (!hasBaseUrlEnv && !hasBaseUrlFlag) {
          errors.push({
            code: "cli_base_url_required",
            detail: `cli '${cliFace.id}' broker exige exactamente uno de base_url_env o base_url_flag`,
          });
        }
        if (
          hasBaseUrlFlag &&
          (typeof broker.base_url_flag !== "string" || !CLI_BASE_URL_FLAG_RE.test(broker.base_url_flag))
        ) {
          errors.push({
            code: "cli_base_url_flag_invalid",
            detail: `cli '${cliFace.id}' broker.base_url_flag debe tener formato --<flag> sin espacios ni '=' (recibido: ${JSON.stringify(broker.base_url_flag)})`,
          });
        }
        if (typeof broker.token_env !== "string" || broker.token_env.length === 0) {
          errors.push({
            code: "cli_token_env_required",
            detail: `cli '${cliFace.id}' broker exige token_env cuando git_https no está activo`,
          });
        }
      }

      for (const [envField, envVal] of [
        ["base_url_env", broker.base_url_env],
        ["token_env", broker.token_env],
        ["account_discovery.env", broker.account_discovery?.env],
      ]) {
        if (typeof envVal === "string" && isForbiddenCliInjectEnvVar(envVal)) {
          errors.push({
            code: "cli_forbidden_env_var",
            detail: `cli '${cliFace.id}' ${envField} no puede usar la variable de entorno reservada '${envVal}'`,
          });
        }
      }

      for (const envVal of broker.strip_env ?? []) {
        if (typeof envVal === "string" && isForbiddenCliStripEnvVar(envVal)) {
          errors.push({
            code: "cli_forbidden_env_var",
            detail: `cli '${cliFace.id}' strip_env no puede incluir la variable de entorno reservada '${envVal}'`,
          });
        }
      }

      for (const envVal of broker.isolated_config_env ?? []) {
        if (typeof envVal === "string" && isForbiddenCliInjectEnvVar(envVal)) {
          errors.push({
            code: "cli_forbidden_env_var",
            detail: `cli '${cliFace.id}' isolated_config_env no puede incluir la variable de entorno reservada '${envVal}'`,
          });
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

      if (broker.auth_basic_username !== undefined) {
        if (
          typeof broker.auth_basic_username !== "string" ||
          !CLI_AUTH_BASIC_USERNAME_RE.test(broker.auth_basic_username)
        ) {
          errors.push({
            code: "cli_auth_basic_username_invalid",
            detail: `cli '${cliFace.id}' broker.auth_basic_username solo admite [A-Za-z0-9._-] de 1 a 64 caracteres (sin ':' ni controles)`,
          });
        }
        if (broker.auth_prefix !== undefined) {
          errors.push({
            code: "cli_auth_scheme_conflict",
            detail: `cli '${cliFace.id}' broker no puede declarar auth_basic_username y auth_prefix a la vez`,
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

      for (const pat of broker.allowed_path_patterns ?? []) {
        validateBrokerRegex(pat, `cli '${cliFace.id}' allowed_path_patterns`, errors, {
          requireAnchors: true,
        });
      }

      for (const pat of broker.denied_path_patterns ?? []) {
        validateBrokerRegex(pat, `cli '${cliFace.id}' denied_path_patterns`, errors);
      }

      for (const rule of broker.confirm_destructive ?? []) {
        validateBrokerRegex(rule?.path_pattern, `cli '${cliFace.id}' confirm_destructive.path_pattern`, errors);
      }

      if (broker.approval_policy !== undefined) {
        validateCliApprovalPolicy(broker.approval_policy, cliFace.id, tier, errors);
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
    if (conn.prerequisite !== undefined) {
      const pre = conn.prerequisite;
      if (!pre || typeof pre !== "object" || Array.isArray(pre)) {
        errors.push({
          code: "connection_prerequisite_invalid",
          detail: `connection '${conn.id}' prerequisite debe ser un objeto`,
        });
      } else {
        const allowedKeys = new Set(["summary", "copy_value", "guide_url"]);
        for (const key of Object.keys(pre)) {
          if (!allowedKeys.has(key)) {
            errors.push({
              code: "connection_prerequisite_invalid",
              detail: `connection '${conn.id}' prerequisite contiene campo desconocido '${key}'`,
            });
          }
        }
        const summary = pre.summary;
        if (!summary || typeof summary !== "object" || Array.isArray(summary)) {
          errors.push({
            code: "connection_prerequisite_invalid",
            detail: `connection '${conn.id}' prerequisite.summary es obligatorio`,
          });
        } else {
          for (const lang of ["es", "en"]) {
            const val = summary[lang];
            if (lang === "es" && (typeof val !== "string" || val.trim().length === 0)) {
              errors.push({
                code: "connection_prerequisite_invalid",
                detail: `connection '${conn.id}' prerequisite.summary.es es obligatorio`,
              });
            } else if (val !== undefined) {
              if (
                typeof val !== "string" ||
                val.length === 0 ||
                val.length > 240 ||
                /[\r\n\u0000-\u001f\u007f]/.test(val)
              ) {
                errors.push({
                  code: "connection_prerequisite_invalid",
                  detail: `connection '${conn.id}' prerequisite.summary.${lang} debe ser texto plano de una sola línea (<=240)`,
                });
              }
            }
          }
        }
        if (pre.copy_value !== undefined) {
          if (typeof pre.copy_value !== "string" || !/^[\x21-\x7E]{1,256}$/.test(pre.copy_value)) {
            errors.push({
              code: "connection_prerequisite_copy_value_invalid",
              detail: `connection '${conn.id}' prerequisite.copy_value debe ser ASCII imprimible sin espacios (1..256)`,
            });
          }
        }
        if (pre.guide_url !== undefined) {
          const guide = pre.guide_url;
          if (!guide || typeof guide !== "object" || Array.isArray(guide)) {
            errors.push({
              code: "connection_prerequisite_guide_url_invalid",
              detail: `connection '${conn.id}' prerequisite.guide_url debe ser objeto localizado { es, en? }`,
            });
          } else {
            for (const lang of ["es", "en"]) {
              const urlVal = guide[lang];
              if (lang === "es" && typeof urlVal !== "string") {
                errors.push({
                  code: "connection_prerequisite_guide_url_invalid",
                  detail: `connection '${conn.id}' prerequisite.guide_url.es es obligatorio`,
                });
                continue;
              }
              if (urlVal === undefined) continue;
              const host = extractHttpsHost(urlVal);
              if (
                typeof urlVal !== "string" ||
                urlVal.length > 512 ||
                /[\s\u0000-\u001f\u007f]/.test(urlVal) ||
                !host ||
                IPV4_RE.test(host) ||
                host.includes(":")
              ) {
                errors.push({
                  code: "connection_prerequisite_guide_url_invalid",
                  detail: `connection '${conn.id}' prerequisite.guide_url.${lang} debe ser HTTPS público válido sin IP ni credenciales`,
                });
              }
            }
          }
        }
      }
    }
  }

  // Servers
  const serverMap = new Map();
  const permEffects = new Set(manifest.permissions?.effects ?? []);
  const mcpOAuthRemoteUrls = new Map();
  for (const srv of manifest.servers ?? []) {
    if (serverMap.has(srv.id)) {
      errors.push({ code: "server_id_duplicate", detail: `server.id duplicado: ${srv.id}` });
    }
    serverMap.set(srv.id, srv);
    const srvAuthIds = typeof srv.auth === "string" ? [srv.auth] : Array.isArray(srv.auth) ? srv.auth : [];
    for (const authId of srvAuthIds) {
      const authEntry = authMap.get(authId);
      if (authEntry?.kind !== "mcp_oauth") continue;
      if (srv.runtime !== "remote_mcp") {
        errors.push({
          code: "mcp_oauth_only_remote_mcp",
          detail: `server '${srv.id}' con runtime='${srv.runtime}' no puede usar auth kind=mcp_oauth ('${authId}')`,
        });
        continue;
      }
      const remoteHost = extractHttpsBaseUrlHost(srv.remote_url);
      if (!remoteHost) {
        errors.push({
          code: "mcp_oauth_remote_url_invalid",
          detail: `server '${srv.id}' con auth kind=mcp_oauth exige remote_url HTTPS estándar sin userinfo, query, fragment ni puerto no estándar`,
        });
        continue;
      }
      if (DANIL_INTERNAL_HOST_RE.test(remoteHost)) {
        errors.push({
          code: "mcp_oauth_danil_host_forbidden",
          detail: `server '${srv.id}' con auth kind=mcp_oauth no puede apuntar a un host interno de Danil ('${remoteHost}')`,
        });
      }
      let canonicalRemoteUrl = "";
      try {
        const parsed = new URL(srv.remote_url);
        const path = parsed.pathname.length > 1 ? parsed.pathname.replace(/\/+$/, "") : parsed.pathname;
        canonicalRemoteUrl = `${parsed.origin}${path}`;
      } catch {
        canonicalRemoteUrl = "";
      }
      if (canonicalRemoteUrl) {
        const prev = mcpOAuthRemoteUrls.get(authId);
        if (prev && prev !== canonicalRemoteUrl) {
          errors.push({
            code: "mcp_oauth_remote_url_ambiguous",
            detail: `auth '${authId}' (kind=mcp_oauth) no puede enlazarse a múltiples remote_url distintas ('${prev}' y '${canonicalRemoteUrl}')`,
          });
        } else {
          mcpOAuthRemoteUrls.set(authId, canonicalRemoteUrl);
        }
      }
    }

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

    const seenPaymentToolNames = new Set();
    if (srv.payment_tools !== undefined) {
      if (srv.runtime !== "remote_mcp") {
        errors.push({
          code: "remote_mcp_payment_tools_only_remote_mcp",
          detail: `server '${srv.id}': payment_tools solo está permitido en runtime=remote_mcp`,
        });
      }
      if (!Array.isArray(srv.payment_tools) || srv.payment_tools.length > 64) {
        errors.push({
          code: "remote_mcp_payment_tools_invalid",
          detail: `server '${srv.id}': payment_tools debe ser un arreglo de hasta 64 herramientas`,
        });
      } else {
        for (const item of srv.payment_tools) {
          if (!item || typeof item !== "object" || Array.isArray(item)) {
            errors.push({
              code: "remote_mcp_payment_tools_invalid",
              detail: `server '${srv.id}': entrada inválida en payment_tools`,
            });
            continue;
          }
          if (typeof item.name !== "string" || !REMOTE_MCP_TOOL_NAME_RE.test(item.name)) {
            errors.push({
              code: "remote_mcp_payment_tools_invalid",
              detail: `server '${srv.id}': payment_tools[].name inválido: ${JSON.stringify(item.name)}`,
            });
          } else if (seenPaymentToolNames.has(item.name)) {
            errors.push({
              code: "remote_mcp_payment_tool_duplicate",
              detail: `server '${srv.id}': payment_tools repite '${item.name}'`,
            });
          } else {
            seenPaymentToolNames.add(item.name);
          }
          if (
            typeof item.action !== "string" ||
            item.action.length === 0 ||
            item.action.length > 120 ||
            /[\x00-\x1f\x7f]/.test(item.action)
          ) {
            errors.push({
              code: "remote_mcp_payment_tools_invalid",
              detail: `server '${srv.id}': payment_tools[].action inválido para '${item.name}'`,
            });
          }
        }
        if (srv.payment_tools.length > 0 && !permEffects.has("payment")) {
          errors.push({
            code: "tool_effect_not_in_permissions",
            detail: `server '${srv.id}' declara payment_tools y exige 'payment' en permissions.effects`,
          });
        }
      }
    }

    if (srv.org_rate_limit !== undefined && srv.runtime !== "http_template") {
      errors.push({
        code: "org_rate_limit_runtime_forbidden",
        detail: `server '${srv.id}': org_rate_limit solo está permitido en runtime=http_template`,
      });
    }
    if (srv.destructive_tools !== undefined) {
      if (srv.runtime !== "remote_mcp") {
        errors.push({
          code: "remote_mcp_destructive_tools_only_remote_mcp",
          detail: `server '${srv.id}': destructive_tools solo está permitido en runtime=remote_mcp`,
        });
      }
      if (!Array.isArray(srv.destructive_tools) || srv.destructive_tools.length > 64) {
        errors.push({
          code: "remote_mcp_destructive_tools_invalid",
          detail: `server '${srv.id}': destructive_tools debe ser un arreglo de hasta 64 herramientas`,
        });
      } else {
        const seenDestructiveTools = new Set();
        for (const item of srv.destructive_tools) {
          if (!item || typeof item !== "object" || Array.isArray(item)) {
            errors.push({
              code: "remote_mcp_destructive_tools_invalid",
              detail: `server '${srv.id}': entrada inválida en destructive_tools`,
            });
            continue;
          }
          if (typeof item.name !== "string" || !REMOTE_MCP_TOOL_NAME_RE.test(item.name)) {
            errors.push({
              code: "remote_mcp_destructive_tools_invalid",
              detail: `server '${srv.id}': destructive_tools[].name inválido: ${JSON.stringify(item.name)}`,
            });
          } else if (seenDestructiveTools.has(item.name)) {
            errors.push({
              code: "remote_mcp_destructive_tool_duplicate",
              detail: `server '${srv.id}': destructive_tools repite '${item.name}'`,
            });
          } else if (seenPaymentToolNames.has(item.name)) {
            errors.push({
              code: "remote_mcp_tool_classification_conflict",
              detail: `server '${srv.id}': '${item.name}' no puede declararse a la vez en payment_tools y destructive_tools`,
            });
          } else {
            seenDestructiveTools.add(item.name);
          }
          if (
            typeof item.action !== "string" ||
            item.action.length === 0 ||
            item.action.length > 120 ||
            /[\x00-\x1f\x7f]/.test(item.action)
          ) {
            errors.push({
              code: "remote_mcp_destructive_tools_invalid",
              detail: `server '${srv.id}': destructive_tools[].action inválido para '${item.name}'`,
            });
          }
        }
        if (srv.destructive_tools.length > 0 && !permEffects.has("destructive")) {
          errors.push({
            code: "tool_effect_not_in_permissions",
            detail: `server '${srv.id}' declara destructive_tools y exige 'destructive' en permissions.effects`,
          });
        }
      }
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

  for (const auth of manifest.auth ?? []) {
    if (auth.kind === "mcp_oauth" && !mcpOAuthRemoteUrls.has(auth.id)) {
      errors.push({
        code: "mcp_oauth_remote_mcp_server_required",
        detail: `auth '${auth.id}' (kind=mcp_oauth) exige al menos un server con runtime=remote_mcp y remote_url válida que la referencie`,
      });
    }
  }

  // Tools
  const toolMap = new Map();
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

    if (tool.http_template !== undefined) {
      const tpl = tool.http_template;
      if (!tpl || typeof tpl !== "object" || Array.isArray(tpl)) {
        errors.push({
          code: "http_template_invalid",
          detail: `http_template de '${tool.name}' debe ser un objeto`,
        });
      } else {
        const hasFixedFields =
          tpl.method !== undefined ||
          tpl.path_template !== undefined ||
          tpl.query_template !== undefined ||
          tpl.body_template !== undefined ||
          tpl.allowed_param_headers !== undefined;
        const hasGenericFields =
          tpl.allowed_methods !== undefined ||
          tpl.path_prefix !== undefined ||
          tpl.denied_path_prefixes !== undefined ||
          tpl.denied_path_patterns !== undefined ||
          tpl.allowed_path_patterns !== undefined ||
          tpl.denied_body_keys !== undefined ||
          tpl.derive_class_from_method !== undefined ||
          tpl.payment_routes !== undefined;

        if (targetsInferencePath(tpl.base_url, tpl.path_template, tpl.path_prefix)) {
          errors.push({
            code: "ai_execution_forbidden",
            detail: `http_template de '${tool.name}' apunta a /v1/credits/inference`,
          });
        }

        if (hasFixedFields && hasGenericFields) {
          errors.push({
            code: "http_template_mode_conflict",
            detail: `http_template de '${tool.name}' no puede mezclar modo plantilla fija (method/path_template) con modo API genérica (allowed_methods/path_prefix/denied_path_*/allowed_path_patterns/denied_body_keys)`,
          });
        } else if (!hasFixedFields && !hasGenericFields) {
          errors.push({
            code: "http_template_mode_missing",
            detail: `http_template de '${tool.name}' debe declarar modo plantilla fija (method + path_template) o modo API genérica (allowed_methods + path_prefix)`,
          });
        }

        if (tpl.auth_mode === "none" && tpl.auth_slot !== undefined) {
          errors.push({
            code: "http_template_auth_slot_conflict",
            detail: `http_template de '${tool.name}' no puede declarar auth_slot con auth_mode='none'`,
          });
        }

        if (hasGenericFields) {
          if (tier !== "first_party" && tier !== "verified") {
            errors.push({
              code: "organization_generic_http_api_forbidden",
              detail: `tool '${tool.name}': modo API genérica en http_template solo está permitido en publisher.tier=first_party o verified`,
            });
          }

          const host = extractHttpsBaseUrlHost(tpl.base_url);
          if (!host) {
            errors.push({
              code: "tool_url_invalid",
              detail: `http_template.base_url inválido en '${tool.name}' (exige HTTPS estándar sin userinfo, puerto no estándar, query ni fragment)`,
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

          const methodsValid =
            Array.isArray(tpl.allowed_methods) &&
            tpl.allowed_methods.length > 0 &&
            tpl.allowed_methods.every(
              (m) => typeof m === "string" && HTTP_TEMPLATE_ALLOWED_METHODS_SET.has(m),
            ) &&
            new Set(tpl.allowed_methods).size === tpl.allowed_methods.length;
          if (!methodsValid) {
            errors.push({
              code: "http_template_allowed_methods_invalid",
              detail: `http_template.allowed_methods de '${tool.name}' debe ser un arreglo no vacío y único de ${HTTP_TEMPLATE_ALLOWED_METHODS.join("|")}`,
            });
          }

          if (!isValidGenericPathPrefix(tpl.path_prefix)) {
            errors.push({
              code: "http_template_path_prefix_invalid",
              detail: `http_template.path_prefix inválido en '${tool.name}': debe iniciar con '/' sin '..', '.', '//', '?', '#', '@', ';', '\\\\', '%3b', '%25', espacios ni caracteres de control`,
            });
          }

          if (
            tpl.derive_class_from_method !== undefined &&
            typeof tpl.derive_class_from_method !== "boolean"
          ) {
            errors.push({
              code: "http_template_derive_class_invalid",
              detail: `http_template.derive_class_from_method de '${tool.name}' debe ser booleano`,
            });
          }

          const hasPaymentRoutes =
            Array.isArray(tpl.payment_routes) && tpl.payment_routes.length > 0;

          if (tpl.payment_routes !== undefined) {
            if (tpl.derive_class_from_method !== true) {
              errors.push({
                code: "http_template_payment_routes_requires_derive_class",
                detail: `tool '${tool.name}': payment_routes exige derive_class_from_method=true`,
              });
            }
            if (!Array.isArray(tpl.payment_routes) || tpl.payment_routes.length > 64) {
              errors.push({
                code: "http_template_payment_routes_invalid",
                detail: `http_template.payment_routes de '${tool.name}' debe ser un arreglo de hasta 64 reglas`,
              });
            } else {
              const allowedMethodSet = new Set(
                Array.isArray(tpl.allowed_methods) ? tpl.allowed_methods : [],
              );
              const seenPaymentRoutes = new Set();
              for (const route of tpl.payment_routes) {
                if (!route || typeof route !== "object" || Array.isArray(route)) {
                  errors.push({
                    code: "http_template_payment_routes_invalid",
                    detail: `http_template.payment_routes de '${tool.name}' contiene entrada inválida`,
                  });
                  continue;
                }
                if (typeof route.method !== "string" || !PAYMENT_ROUTE_METHODS.has(route.method)) {
                  errors.push({
                    code: "http_template_payment_route_method_invalid",
                    detail: `tool '${tool.name}': payment_routes solo admite POST|PUT|PATCH|DELETE (recibido: ${JSON.stringify(route.method)})`,
                  });
                } else if (allowedMethodSet.size > 0 && !allowedMethodSet.has(route.method)) {
                  errors.push({
                    code: "http_template_payment_route_method_not_allowed",
                    detail: `tool '${tool.name}': payment_routes declara método '${route.method}' fuera de allowed_methods`,
                  });
                }
                validateSafeRegex(
                  route.path_pattern,
                  `tool '${tool.name}' http_template.payment_routes.path_pattern`,
                  errors,
                  {
                    invalidCode: "http_template_payment_route_pattern_invalid",
                    unsafeCode: "http_template_payment_route_pattern_unsafe",
                  },
                );
                if (typeof route.method === "string" && typeof route.path_pattern === "string") {
                  const routeKey = `${route.method} ${route.path_pattern}`;
                  if (seenPaymentRoutes.has(routeKey)) {
                    errors.push({
                      code: "http_template_payment_route_duplicate",
                      detail: `tool '${tool.name}': payment_routes repite '${routeKey}'`,
                    });
                  } else {
                    seenPaymentRoutes.add(routeKey);
                  }
                }
              }
            }
          }

          if (tpl.derive_class_from_method === true) {
            if (hasPaymentRoutes) {
              if (
                tool.class !== "payment" ||
                tool.axes?.effect !== "payment" ||
                tool.axes?.governance !== "approval"
              ) {
                errors.push({
                  code: "http_template_payment_routes_requires_approval",
                  detail: `tool '${tool.name}': payment_routes exige class='payment', axes.effect='payment' y axes.governance='approval'`,
                });
              }
            } else if (Array.isArray(tpl.allowed_methods) && tpl.allowed_methods.includes("DELETE")) {
              if (
                tool.class !== "destructive" ||
                tool.axes?.effect !== "destructive" ||
                tool.axes?.governance !== "approval"
              ) {
                errors.push({
                  code: "http_template_delete_requires_destructive_approval",
                  detail: `tool '${tool.name}': allowed_methods incluye DELETE y exige class='destructive', axes.effect='destructive' y axes.governance='approval'`,
                });
              }
            } else if (
              Array.isArray(tpl.allowed_methods) &&
              tpl.allowed_methods.some((m) => m !== "GET") &&
              tool.class === "read"
            ) {
              errors.push({
                code: "http_template_derive_class_ceiling_mismatch",
                detail: `tool '${tool.name}': derive_class_from_method con métodos mutantes no puede declarar class='read'`,
              });
            }

            if (Array.isArray(tpl.allowed_methods)) {
              if (tpl.allowed_methods.includes("GET") && !permEffects.has("read")) {
                errors.push({
                  code: "tool_effect_not_in_permissions",
                  detail: `tool '${tool.name}' deriva effect 'read' (GET) y exige 'read' en permissions.effects`,
                });
              }
              if (tpl.allowed_methods.some((m) => m !== "GET") && !permEffects.has("write")) {
                errors.push({
                  code: "tool_effect_not_in_permissions",
                  detail: `tool '${tool.name}' deriva effect 'write' y exige 'write' en permissions.effects`,
                });
              }
              if (hasPaymentRoutes && !permEffects.has("payment")) {
                errors.push({
                  code: "tool_effect_not_in_permissions",
                  detail: `tool '${tool.name}' deriva effect 'payment' y exige 'payment' en permissions.effects`,
                });
              }
            }
          } else if (Array.isArray(tpl.allowed_methods) && tpl.allowed_methods.includes("DELETE")) {
            if (
              tool.class !== "destructive" ||
              tool.axes?.effect !== "destructive" ||
              tool.axes?.governance !== "approval"
            ) {
              errors.push({
                code: "http_template_delete_requires_destructive_approval",
                detail: `tool '${tool.name}': allowed_methods incluye DELETE y exige class='destructive', axes.effect='destructive' y axes.governance='approval'`,
              });
            }
          }

          if (tpl.denied_path_prefixes !== undefined) {
            if (!Array.isArray(tpl.denied_path_prefixes) || tpl.denied_path_prefixes.length > 64) {
              errors.push({
                code: "http_template_denied_path_prefix_invalid",
                detail: `http_template.denied_path_prefixes de '${tool.name}' debe ser un arreglo de hasta 64 prefijos`,
              });
            } else {
              const seenPrefixes = new Set();
              for (const prefix of tpl.denied_path_prefixes) {
                if (!isValidDeniedPathPrefix(prefix) || seenPrefixes.has(prefix)) {
                  errors.push({
                    code: "http_template_denied_path_prefix_invalid",
                    detail: `http_template.denied_path_prefixes de '${tool.name}' contiene prefijo inválido o duplicado: ${JSON.stringify(prefix)}`,
                  });
                } else {
                  seenPrefixes.add(prefix);
                }
              }
            }
          }

          if (tpl.denied_path_patterns !== undefined) {
            if (!Array.isArray(tpl.denied_path_patterns) || tpl.denied_path_patterns.length > 32) {
              errors.push({
                code: "http_template_denied_path_pattern_invalid",
                detail: `http_template.denied_path_patterns de '${tool.name}' debe ser un arreglo de hasta 32 expresiones regulares`,
              });
            } else {
              const seenPatterns = new Set();
              for (const pat of tpl.denied_path_patterns) {
                if (typeof pat === "string" && seenPatterns.has(pat)) {
                  errors.push({
                    code: "http_template_denied_path_pattern_invalid",
                    detail: `http_template.denied_path_patterns de '${tool.name}' repite patrón: '${pat}'`,
                  });
                } else {
                  if (typeof pat === "string") seenPatterns.add(pat);
                  validateSafeRegex(
                    pat,
                    `tool '${tool.name}' http_template.denied_path_patterns`,
                    errors,
                    {
                      invalidCode: "http_template_denied_path_pattern_invalid",
                      unsafeCode: "http_template_denied_path_pattern_unsafe",
                    },
                  );
                }
              }
            }
          }

          if (tpl.allowed_path_patterns !== undefined) {
            const patterns = tpl.allowed_path_patterns;
            if (
              !Array.isArray(patterns) ||
              patterns.length === 0 ||
              patterns.length > 64 ||
              new Set(patterns).size !== patterns.length
            ) {
              errors.push({
                code: "http_template_allowed_path_pattern_invalid",
                detail: `http_template.allowed_path_patterns de '${tool.name}' debe ser un arreglo de 1 a 64 expresiones regulares sin repetidos`,
              });
            } else {
              for (const pat of patterns) {
                validateSafeRegex(pat, `tool '${tool.name}' http_template.allowed_path_patterns`, errors, {
                  invalidCode: "http_template_allowed_path_pattern_invalid",
                  unsafeCode: "http_template_allowed_path_pattern_unsafe",
                  requireAnchors: true,
                });
              }
            }
          }

          if (tpl.denied_body_keys !== undefined) {
            const keys = tpl.denied_body_keys;
            if (
              !Array.isArray(keys) ||
              keys.length === 0 ||
              keys.length > 16 ||
              new Set(keys).size !== keys.length ||
              !keys.every((k) => typeof k === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(k))
            ) {
              errors.push({
                code: "http_template_denied_body_key_invalid",
                detail: `http_template.denied_body_keys de '${tool.name}' debe ser un arreglo de 1 a 16 claves sin repetidos`,
              });
            }
          }
        } else if (tpl.base_url) {
          const host = extractHttpsHost(tpl.base_url);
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

        if (tpl.body_encoding !== undefined) {
          if (tpl.body_encoding !== "json" && tpl.body_encoding !== "form_urlencoded") {
            errors.push({
              code: "http_template_body_encoding_invalid",
              detail: `http_template.body_encoding de '${tool.name}' debe ser 'json' o 'form_urlencoded'`,
            });
          } else if (tpl.body_encoding === "form_urlencoded") {
            const getOnly = hasGenericFields
              ? Array.isArray(tpl.allowed_methods) &&
                tpl.allowed_methods.length > 0 &&
                tpl.allowed_methods.every((m) => m === "GET")
              : tpl.method === "GET";
            if (getOnly) {
              errors.push({
                code: "http_template_body_encoding_method_invalid",
                detail: `http_template.body_encoding='form_urlencoded' en '${tool.name}' no se admite en herramientas solo GET`,
              });
            }
          }
        }

        const configKeys = collectConfigPlaceholders(tpl);
        if (configKeys.size > 0) {
          const forbiddenInputKeys = new Set(["config"]);
          for (const k of configKeys) {
            forbiddenInputKeys.add(k);
            forbiddenInputKeys.add(`config.${k}`);
          }
          for (const inputKey of collectInputSchemaKeys(tool.input_schema)) {
            const lower = inputKey.toLowerCase();
            if (lower.startsWith("config.") || forbiddenInputKeys.has(lower)) {
              errors.push({
                code: "tool_config_binding_in_input_schema",
                detail: `tool '${tool.name}' no puede exponer '${inputKey}' en input_schema porque proviene de config de instalación`,
              });
            }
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

    if (tool.general_purpose !== undefined && typeof tool.general_purpose !== "boolean") {
      errors.push({
        code: "tool_general_purpose_invalid",
        detail: `tool '${tool.name}': general_purpose debe ser booleano`,
      });
    }

    const danger = isDangerTool(tool);

    if (tool.general_purpose === true && !danger) {
      errors.push({
        code: "tool_general_purpose_requires_danger",
        detail: `tool '${tool.name}' declara general_purpose=true y debe declararse como peligro (class='destructive'|'payment' o axes.governance='approval')`,
      });
    }

    if ((hasDeleteVerb(tool.name) || hasDeleteVerb(tool.remote_tool)) && !danger) {
      errors.push({
        code: "tool_danger_downgrade_forbidden",
        detail: `tool '${tool.name}' contiene un verbo de borrado en nombre o remote_tool y no puede declararse como '${tool.class}' sin axes.governance='approval'`,
      });
    }

    if (tool.approval !== undefined) {
      if (!danger) {
        errors.push({
          code: "tool_approval_requires_danger",
          detail: `tool '${tool.name}': el bloque approval solo se admite en herramientas de peligro`,
        });
      }
      const ap = tool.approval;
      if (!ap || typeof ap !== "object" || Array.isArray(ap)) {
        errors.push({
          code: "tool_approval_invalid",
          detail: `tool '${tool.name}': approval debe ser un objeto`,
        });
      } else {
        for (const k of Object.keys(ap)) {
          if (!APPROVAL_ALLOWED_KEYS.has(k)) {
            errors.push({
              code: "tool_approval_invalid",
              detail: `tool '${tool.name}': propiedad desconocida en approval: '${k}'`,
            });
          }
        }
        if (typeof ap.kind !== "string" || !APPROVAL_KINDS_SET.has(ap.kind)) {
          errors.push({
            code: "tool_approval_kind_invalid",
            detail: `tool '${tool.name}': approval.kind debe pertenecer a ${APPROVAL_KINDS.join("|")}`,
          });
        }
        validateApprovalLocalizedField(ap.title, `tool '${tool.name}' approval.title`, errors);
        if (ap.where !== undefined) {
          validateApprovalLocalizedField(ap.where, `tool '${tool.name}' approval.where`, errors);
        }
        if (ap.loses !== undefined) {
          validateApprovalLocalizedField(ap.loses, `tool '${tool.name}' approval.loses`, errors);
        }
        if (ap.object !== undefined) {
          if (!ap.object || typeof ap.object !== "object" || Array.isArray(ap.object)) {
            errors.push({
              code: "tool_approval_object_invalid",
              detail: `tool '${tool.name}': approval.object debe ser un objeto { type, id_from }`,
            });
          } else {
            const objKeys = Object.keys(ap.object);
            if (objKeys.some((k) => k !== "type" && k !== "id_from")) {
              errors.push({
                code: "tool_approval_object_invalid",
                detail: `tool '${tool.name}': approval.object solo admite type e id_from`,
              });
            }
            if (typeof ap.object.type !== "string" || !APPROVAL_OBJECT_TYPE_RE.test(ap.object.type)) {
              errors.push({
                code: "tool_approval_object_invalid",
                detail: `tool '${tool.name}': approval.object.type inválido`,
              });
            }
            if (typeof ap.object.id_from !== "string" || !APPROVAL_ARG_PATH_RE.test(ap.object.id_from)) {
              errors.push({
                code: "tool_approval_object_invalid",
                detail: `tool '${tool.name}': approval.object.id_from debe tener formato 'arguments.<campo>'`,
              });
            }
          }
        }
      }
    } else if (danger && (tier === "first_party" || tier === "verified")) {
      errors.push({
        code: "tool_approval_required",
        detail: `tool '${tool.name}': toda herramienta de peligro en publisher.tier=${tier} debe declarar bloque approval`,
      });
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

  validateNotifications(manifest, { id, tier, errors });
  validateLimitations(manifest, { tier, errors, validateDeclaredHost });

  return { ok: errors.length === 0, errors };
}

function isSafeRuntimeGenericPath(rawPath) {
  if (typeof rawPath !== "string" || rawPath.length === 0 || rawPath.length > 2048) return null;
  if (!rawPath.startsWith("/")) return null;
  if (/[\x00-\x1f\x7f\s?#\\@;]/.test(rawPath)) return null;
  if (rawPath.includes("//") || rawPath.includes("..")) return null;
  const rawSegments = rawPath.split("/");
  if (rawSegments.some((s) => s === "." || s === ".." || s.startsWith(".") || s.endsWith("."))) {
    return null;
  }
  let decoded = rawPath;
  if (rawPath.includes("%")) {
    if (/%25|%2f|%5c|%2e|%3b|%3f|%23|%40|%20|%0[0-9a-f]|%1[0-9a-f]|%7f/i.test(rawPath)) return null;
    try {
      decoded = decodeURIComponent(rawPath);
    } catch {
      return null;
    }
    if (/[\x00-\x1f\x7f\s?#\\@;]/.test(decoded)) return null;
    if (decoded.includes("//") || decoded.includes("..")) return null;
    const decSegments = decoded.split("/");
    if (decSegments.some((s) => s === "." || s === ".." || s.startsWith(".") || s.endsWith("."))) {
      return null;
    }
  }
  return { raw: rawPath, decoded, lower: decoded.toLowerCase() };
}

function matchesPrefixPath(candidate, prefix) {
  if (candidate === prefix) return true;
  const boundary = prefix.endsWith("/") ? prefix : `${prefix}/`;
  return candidate.startsWith(boundary);
}

/**
 * Deriva la clase efectiva en tiempo de ejecución para una herramienta en modo API genérica
 * (`http_template` con `allowed_methods`, `path_prefix` y opcionalmente `derive_class_from_method` + `payment_routes`).
 * Falla cerrado ante métodos no permitidos, path traversal/doble codificación y rutas denegadas.
 */
export function deriveGenericApiCallClass(httpTemplate, { method, path }) {
  if (!httpTemplate || typeof httpTemplate !== "object" || !Array.isArray(httpTemplate.allowed_methods)) {
    return { ok: false, code: "http_template_invalid" };
  }
  if (typeof method !== "string" || !httpTemplate.allowed_methods.includes(method)) {
    return { ok: false, code: "method_not_allowed" };
  }
  const normalized = isSafeRuntimeGenericPath(path);
  if (!normalized) {
    return { ok: false, code: "path_invalid" };
  }
  const prefix = httpTemplate.path_prefix;
  if (
    typeof prefix !== "string" ||
    !normalized.raw.startsWith(prefix) ||
    !normalized.decoded.startsWith(prefix)
  ) {
    return { ok: false, code: "path_outside_prefix" };
  }

  for (const denied of httpTemplate.denied_path_prefixes ?? []) {
    if (
      matchesPrefixPath(normalized.raw, denied) ||
      matchesPrefixPath(normalized.decoded, denied) ||
      matchesPrefixPath(normalized.lower, denied.toLowerCase())
    ) {
      return { ok: false, code: "path_denied" };
    }
  }

  for (const pat of httpTemplate.denied_path_patterns ?? []) {
    const re = new RegExp(pat);
    if (re.test(normalized.raw) || re.test(normalized.decoded) || re.test(normalized.lower)) {
      return { ok: false, code: "path_denied" };
    }
  }

  if (
    httpTemplate.allowed_path_patterns !== undefined &&
    !httpTemplate.allowed_path_patterns.some((pat) => new RegExp(`^(?:${pat})$`, "i").test(normalized.decoded))
  ) {
    return { ok: false, code: "path_denied" };
  }

  if (httpTemplate.derive_class_from_method !== true) {
    return { ok: true, class: null, matched_payment_route: null };
  }

  if (method === "GET") {
    return { ok: true, class: "read", matched_payment_route: null };
  }

  for (const route of httpTemplate.payment_routes ?? []) {
    if (route.method !== method) continue;
    const re = new RegExp(route.path_pattern);
    if (re.test(normalized.raw) || re.test(normalized.decoded) || re.test(normalized.lower)) {
      return { ok: true, class: "payment", matched_payment_route: route };
    }
  }

  return { ok: true, class: "write", matched_payment_route: null };
}

/**
 * Clasifica una herramienta expuesta por un servidor `remote_mcp` según `serverSpec.payment_tools`.
 * - Si el nombre está en `payment_tools`: `class = "payment"`, `governance = "approval"`, `action` declarada.
 * - Si no está en `payment_tools`: `class = "write"`, `governance = "free"`.
 * Nota: la comprobación de deriva `tools_sha256` (`409 remote_mcp_tools_drifted` / `needs_review`)
 * precede siempre a esta clasificación para reclasificar antes de exponer herramientas nuevas.
 */
export function classifyRemoteMcpTool(serverSpec, remoteToolName) {
  if (!serverSpec || typeof serverSpec !== "object" || serverSpec.runtime !== "remote_mcp") {
    return { ok: false, code: "remote_mcp_server_invalid" };
  }
  if (typeof remoteToolName !== "string" || !REMOTE_MCP_TOOL_NAME_RE.test(remoteToolName)) {
    return { ok: false, code: "remote_mcp_tool_invalid" };
  }
  const match = (serverSpec.payment_tools ?? []).find((entry) => entry?.name === remoteToolName);
  if (match) {
    return { ok: true, class: "payment", governance: "approval", action: match.action };
  }
  return { ok: true, class: "write", governance: "free", action: null };
}
