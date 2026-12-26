export const isPlainObject = (
  value: unknown,
): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isIdentifier = (key: string): boolean => /^[A-Za-z_$][\w$]*$/.test(key);

const STRING_ESCAPES: Record<string, string> = {
  '\\': '\\\\',
  "'": "\\'",
  '\n': '\\n',
  '\r': '\\r',
  '\u2028': '\\u2028',
  '\u2029': '\\u2029',
};

const escapeString = (value: string): string =>
  value.replace(
    /[\\'\n\r\u2028\u2029]/g,
    (char) => STRING_ESCAPES[char] ?? char,
  );

/**
 * Serialises a JSON-compatible value as a TypeScript expression, for writing
 * config files such as `oxfmt.config.ts` and `oxlint.config.ts`.
 */
export const serializeTsValue = (
  value: unknown,
  indentLevel: number,
): string => {
  const indent = '  '.repeat(indentLevel);
  const nested = '  '.repeat(indentLevel + 1);

  if (value === null) {
    return 'null';
  }

  if (typeof value === 'boolean' || typeof value === 'number') {
    return String(value);
  }

  if (typeof value === 'string') {
    return `'${escapeString(value)}'`;
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return '[]';
    }

    return `[\n${value
      .map((item) => `${nested}${serializeTsValue(item, indentLevel + 1)},`)
      .join('\n')}\n${indent}]`;
  }

  if (isPlainObject(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) {
      return '{}';
    }

    return `{\n${entries
      .map(([key, nestedValue]) => {
        const serializedKey = isIdentifier(key)
          ? key
          : serializeTsValue(key, 0);
        return `${nested}${serializedKey}: ${serializeTsValue(nestedValue, indentLevel + 1)},`;
      })
      .join('\n')}\n${indent}}`;
  }

  return 'undefined';
};
