export const pct = (x: number, digits = 0) => `${(x * 100).toFixed(digits)} %`;
export const num = (x: number) => new Intl.NumberFormat('es-ES').format(x);
export const secs = (ms: number | null | undefined) => (ms == null ? '—' : `${(ms / 1000).toFixed(1)} s`);

export function dateTime(d: string | Date) {
  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(d));
}
export function dateOnly(d: string | Date) {
  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' }).format(new Date(d));
}
export function ago(d: string | Date) {
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
  if (s < 60) return rtf.format(-s, 'second');
  if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
  return rtf.format(-Math.round(s / 86400), 'day');
}

export const RESULT_LABEL: Record<string, string> = { win: 'Victoria', loss: 'Derrota', draw: 'Empate', abandon: 'Abandono', solo: 'Solitario' };
export const RESULT_COLOR: Record<string, string> = { win: 'text-emerald-400', loss: 'text-rose-400', draw: 'text-amber-300', abandon: 'text-slate-500', solo: 'text-sky-300' };

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}
