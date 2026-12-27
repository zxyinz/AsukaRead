type Schema = Record<string, unknown>;

function ObjectValue(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function MatchesType(type: unknown, value: unknown): boolean {
  switch (type) {
    case 'null':
      return value === null;
    case 'object':
      return ObjectValue(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'boolean':
      return typeof value === 'boolean';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isSafeInteger(value);
    default:
      return false;
  }
}

/** 根据工具声明检查参数和返回值。 */
export function ValidateSchema(schema: Schema, value: unknown, path: string = 'value'): string[] {
  const errors: string[] = [];
  const alternatives = schema['anyOf'];
  const has_no_match =
    Array.isArray(alternatives) &&
    !alternatives.some(
      (option) => ObjectValue(option) && ValidateSchema(option, value, path).length === 0,
    );
  if (has_no_match) {
    errors.push(`${path} does not match an allowed schema.`);
    return errors;
  }
  const choices = schema['enum'];
  const is_disallowed =
    Array.isArray(choices) &&
    !choices.some((option) => JSON.stringify(option) === JSON.stringify(value));
  if (is_disallowed) {
    errors.push(`${path} must be one of the allowed values.`);
  }
  const type = schema['type'];
  const has_valid_type =
    type === undefined ||
    (Array.isArray(type)
      ? type.some((item) => MatchesType(item, value))
      : MatchesType(type, value));
  if (!has_valid_type) {
    errors.push(`${path} must be ${Array.isArray(type) ? type.join(' or ') : String(type)}.`);
    return errors;
  }
  if (ObjectValue(value)) {
    const properties = ObjectValue(schema['properties']) ? schema['properties'] : {};
    for (const name of Array.isArray(schema['required']) ? schema['required'] : []) {
      if (typeof name === 'string' && !Object.hasOwn(value, name)) {
        errors.push(`${path}.${name} is required.`);
      }
    }
    for (const [name, child] of Object.entries(value)) {
      if (Object.hasOwn(properties, name) && ObjectValue(properties[name])) {
        errors.push(...ValidateSchema(properties[name], child, `${path}.${name}`));
      } else if (!Object.hasOwn(properties, name) && schema['additionalProperties'] === false) {
        errors.push(`${path}.${name} is not allowed.`);
      } else if (!Object.hasOwn(properties, name) && ObjectValue(schema['additionalProperties'])) {
        errors.push(...ValidateSchema(schema['additionalProperties'], child, `${path}.${name}`));
      }
    }
  }
  if (Array.isArray(value)) {
    if (typeof schema['minItems'] === 'number' && value.length < schema['minItems']) {
      errors.push(`${path} has too few items.`);
    }
    if (typeof schema['maxItems'] === 'number' && value.length > schema['maxItems']) {
      errors.push(`${path} has too many items.`);
    }
    const items = schema['items'];
    if (ObjectValue(items)) {
      value.forEach((child, index) =>
        errors.push(...ValidateSchema(items, child, `${path}[${index}]`)),
      );
    }
  }
  if (typeof value === 'string') {
    if (typeof schema['minLength'] === 'number' && value.length < schema['minLength']) {
      errors.push(`${path} is too short.`);
    }
    if (typeof schema['maxLength'] === 'number' && value.length > schema['maxLength']) {
      errors.push(`${path} is too long.`);
    }
    if (typeof schema['pattern'] === 'string') {
      let pattern: RegExp;
      try {
        pattern = new RegExp(schema['pattern'], 'u');
      } catch {
        errors.push(`${path} has an invalid schema pattern.`);
        return errors;
      }
      if (!pattern.test(value)) {
        errors.push(`${path} does not match its pattern.`);
      }
    }
  }
  if (typeof value === 'number') {
    if (typeof schema['minimum'] === 'number' && value < schema['minimum']) {
      errors.push(`${path} is below its minimum.`);
    }
    if (typeof schema['maximum'] === 'number' && value > schema['maximum']) {
      errors.push(`${path} is above its maximum.`);
    }
  }
  return errors;
}
