// Copia de platform/billing-v2/lib/schema-subset.mjs (0b84e69) con tres palabras más.
// Validador del subconjunto de JSON Schema que usa este contrato, sin dependencias.
// Sirve para que las pruebas comprueben que esquemas y ejemplos dicen lo mismo. Los
// servicios usan una biblioteca mantenida (ajv, jsonschema) con los mismos archivos.
//
// Palabras admitidas: type, properties, required, additionalProperties (bool), enum,
// const, pattern, minimum, maximum, minLength, maxLength, items, minItems, maxItems,
// $ref (local y relativo a otro archivo), oneOf y, solo en esta copia, uniqueItems,
// minProperties, maxProperties, propertyNames, if/then/else y not, que usa el esquema de gobierno de workspace de danil-harness
// (compat/). `format` es solo anotación: cada
// formato del contrato lleva su `pattern`. Una palabra fuera de la lista falla, para
// que nadie escriba un esquema que este validador ignoraría en silencio.

import { readFileSync } from 'node:fs';

const KNOWN = new Set([
  '$schema', '$id', '$comment', '$defs', 'title', 'description', 'format', 'examples',
  'type', 'properties', 'required', 'additionalProperties', 'enum', 'const', 'pattern',
  'minimum', 'maximum', 'minLength', 'maxLength', 'items', 'minItems', 'maxItems', 'minProperties', 'maxProperties', 'propertyNames', '$ref', 'oneOf',
  'uniqueItems', 'if', 'then', 'else', 'not',
]);

const cache = new Map();
function loadDoc(url) {
  const key = url.href;
  if (!cache.has(key)) cache.set(key, JSON.parse(readFileSync(url, 'utf8')));
  return cache.get(key);
}

function pointer(doc, frag) {
  if (!frag) return doc;
  return frag.replace(/^\//, '').split('/').reduce((at, k) => {
    const v = at?.[k.replace(/~1/g, '/').replace(/~0/g, '~')];
    if (v === undefined) throw new Error(`$ref sin destino: #${frag}`);
    return v;
  }, doc);
}

const canonical = (v) => (v !== null && typeof v === 'object'
  ? (Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`)
  : JSON.stringify(v));

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);

/**
 * Valida `value` contra `schema` (dentro del documento `docUrl`). `strict` trata como
 * `additionalProperties: false` a todo objeto con `properties` (modo productor: un
 * ejemplo no puede traer campos que el esquema no nombra). Devuelve errores `{path, msg}`.
 */
export function validate(docUrl, schema, value, { strict = false } = {}, path = '$') {
  const errors = [];
  const err = (msg, p = path) => errors.push({ path: p, msg });
  for (const k of Object.keys(schema)) if (!KNOWN.has(k)) throw new Error(`palabra de esquema no admitida: ${k}`);
  if (schema.$ref) {
    const [file, frag] = schema.$ref.split('#');
    const url = file ? new URL(file, docUrl) : docUrl;
    return validate(url, pointer(loadDoc(url), frag), value, { strict }, path);
  }
  if (schema.oneOf) {
    const ok = schema.oneOf.filter((s) => validate(docUrl, s, value, { strict }, path).length === 0).length;
    if (ok !== 1) err(`oneOf: ${ok} alternativas válidas`);
    return errors;
  }
  if (schema.not && validate(docUrl, schema.not, value, { strict }, path).length === 0) err('not: el valor no puede validar');
  if (schema.if) {
    const branch = validate(docUrl, schema.if, value, { strict: false }, path).length === 0 ? schema.then : schema.else;
    if (branch) errors.push(...validate(docUrl, branch, value, { strict }, path));
  }
  if ('const' in schema && JSON.stringify(schema.const) !== JSON.stringify(value)) err(`const ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.some((e) => JSON.stringify(e) === JSON.stringify(value))) err(`enum: ${JSON.stringify(value)}`);
  if (schema.type) {
    const types = [schema.type].flat();
    const t = typeOf(value);
    if (!types.includes(t) && !(t === 'integer' && types.includes('number'))) {
      err(`type ${types.join('|')}, no ${t}`);
      return errors;
    }
  }
  if (typeof value === 'string') {
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) err(`pattern ${schema.pattern}`);
    if (schema.minLength !== undefined && [...value].length < schema.minLength) err('minLength');
    if (schema.maxLength !== undefined && [...value].length > schema.maxLength) err('maxLength');
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) err('minimum');
    if (schema.maximum !== undefined && value > schema.maximum) err('maximum');
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) err('minItems');
    if (schema.maxItems !== undefined && value.length > schema.maxItems) err('maxItems');
    if (schema.uniqueItems === true && new Set(value.map(canonical)).size !== value.length) err('uniqueItems');
    if (schema.items) value.forEach((v, i) => errors.push(...validate(docUrl, schema.items, v, { strict }, `${path}[${i}]`)));
  }
  if (typeOf(value) === 'object') {
    for (const k of schema.required ?? []) if (!(k in value)) err(`falta ${k}`, `${path}.${k}`);
    const count = Object.keys(value).length;
    if (schema.minProperties !== undefined && count < schema.minProperties) err('minProperties');
    if (schema.maxProperties !== undefined && count > schema.maxProperties) err('maxProperties');
    if (schema.propertyNames) for (const k of Object.keys(value)) errors.push(...validate(docUrl, schema.propertyNames, k, { strict }, `${path}.${k}`));
    const props = schema.properties ?? {};
    for (const [k, v] of Object.entries(value)) {
      if (props[k]) errors.push(...validate(docUrl, props[k], v, { strict }, `${path}.${k}`));
      else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        errors.push(...validate(docUrl, schema.additionalProperties, v, { strict }, `${path}.${k}`));
      }
      else if (schema.additionalProperties === false || (strict && schema.properties)) err(`campo no contratado ${k}`, `${path}.${k}`);
    }
  }
  return errors;
}

/** Valida contra un `archivo#/puntero` relativo a `baseUrl`. */
export function validateRef(baseUrl, ref, value, opts) {
  return validate(baseUrl, { $ref: ref }, value, opts);
}
