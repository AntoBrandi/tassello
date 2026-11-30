// The Fleet widget's columns: a field of a topic's messages, one a line as the
// Plot's series (/battery_state.percentage Battery), read from each robot's
// latest message.

// The value at a field's path (percentage, twist.twist.linear.x, effort[2],
// status[0].values[1].value) of a message as JSON; undefined if missing
export function fieldValue(message: unknown, field: string): unknown {
  let value: unknown = message;
  for (const step of field.match(/[^.[\]]+|\[\d+\]/g) ?? []) {
    if (value === null || typeof value !== 'object') {
      return undefined;
    }
    const key = step.startsWith('[') ? Number(step.slice(1, -1)) : step;
    value = (value as Record<string | number, unknown>)[key];
  }
  return value;
}

// As a cell shows it: numbers with 3 significant digits after the point at
// most, texts and lists shortened
export function formatValue(value: unknown): string {
  if (value === undefined || value === null) {
    return '–';
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return String(value);
    }
    return Number.isInteger(value) ? String(value) : String(Number(value.toPrecision(Math.max(3, Math.ceil(Math.log10(Math.abs(value) + 1)) + 2))));
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return text.length > 40 ? `${text.slice(0, 39)}…` : text;
}
