import { DIAS_CORTO, formatDay, parse, weekdayMon } from '../dates';
import type { ControlFijo, ControlSettings } from './types';

/** "16 dic" */
export const dshort = formatDay;

/** "mié 16 dic" */
export const dlong = (s: string) => `${DIAS_CORTO[weekdayMon(s)].toLowerCase()} ${formatDay(s)}`;

/** "16 dic 2026" */
export const dfull = (s: string) => `${formatDay(s)} ${parse(s).y}`;

/** Cantidad corta para las fichas: 908 → "908", 2729 → "2.7k", 12000 → "12k". Sin signo. */
export function short(n: number) {
  const r = Math.round(Math.abs(n));
  if (r < 1000) return String(r);
  const k = r / 1000;
  return `${k >= 10 ? Math.round(k) : Math.round(k * 10) / 10}k`;
}

/** Cuándo se repite un fijo, en palabras. */
export function schedTxt(f: ControlFijo, set: ControlSettings): string {
  let t = '';
  if (f.frec === 'pago') t = `Cada pago (días ${set.diasPago.join(' y ')})`;
  else if (f.frec === 'dias') t = `Día ${(f.dias || []).join(' y ')} de cada mes`;
  else if (f.frec === 'cada') t = `Cada ${f.cada} días${f.ancla ? ` desde el ${dfull(f.ancla)}` : ''}`;
  else if (f.frec === 'anual') t = f.fecha ? `Cada año, ${dshort(f.fecha)}` : 'Cada año';
  else if (f.frec === 'unica') t = f.fecha ? `Una vez, ${dfull(f.fecha)}` : 'Una vez';
  if (f.desde) t += ` · desde ${dshort(f.desde)}`;
  if (f.hasta) t += ` · hasta ${dshort(f.hasta)}`;
  return t;
}
