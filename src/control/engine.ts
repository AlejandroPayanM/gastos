/**
 * Motor de cálculo del control de quincenas. Sin React ni almacenamiento: se prueba con
 * scripts/test-control.ts.
 *
 * Idea: cada quincena empieza el día de pago y termina el día antes del siguiente pago.
 *   RESTA = (saldo o recibo) + ingresos extra − fijos − extras − ahorro
 *   DIARIO = días de la quincena × gasto diario
 *   SOBRA = RESTA − DIARIO   (se acumula con la quincena anterior si así se pide)
 */
import { addDays, daysBetween, daysInMonth, isValidDate, pad, parse, shiftWeekend, ymd } from '../dates';
import type { BloqueCalc, ControlBloque, ControlData, ControlFijo, ControlFrec, ControlItem, ControlSettings, ControlTipo } from './types';

/* ------------------------------------------------------------------ */
/* Fechas                                                              */
/* ------------------------------------------------------------------ */

const maxD = (a: string, b: string) => (a > b ? a : b);
const minD = (a: string, b: string) => (a < b ? a : b);
const mi = (y: number, m: number) => y * 12 + (m - 1);
const ym = (i: number) => ({ y: Math.floor(i / 12), m: (i % 12) + 1 });

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/* ------------------------------------------------------------------ */
/* Ajustes                                                             */
/* ------------------------------------------------------------------ */

export const DEFAULTS: ControlSettings = { diario: 200, recibo: 10000, diasPago: [15, 30], finSemana: 'viernes', arrastrar: true };

/** Completa y limpia los ajustes (acepta lo que venga de un respaldo viejo o incompleto). */
export function cfg(s?: Partial<ControlSettings> | null): ControlSettings {
  const o = { ...DEFAULTS, ...(s || {}) } as ControlSettings;
  let dias = Array.isArray(o.diasPago) ? o.diasPago.map(Number).filter((n) => n >= 1 && n <= 31) : [];
  if (!dias.length) dias = DEFAULTS.diasPago.slice();
  return {
    diario: Number(o.diario) || 0,
    recibo: Number(o.recibo) || 0,
    diasPago: dias,
    finSemana: o.finSemana === 'viernes' ? 'viernes' : 'ninguno',
    arrastrar: !!o.arrastrar,
  };
}

/* ------------------------------------------------------------------ */
/* Días de pago y límites de cada quincena                             */
/* ------------------------------------------------------------------ */

function payday(set: ControlSettings, y: number, m: number, d: number) {
  const s = ymd(y, m, Math.min(d, daysInMonth(y, m)));
  return set.finSemana === 'viernes' ? shiftWeekend(s, 'viernes') : s;
}

/** Días de pago (ya movidos si caen en fin de semana) entre dos fechas, ambas incluidas. */
export function paydays(settings: Partial<ControlSettings>, a: string, b: string) {
  const set = cfg(settings);
  const A = parse(a);
  const B = parse(b);
  const out: string[] = [];
  for (let i = mi(A.y, A.m) - 1; i <= mi(B.y, B.m) + 1; i++) {
    const q = ym(i);
    for (const d of set.diasPago) {
      const s = payday(set, q.y, q.m, d);
      if (s >= a && s <= b) out.push(s);
    }
  }
  return Array.from(new Set(out)).sort();
}

export const nextPayday = (settings: Partial<ControlSettings>, s: string) => paydays(settings, addDays(s, 1), addDays(s, 70))[0];

/** Último día de la quincena que empieza en `inicio`: el día antes del siguiente pago. */
export const blockFin = (settings: Partial<ControlSettings>, inicio: string) => addDays(nextPayday(settings, inicio), -1);

/* ------------------------------------------------------------------ */
/* Fijos y pagos programados                                           */
/* ------------------------------------------------------------------ */

/** Fechas en que cae un fijo entre `a` y `b`. */
export function occurrences(f: Pick<ControlFijo, 'frec' | 'dias' | 'cada' | 'ancla' | 'fecha' | 'desde' | 'hasta'>, a: string, b: string, settings: Partial<ControlSettings>): string[] {
  const set = cfg(settings);
  let lo = a;
  let hi = b;
  if (f.desde) lo = maxD(lo, f.desde);
  if (f.hasta) hi = minD(hi, f.hasta);
  if (lo > hi) return [];
  const out: string[] = [];
  switch (f.frec) {
    case 'pago':
      return paydays(set, lo, hi);
    case 'dias': {
      const A = parse(lo);
      const B = parse(hi);
      for (let i = mi(A.y, A.m); i <= mi(B.y, B.m); i++) {
        const q = ym(i);
        for (const d of f.dias || []) {
          const s = ymd(q.y, q.m, Math.min(d, daysInMonth(q.y, q.m)));
          if (s >= lo && s <= hi) out.push(s);
        }
      }
      return Array.from(new Set(out)).sort();
    }
    case 'cada': {
      const n = Math.max(1, Math.trunc(Number(f.cada)) || 14);
      if (!f.ancla) return [];
      let s = f.ancla;
      if (s < lo) s = addDays(s, Math.ceil(daysBetween(s, lo) / n) * n);
      for (; s <= hi; s = addDays(s, n)) out.push(s);
      return out;
    }
    case 'anual': {
      if (!f.fecha) return [];
      const p = parse(f.fecha);
      const A = parse(lo);
      const B = parse(hi);
      for (let y = A.y; y <= B.y; y++) {
        const s = ymd(y, p.m, Math.min(p.d, daysInMonth(y, p.m)));
        if (s >= lo && s <= hi) out.push(s);
      }
      return out;
    }
    case 'unica':
      return f.fecha && f.fecha >= lo && f.fecha <= hi ? [f.fecha] : [];
    default:
      return [];
  }
}

export const sortItems = (items: ControlItem[]) => items.sort((x, y) => (x.fecha < y.fecha ? -1 : x.fecha > y.fecha ? 1 : 0));

export function itemFrom(f: ControlFijo, fecha: string): ControlItem {
  return { id: uid(), fecha, nombre: f.nombre, monto: f.monto, tipo: f.tipo || 'gasto', fijoId: f.id, pagado: false };
}

/** Los movimientos que le tocan a un rango de fechas según los fijos. */
export function genItems(fijos: ControlFijo[], a: string, b: string, settings: Partial<ControlSettings>) {
  const out: ControlItem[] = [];
  for (const f of fijos || []) {
    if (f.activo === false) continue;
    for (const d of occurrences(f, a, b, settings)) out.push(itemFrom(f, d));
  }
  return sortItems(out);
}

/**
 * Pone al día las quincenas que aún no pasan cuando se crea, cambia, apaga o borra un fijo.
 * Lo ya pagado y lo que ya pasó no se toca. Modifica `st` y devuelve los ids de las quincenas tocadas.
 */
export function syncFijo(st: ControlData, nf: ControlFijo | null, old: ControlFijo | null, hoy: string): string[] {
  const set = cfg(st.settings);
  const changed = new Set<string>();
  const targets = (st.bloques || []).filter((b) => b.fin >= hoy);
  const fid = (nf || old)!.id;
  const sig = (f: ControlFijo) => JSON.stringify([f.frec, f.dias || null, f.cada || null, f.ancla || null, f.fecha || null, f.desde || null, f.hasta || null]);
  const removeFuture = () => {
    for (const b of targets) {
      const n = b.items.length;
      b.items = b.items.filter((it) => !(it.fijoId === fid && !it.pagado && it.fecha >= hoy));
      if (b.items.length !== n) changed.add(b.id);
    }
  };
  const addMissing = (f: ControlFijo) => {
    for (const b of targets) {
      const lo = maxD(b.inicio, hoy);
      for (const d of occurrences(f, lo, b.fin, set)) {
        if (!b.items.some((it) => it.fijoId === fid && it.fecha === d)) {
          b.items.push(itemFrom(f, d));
          changed.add(b.id);
        }
      }
      sortItems(b.items);
    }
  };
  if (!nf || nf.activo === false) removeFuture();
  else if (!old || old.activo === false || sig(old) !== sig(nf)) {
    removeFuture();
    addMissing(nf);
  } else {
    for (const b of targets) {
      for (const it of b.items) {
        if (it.fijoId === fid && !it.pagado && it.fecha >= hoy && (it.nombre !== nf.nombre || it.monto !== nf.monto || it.tipo !== nf.tipo)) {
          it.nombre = nf.nombre;
          it.monto = nf.monto;
          it.tipo = nf.tipo;
          changed.add(b.id);
        }
      }
    }
  }
  return Array.from(changed);
}

/** Agrega a una quincena los fijos que le falten (sin duplicar). Modifica `b` y devuelve cuántos agregó. */
export function fillBlock(st: ControlData, b: ControlBloque): number {
  const set = cfg(st.settings);
  let n = 0;
  for (const f of st.fijos || []) {
    if (f.activo === false) continue;
    for (const d of occurrences(f, b.inicio, b.fin, set)) {
      if (!b.items.some((it) => it.fijoId === f.id && it.fecha === d)) {
        b.items.push(itemFrom(f, d));
        n++;
      }
    }
  }
  sortItems(b.items);
  return n;
}

/** Equivalente mensual de los fijos que se repiten y no tienen fecha de término. */
export function mensual(fijos: ControlFijo[], settings: Partial<ControlSettings>) {
  const set = cfg(settings);
  const r: Record<ControlTipo, number> = { gasto: 0, ahorro: 0, ingreso: 0 };
  for (const f of fijos || []) {
    if (f.activo === false || f.frec === 'unica' || f.hasta) continue;
    let k = 0;
    if (f.frec === 'pago') k = set.diasPago.length;
    else if (f.frec === 'dias') k = (f.dias || []).length;
    else if (f.frec === 'cada') k = 30.4375 / Math.max(1, Math.trunc(Number(f.cada)) || 14);
    else if (f.frec === 'anual') k = 1 / 12;
    r[f.tipo || 'gasto'] += (Number(f.monto) || 0) * k;
  }
  return r;
}

/* ------------------------------------------------------------------ */
/* Cálculo de una quincena                                             */
/* ------------------------------------------------------------------ */

const C = (x: unknown) => Math.round((Number(x) || 0) * 100); // pesos -> centavos
const P = (c: number) => c / 100; // centavos -> pesos

/**
 * Calcula una quincena. `prevAcumC` es lo acumulado de la anterior, en centavos.
 * El diario real (`gastado`) solo cuenta cuando la quincena ya terminó (`hoy` >= fin).
 */
export function calcBlock(b: ControlBloque, settings: Partial<ControlSettings>, prevAcumC: number, hoy: string): BloqueCalc {
  const set = cfg(settings);
  const fin = b.fin || blockFin(set, b.inicio);
  const dias = b.tipoBase === 'saldo' ? daysBetween(b.inicio, fin) : daysBetween(b.inicio, fin) + 1;
  let ing = 0;
  let fij = 0;
  let ext = 0;
  let aho = 0;
  let info = 0;
  let pag = 0;
  let pend = 0;
  let rec = 0;
  for (const it of b.items || []) {
    const c = C(it.monto);
    if (it.noRestar) {
      info += c;
      continue;
    }
    if (it.tipo === 'ingreso') {
      ing += c;
      if (!it.pagado) rec += c;
      continue;
    }
    if (it.tipo === 'ahorro') aho += c;
    else if (it.fijoId) fij += c;
    else ext += c;
    if (it.pagado) pag += c;
    else pend += c;
  }
  const base = C(b.base);
  const resta = base + ing - fij - ext - aho;
  const tasa = C(b.tasa != null ? b.tasa : set.diario);
  const plan = tasa * dias;
  const cerrable = hoy >= fin;
  const real = cerrable && b.gastado != null;
  const usado = real ? C(b.gastado) : plan;
  const sobra = resta - usado;
  const acum = sobra + (set.arrastrar ? prevAcumC : 0);
  return {
    id: b.id,
    inicio: b.inicio,
    fin,
    dias,
    tipoBase: b.tipoBase,
    base: P(base),
    ingresos: P(ing),
    fijos: P(fij),
    extras: P(ext),
    ahorro: P(aho),
    info: P(info),
    resta: P(resta),
    tasa: P(tasa),
    plan: P(plan),
    real,
    usado: P(usado),
    sobra: P(sobra),
    previo: set.arrastrar ? P(prevAcumC) : 0,
    acum: P(acum),
    pagado: P(pag),
    porPagar: P(pend),
    porRecibir: P(rec),
    cerrable,
    _acum: acum,
  };
}

const byInicio = (a: { inicio: string }, b: { inicio: string }) => (a.inicio < b.inicio ? -1 : a.inicio > b.inicio ? 1 : 0);

/** Calcula todas las quincenas en orden, encadenando el acumulado. */
export function calcAll(st: ControlData, hoy: string) {
  const set = cfg(st.settings);
  const blocks = (st.bloques || []).slice().sort(byInicio);
  let acum = 0;
  const list: BloqueCalc[] = [];
  const map: Record<string, BloqueCalc> = {};
  for (const b of blocks) {
    const c = calcBlock(b, set, acum, hoy);
    acum = c._acum;
    list.push(c);
    map[b.id] = c;
  }
  return { list, map };
}

/* ------------------------------------------------------------------ */
/* Utilidades de quincenas                                             */
/* ------------------------------------------------------------------ */

/** La quincena a la que pertenece una fecha (o null). */
export function blockForDate(st: ControlData, fecha: string): ControlBloque | null {
  return (st.bloques || []).find((b) => fecha >= b.inicio && fecha <= (b.fin || blockFin(st.settings, b.inicio))) || null;
}

export function groupByDay(items: ControlItem[]) {
  const out: { fecha: string; items: ControlItem[] }[] = [];
  for (const it of sortItems((items || []).slice())) {
    const g = out[out.length - 1];
    if (g && g.fecha === it.fecha) g.items.push(it);
    else out.push({ fecha: it.fecha, items: [it] });
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Montos escritos a mano ("500+250" también vale)                     */
/* ------------------------------------------------------------------ */

export function parseMonto(v: unknown): number {
  if (typeof v === 'number') return isFinite(v) ? v : NaN;
  const s = String(v == null ? '' : v)
    .replace(/[\s$]/g, '')
    .replace(/,/g, '')
    .replace(/[−–]/g, '-');
  if (!s) return NaN;
  const parts = s.match(/[+-]?[^+-]+/g);
  if (!parts || parts.join('') !== s) return NaN;
  let t = 0;
  for (const p of parts) {
    if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(p)) return NaN;
    t += parseFloat(p);
  }
  return Math.round(t * 100) / 100;
}

/* ------------------------------------------------------------------ */
/* Texto para las Notas                                                */
/* ------------------------------------------------------------------ */

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic'];
export const numTxt = (n: unknown) => {
  const r = Math.round((Number(n) || 0) * 100) / 100;
  return Number.isInteger(r) ? String(r) : r.toFixed(2);
};

/** La quincena en el formato de lista de las Notas del teléfono. */
export function toNotes(b: ControlBloque, c: BloqueCalc): string {
  const p = parse(b.inicio);
  const L: string[] = [];
  L.push(`${p.d} ${MES[p.m - 1]} ${b.tipoBase === 'saldo' ? 'SALDO' : 'RECIBO'} ${numTxt(b.base)}`);
  let last = '';
  for (const it of sortItems((b.items || []).slice())) {
    if (it.fecha !== last) {
      const q = parse(it.fecha);
      L.push(`-${pad(q.d)}/${pad(q.m)}/${String(q.y).slice(2)}`);
      last = it.fecha;
    }
    L.push(`    ${it.tipo === 'ingreso' ? '+' : ''}${numTxt(it.monto)} ${String(it.nombre).toUpperCase()}${it.noRestar ? ' (YA APARTADO)' : ''}${it.pagado ? ' ✅' : ''}`);
  }
  L.push(`RESTA= ${numTxt(c.resta)}`);
  L.push(`${c.real ? 'DIARIO REAL= ' : 'DIARIO= '}${numTxt(c.usado)}${c.real ? '' : ` (${c.dias}x${numTxt(c.tasa)})`}`);
  L.push(`SOBRA= ${numTxt(c.sobra)}`);
  if (c.previo) L.push(`ACUMULADO= ${numTxt(c.acum)}`);
  return L.join('\n');
}

/* ------------------------------------------------------------------ */
/* Respaldo                                                            */
/* ------------------------------------------------------------------ */

export const emptyControl = (): ControlData => ({ settings: cfg(), fijos: [], bloques: [] });

/** ¿Hay algo capturado (fijos o quincenas)? Solo cambiar los ajustes no cuenta. */
export const hasControlData = (c?: ControlData | null): boolean => !!c && (c.fijos.length > 0 || c.bloques.length > 0);

const TIPOS: ControlTipo[] = ['gasto', 'ahorro', 'ingreso'];
const FRECS: ControlFrec[] = ['pago', 'dias', 'cada', 'anual', 'unica'];

/**
 * Valida y completa lo que venga de un respaldo o de la nube. Es indulgente: las propiedades
 * desconocidas de fijos y movimientos se conservan, los valores inválidos se cambian por uno
 * seguro, y solo se descarta lo que no se puede usar (sin fecha válida, sin nombre).
 */
export function normalize(o: unknown): ControlData {
  if (!o || typeof o !== 'object') throw new Error('No parece un respaldo.');
  const src = o as Record<string, unknown>;
  const st: ControlData = { settings: cfg(src.settings as Partial<ControlSettings>), fijos: [], bloques: [] };
  for (const raw of Array.isArray(src.fijos) ? src.fijos : []) {
    const f = raw as Partial<ControlFijo> | null;
    if (!f || !f.id || !f.nombre) continue;
    st.fijos.push({
      ...f,
      tipo: TIPOS.includes(f.tipo as ControlTipo) ? (f.tipo as ControlTipo) : 'gasto',
      activo: f.activo !== false,
      frec: FRECS.includes(f.frec as ControlFrec) ? (f.frec as ControlFrec) : 'unica',
      monto: Number(f.monto) || 0,
    } as ControlFijo);
  }
  for (const raw of Array.isArray(src.bloques) ? src.bloques : []) {
    const b = raw as Partial<ControlBloque> | null;
    if (!b || typeof b.inicio !== 'string' || !isValidDate(b.inicio)) continue;
    const nb: ControlBloque = {
      id: b.id || `b${b.inicio}`,
      inicio: b.inicio,
      fin: typeof b.fin === 'string' && isValidDate(b.fin) ? b.fin : blockFin(st.settings, b.inicio),
      tipoBase: b.tipoBase === 'saldo' ? 'saldo' : 'recibo',
      base: Number(b.base) || 0,
      recibido: !!b.recibido,
      tasa: b.tasa == null || (b.tasa as unknown) === '' ? null : Number(b.tasa),
      gastado: b.gastado == null || (b.gastado as unknown) === '' ? null : Number(b.gastado),
      items: [],
    };
    for (const rawIt of Array.isArray(b.items) ? b.items : []) {
      const it = rawIt as Partial<ControlItem> | null;
      if (!it || typeof it.fecha !== 'string' || !isValidDate(it.fecha)) continue;
      nb.items.push({
        ...it,
        id: it.id || uid(),
        nombre: it.nombre ? String(it.nombre) : 'Sin nombre',
        tipo: TIPOS.includes(it.tipo as ControlTipo) ? (it.tipo as ControlTipo) : 'gasto',
        pagado: !!it.pagado,
        monto: Number(it.monto) || 0,
      } as ControlItem);
    }
    sortItems(nb.items);
    st.bloques.push(nb);
  }
  return st;
}

/** Como `normalize`, pero sin lanzar error: devuelve undefined si no hay nada o no se puede leer. */
export function tryNormalize(raw: unknown): ControlData | undefined {
  if (raw == null) return undefined;
  try {
    return normalize(raw);
  } catch {
    return undefined;
  }
}

/** Texto del respaldo de solo el control. Mismo formato que el de la página original, así que sirve para pasar de una a otra. */
export const exportBackup = (c: ControlData) => JSON.stringify({ app: 'control-quincenas', v: 1, settings: c.settings, fijos: c.fijos, bloques: c.bloques });

/**
 * Lee un respaldo pegado: el de solo el control, el de toda la app (`mis-gastos`) o un control suelto.
 * Devuelve los datos listos o un mensaje para mostrar.
 */
export function parseBackup(text: string): { data: ControlData } | { error: string } {
  let o: unknown;
  try {
    o = JSON.parse(String(text).trim());
  } catch {
    return { error: 'El texto no es un respaldo válido.' };
  }
  if (!o || typeof o !== 'object') return { error: 'El texto no es un respaldo válido.' };
  let src = o as Record<string, unknown>;
  if (src.app === 'mis-gastos' && src.db && typeof src.db === 'object') src = src.db as Record<string, unknown>;
  if (src.control && typeof src.control === 'object' && !Array.isArray(src.bloques)) src = src.control as Record<string, unknown>;
  if (!Array.isArray(src.bloques) && !Array.isArray(src.fijos)) return { error: 'Ese respaldo no trae un control de quincenas.' };
  const data = tryNormalize(src);
  if (!data || !hasControlData(data)) return { error: 'El respaldo no trae quincenas ni fijos.' };
  return { data };
}
