/**
 * Validación de lo que se escribe en los formularios del control. Funciones puras (sin React) para poder
 * probarlas: reciben el texto tal cual se escribió y devuelven el dato listo o un mensaje para mostrar.
 */
import { isValidDate } from '../dates';
import { cfg, parseMonto, uid } from './engine';
import type { ControlFijo, ControlFrec, ControlSettings, ControlTipo } from './types';

export type Result<T> = ({ error?: undefined } & T) | { error: string };

/** "7, 22" → [7, 22]. Solo cuenta del 1 al 31, sin repetir y en orden. */
export const parseDias = (s: string): number[] =>
  Array.from(new Set(String(s).split(/[^0-9]+/).map(Number).filter((n) => n >= 1 && n <= 31))).sort((a, b) => a - b);

/* ---- movimiento (extra) ---- */

export interface ItemInput {
  nombre: string;
  monto: string;
  fecha: string;
  tipo: ControlTipo;
  pagado: boolean;
  noRestar: boolean;
}

export interface ItemValues {
  nombre: string;
  monto: number;
  fecha: string;
  tipo: ControlTipo;
  pagado: boolean;
  noRestar: boolean;
}

export function buildItem(v: ItemInput): Result<{ item: ItemValues }> {
  const monto = parseMonto(v.monto);
  if (!(monto > 0)) return { error: 'Escribe un monto mayor a cero' };
  if (!isValidDate(v.fecha)) return { error: 'Elige una fecha válida (AAAA-MM-DD)' };
  const nombre = v.nombre.trim() || (v.tipo === 'ingreso' ? 'Ingreso' : v.tipo === 'ahorro' ? 'Ahorro' : 'Extra');
  return { item: { nombre, monto, fecha: v.fecha, tipo: v.tipo, pagado: v.pagado, noRestar: v.tipo !== 'ingreso' && v.noRestar } };
}

/* ---- fijo o pago programado ---- */

export interface FijoInput {
  id?: string;
  nombre: string;
  monto: string;
  tipo: ControlTipo;
  frec: ControlFrec;
  dias: string;
  cada: string;
  ancla: string;
  fecha: string;
  desde: string;
  hasta: string;
  activo: boolean;
}

export function buildFijo(v: FijoInput): Result<{ fijo: ControlFijo }> {
  const nombre = v.nombre.trim();
  const monto = parseMonto(v.monto);
  if (!nombre) return { error: 'Ponle un nombre' };
  if (!(monto > 0)) return { error: 'Escribe un monto mayor a cero' };
  const f: ControlFijo = { id: v.id || `f${uid()}`, nombre, monto, tipo: v.tipo, frec: v.frec, activo: v.id ? v.activo : true };
  if (v.frec === 'dias') {
    f.dias = parseDias(v.dias);
    if (!f.dias.length) return { error: 'Escribe al menos un día del mes (1 al 31)' };
  }
  if (v.frec === 'cada') {
    f.cada = parseInt(v.cada, 10);
    f.ancla = v.ancla;
    if (!(f.cada >= 1)) return { error: 'Escribe cada cuántos días se repite' };
    if (!isValidDate(f.ancla)) return { error: 'Elige la primera fecha' };
  }
  if (v.frec === 'anual' || v.frec === 'unica') {
    f.fecha = v.fecha;
    if (!isValidDate(f.fecha)) return { error: 'Elige la fecha' };
  }
  const desde = v.desde.trim();
  const hasta = v.hasta.trim();
  if (desde && !isValidDate(desde)) return { error: 'La fecha “desde” no es válida' };
  if (hasta && !isValidDate(hasta)) return { error: 'La fecha “hasta” no es válida' };
  if (desde && hasta && desde > hasta) return { error: '“Desde” debe ser antes que “hasta”' };
  if (desde) f.desde = desde;
  if (hasta) f.hasta = hasta;
  return { fijo: f };
}

/* ---- quincena ---- */

export interface BlockInput {
  base: string;
  tasa: string;
  recibido: boolean;
}

export function buildBlock(v: BlockInput): Result<{ base: number; tasa: number | null; recibido: boolean }> {
  const base = parseMonto(v.base);
  if (isNaN(base) || base < 0) return { error: 'Escribe un monto válido' };
  let tasa: number | null = null;
  if (v.tasa.trim()) {
    tasa = parseMonto(v.tasa);
    if (isNaN(tasa) || tasa < 0) return { error: 'El diario debe ser un número' };
  }
  return { base, tasa, recibido: v.recibido };
}

/** Lo que se escribe al crear la primera quincena. */
export function buildStart(v: { saldo: string; diario: string; recibo: string }): Result<{ saldo: number; diario: number; recibo: number }> {
  const saldo = parseMonto(v.saldo);
  const diario = parseMonto(v.diario);
  const recibo = parseMonto(v.recibo);
  if (isNaN(saldo)) return { error: 'Escribe cuánto tienes hoy en la cuenta' };
  if (isNaN(diario) || diario < 0 || isNaN(recibo) || recibo < 0) return { error: 'Revisa el gasto diario y el recibo' };
  return { saldo, diario, recibo };
}

/** Lo que se escribió en lo capturado como "gastado": vacío = sin capturar. */
export function buildGastado(text: string): Result<{ gastado: number | null }> {
  const raw = text.trim();
  if (!raw) return { gastado: null };
  const n = parseMonto(raw);
  if (isNaN(n) || n < 0) return { error: 'Escribe un monto válido' };
  return { gastado: n };
}

/* ---- ajustes ---- */

export interface SettingsInput {
  diario: string;
  recibo: string;
  diasPago: string;
  finSemana: boolean;
  arrastrar: boolean;
}

export function buildSettings(v: SettingsInput): Result<{ settings: ControlSettings }> {
  const diario = parseMonto(v.diario);
  const recibo = parseMonto(v.recibo);
  const dias = parseDias(v.diasPago);
  if (isNaN(diario) || diario < 0) return { error: 'El gasto diario debe ser un número' };
  if (isNaN(recibo) || recibo < 0) return { error: 'El recibo debe ser un número' };
  if (!dias.length) return { error: 'Escribe al menos un día de pago (1 al 31)' };
  return { settings: cfg({ diario, recibo, diasPago: dias, finSemana: v.finSemana ? 'viernes' : 'ninguno', arrastrar: v.arrastrar }) };
}
