// Reglas normativas de referencia de Base Danil v1 (`platform/base-danil-v1`).
// En fase 1 los ejes obligatorios son `effect` y `purpose` (con prefijo del plugin).
// Los demás ejes se adoptan progresivamente sin cambiar la estructura.

export const AXES_VERSION = 1;

export const ACTOR_VALUES = Object.freeze(["task_agent", "channel_agent", "person"]);
export const EFFECT_VALUES = Object.freeze([
  "read",
  "write",
  "external_send",
  "payment",
  "destructive",
  "admin",
]);
export const DATA_VALUES = Object.freeze(["contacts_personal", "org", "files", "none"]);
export const RUNS_IN_VALUES = Object.freeze(["danil_cloud", "org_vm", "local", "third_party"]);
export const DATA_AT_VALUES = Object.freeze(["danil_cloud", "org_vm", "local", "third_party"]);
export const GOVERNANCE_VALUES = Object.freeze(["free", "notify", "approval"]);
export const PRIMITIVE_VALUES = Object.freeze([
  "tasks",
  "channels",
  "memory",
  "automations",
  "extensions",
  "org",
  "compute",
  "none",
]);

export const SURFACE_TO_ACTOR = Object.freeze({
  session: "person",
  engine: "task_agent",
  agent_run: "channel_agent",
});

export const ACTOR_TO_SURFACE = Object.freeze({
  person: "session",
  task_agent: "engine",
  channel_agent: "agent_run",
});

const SENSITIVE_APPROVAL_EFFECTS = new Set(["payment", "destructive", "admin"]);
const PURPOSE_PATTERN = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*:[a-z][a-z0-9_.-]{0,63}$/;
const COST_PATTERN = /^(?:none|meter:[a-z][a-z0-9_.-]{0,63})$/;

export function deriveRunsIn(runtime, publisherTier = "organization") {
  switch (runtime) {
    case "http_template":
    case "remote_mcp":
      return "third_party";
    case "worker":
    case "danil_api":
      return "danil_cloud";
    case "service":
      return publisherTier === "first_party" ? "danil_cloud" : "third_party";
    case "local_stdio":
      return "local";
    default:
      return null;
  }
}

export function validateToolAxes(axes, context = {}) {
  const { pluginId, toolClass, runtime, publisherTier = "organization" } = context;
  const errors = [];

  if (!axes || typeof axes !== "object" || Array.isArray(axes)) {
    return { ok: false, errors: [{ code: "axes_invalid_object", detail: "axes debe ser un objeto" }] };
  }

  if ("runs_in" in axes) {
    errors.push({
      code: "runs_in_forbidden_in_manifest",
      detail: "runs_in no se declara en el manifiesto; se deriva del runtime",
    });
  }

  if (typeof axes.effect !== "string" || !EFFECT_VALUES.includes(axes.effect)) {
    errors.push({
      code: "effect_invalid",
      detail: `effect debe pertenecer a ${EFFECT_VALUES.join("|")}`,
    });
  }

  if (typeof axes.purpose !== "string" || axes.purpose.length > 160 || !PURPOSE_PATTERN.test(axes.purpose)) {
    errors.push({
      code: "purpose_invalid_format",
      detail: "purpose debe tener el formato <prefijo>:<accion> (<= 160 chars)",
    });
  } else if (typeof pluginId === "string" && pluginId.length > 0) {
    if (!axes.purpose.startsWith(`${pluginId}:`)) {
      errors.push({
        code: "purpose_prefix_mismatch",
        detail: `purpose debe empezar con '${pluginId}:'`,
      });
    }
  }

  if (typeof toolClass === "string" && typeof axes.effect === "string") {
    if (axes.effect === "payment" && toolClass !== "payment") {
      errors.push({
        code: "effect_class_mismatch",
        detail: "effect=payment exige class=payment",
      });
    }
    if (toolClass === "payment" && axes.effect !== "payment") {
      errors.push({
        code: "effect_class_mismatch",
        detail: "class=payment exige effect=payment",
      });
    }
    if (axes.effect === "destructive" && toolClass !== "destructive") {
      errors.push({
        code: "effect_class_mismatch",
        detail: "effect=destructive exige class=destructive",
      });
    }
    if (toolClass === "destructive" && axes.effect !== "destructive") {
      errors.push({
        code: "effect_class_mismatch",
        detail: "class=destructive exige effect=destructive",
      });
    }
    if (axes.effect === "read" && toolClass !== "read") {
      errors.push({
        code: "effect_class_mismatch",
        detail: "effect=read exige class=read",
      });
    }
    if (toolClass === "read" && axes.effect !== "read") {
      errors.push({
        code: "effect_class_mismatch",
        detail: "class=read exige effect=read",
      });
    }
  }

  if ("actor" in axes) {
    if (
      !Array.isArray(axes.actor) ||
      axes.actor.length === 0 ||
      new Set(axes.actor).size !== axes.actor.length ||
      !axes.actor.every((v) => ACTOR_VALUES.includes(v))
    ) {
      errors.push({ code: "actor_invalid", detail: "actor inválido o duplicado" });
    }
  }

  if ("data" in axes) {
    if (
      !Array.isArray(axes.data) ||
      axes.data.length === 0 ||
      new Set(axes.data).size !== axes.data.length ||
      !axes.data.every((v) => DATA_VALUES.includes(v))
    ) {
      errors.push({ code: "data_invalid", detail: "data inválido o duplicado" });
    }
  }

  if ("data_at" in axes && !DATA_AT_VALUES.includes(axes.data_at)) {
    errors.push({ code: "data_at_invalid", detail: "data_at inválido" });
  }

  if ("governance" in axes) {
    if (!GOVERNANCE_VALUES.includes(axes.governance)) {
      errors.push({ code: "governance_invalid", detail: "governance inválido" });
    } else if (
      SENSITIVE_APPROVAL_EFFECTS.has(axes.effect) &&
      axes.governance !== "approval"
    ) {
      errors.push({
        code: "governance_below_minimum",
        detail: `effect=${axes.effect} exige al menos governance=approval`,
      });
    }
  }

  if ("cost" in axes && (typeof axes.cost !== "string" || !COST_PATTERN.test(axes.cost))) {
    errors.push({ code: "cost_invalid", detail: "cost debe ser 'none' o 'meter:<id>'" });
  }

  if ("primitive" in axes) {
    if (!PRIMITIVE_VALUES.includes(axes.primitive)) {
      errors.push({ code: "primitive_invalid", detail: "primitive inválido" });
    } else if (axes.primitive !== "none" && publisherTier !== "first_party") {
      errors.push({
        code: "primitive_reserved_first_party",
        detail: "solo extensiones first_party pueden declarar primitive distinto de 'none'",
      });
    }
  }

  const allowedKeys = new Set([
    "actor",
    "effect",
    "data",
    "data_at",
    "governance",
    "cost",
    "primitive",
    "purpose",
  ]);
  for (const key of Object.keys(axes)) {
    if (key !== "runs_in" && !allowedKeys.has(key)) {
      errors.push({ code: "axes_unknown_key", detail: `eje desconocido: ${key}` });
    }
  }

  const runsIn = runtime ? deriveRunsIn(runtime, publisherTier) : null;
  if (runtime && !runsIn) {
    errors.push({ code: "runtime_unknown", detail: `runtime desconocido: ${runtime}` });
  }

  return {
    ok: errors.length === 0,
    errors,
    derived: runsIn ? { runs_in: runsIn } : {},
  };
}
