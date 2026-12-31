/** Turns serial output into plot lines. DOM-free. */
export const PLOT_ROWS = 200;
export const PLOT_SERIES = 4;

/**
 * Reads finished lines such as "12,30", "12 30" or "Light:12 Temp:30".
 * Returns [{ name, values }] where values holds null for rows without that series.
 */
export function parsePlot(serial) {
  const rows = [];
  for (const line of serial.split('\n').slice(0, -1)) {
    const row = new Map();
    const fields = line.replace(/:\s+/g, ':').split(/[\s,]+/).filter(Boolean);
    fields.forEach((field, index) => {
      const split = field.lastIndexOf(':');
      const value = field.slice(split + 1);
      if (/^[-+]?(\d+\.?\d*|\.\d+)$/.test(value)) row.set(split > 0 ? field.slice(0, split) : String(index + 1), Number(value));
    });
    if (row.size) rows.push(row);
  }
  const recent = rows.slice(-PLOT_ROWS);
  const names = [...new Set(recent.flatMap((row) => [...row.keys()]))].slice(0, PLOT_SERIES);
  return names.map((name) => ({ name, values: recent.map((row) => row.get(name) ?? null) }));
}
