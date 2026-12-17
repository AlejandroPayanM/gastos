import assert from 'node:assert/strict';
import {
  blockFin,
  blockForDate,
  calcAll,
  cfg,
  DEFAULTS,
  emptyControl,
  exportBackup,
  fillBlock,
  genItems,
  groupByDay,
  hasControlData,
  mensual,
  normalize,
  occurrences,
  parseBackup,
  parseMonto,
  paydays,
  sortItems,
  syncFijo,
  toNotes,
  tryNormalize,
} from '../src/control/engine';
import { dfull, dlong, dshort, schedTxt, short } from '../src/control/format';
import { buildBlock, buildFijo, buildGastado, buildItem, buildSettings, buildStart, parseDias } from '../src/control/forms';
import type { ControlBloque, ControlData, ControlFijo, ControlSettings } from '../src/control/types';
import { addDays } from '../src/dates';

// Todos los datos de estas pruebas son inventados: no hay cifras reales de nadie.

const near = (got: number, want: number) => assert.equal(Math.round(got * 100) / 100, Math.round(want * 100) / 100);
const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));

const set: ControlSettings = { diario: 100, recibo: 5000, diasPago: [15, 30], finSemana: 'viernes', arrastrar: true };

/* ------------------------------------------------------------------ */
/* Días de pago y límites de la quincena                               */
/* ------------------------------------------------------------------ */

assert.deepEqual(paydays(set, '2026-12-01', '2027-03-31'), [
  '2026-12-15', '2026-12-30', '2027-01-15', '2027-01-29', '2027-02-15', '2027-02-26', '2027-03-15', '2027-03-30',
]);
// 15 may 2027 cae en sábado y 30 may en domingo: se cobra el viernes anterior
assert.deepEqual(paydays(set, '2027-05-01', '2027-06-30'), ['2027-05-14', '2027-05-28', '2027-06-15', '2027-06-30']);
assert.equal(blockFin(set, '2026-12-16'), '2026-12-29');
assert.equal(blockFin(set, '2027-01-15'), '2027-01-28'); // el 30 ene es sábado: se cobra el viernes 29
assert.deepEqual(paydays({ ...set, finSemana: 'ninguno' }, '2027-01-01', '2027-01-31'), ['2027-01-15', '2027-01-30']);
// Un día 31 en un mes de 30 días (o 28) cae el último día del mes
assert.deepEqual(paydays({ ...set, diasPago: [31], finSemana: 'ninguno' }, '2027-02-01', '2027-04-30'), ['2027-02-28', '2027-03-31', '2027-04-30']);

/* ------------------------------------------------------------------ */
/* Ajustes                                                             */
/* ------------------------------------------------------------------ */

assert.deepEqual(cfg(), DEFAULTS);
assert.deepEqual(cfg({ diasPago: [] }).diasPago, [15, 30]);
assert.deepEqual(cfg({ diasPago: [0, 32, '15' as unknown as number, -3] }).diasPago, [15]);
assert.equal(cfg({ finSemana: 'xyz' as ControlSettings['finSemana'] }).finSemana, 'ninguno');
assert.equal(cfg({ diario: '250' as unknown as number }).diario, 250);
assert.equal(cfg({ recibo: 'abc' as unknown as number }).recibo, 0);

/* ------------------------------------------------------------------ */
/* Ocurrencias de un fijo                                              */
/* ------------------------------------------------------------------ */

assert.deepEqual(occurrences({ frec: 'dias', dias: [30, 31] }, '2027-02-01', '2027-02-28', set), ['2027-02-28']);
assert.deepEqual(occurrences({ frec: 'cada', cada: 14, ancla: '2026-12-25' }, '2027-01-01', '2027-02-10', set), ['2027-01-08', '2027-01-22', '2027-02-05']);
assert.deepEqual(occurrences({ frec: 'cada', cada: 14, ancla: '2026-12-25' }, '2026-12-01', '2026-12-20', set), []); // antes de su primera fecha
assert.deepEqual(occurrences({ frec: 'cada', cada: 14 }, '2027-01-01', '2027-02-10', set), []); // sin primera fecha
assert.deepEqual(occurrences({ frec: 'anual', fecha: '2026-10-01' }, '2027-09-25', '2027-10-05', set), ['2027-10-01']);
assert.deepEqual(occurrences({ frec: 'anual', fecha: '2024-02-29' }, '2027-02-20', '2027-03-05', set), ['2027-02-28']);
assert.deepEqual(occurrences({ frec: 'unica', fecha: '2027-02-15' }, '2027-03-01', '2027-03-15', set), []);
assert.deepEqual(occurrences({ frec: 'unica', fecha: '2027-02-15' }, '2027-02-15', '2027-02-15', set), ['2027-02-15']);
assert.deepEqual(occurrences({ frec: 'dias', dias: [17], desde: '2027-01-01', hasta: '2027-02-17' }, '2026-12-01', '2027-04-30', set), ['2027-01-17', '2027-02-17']);
assert.deepEqual(occurrences({ frec: 'pago', desde: '2027-01-15' }, '2026-12-16', '2027-01-28', set), ['2027-01-15']);
assert.deepEqual(occurrences({ frec: 'dias', dias: [10], desde: '2027-05-01', hasta: '2027-03-01' }, '2027-01-01', '2027-12-31', set), []); // desde > hasta

/* ------------------------------------------------------------------ */
/* Montos escritos a mano                                              */
/* ------------------------------------------------------------------ */

assert.equal(parseMonto('1,250.50'), 1250.5);
assert.equal(parseMonto('500+250'), 750);
assert.equal(parseMonto('500 - 120'), 380);
assert.equal(parseMonto('$ 262.50'), 262.5);
assert.equal(parseMonto('500 − 120'), 380); // el signo menos "bonito" del teclado
assert.equal(parseMonto(42), 42);
assert.equal(parseMonto('0.1+0.2'), 0.3); // sin errores de coma flotante
for (const bad of ['12abc', '', '   ', '1.2.3', '+', '--5', 'abc', '1,,2x']) assert.ok(Number.isNaN(parseMonto(bad)), `"${bad}" debería ser inválido`);
assert.ok(Number.isNaN(parseMonto(Infinity)));
assert.ok(Number.isNaN(parseMonto(null)));

/* ------------------------------------------------------------------ */
/* Un plan de ejemplo: lo que debería dar cada quincena                */
/* ------------------------------------------------------------------ */

const fijos: ControlFijo[] = [
  { id: 'f-renta', nombre: 'Renta', monto: 1000, tipo: 'gasto', activo: true, frec: 'dias', dias: [20] },
  { id: 'f-stream', nombre: 'Streaming', monto: 100, tipo: 'gasto', activo: true, frec: 'dias', dias: [28] },
  { id: 'f-musica', nombre: 'Música', monto: 49.5, tipo: 'gasto', activo: true, frec: 'dias', dias: [29] },
  { id: 'f-tanda', nombre: 'Tanda', monto: 500, tipo: 'gasto', activo: true, frec: 'cada', cada: 14, ancla: '2026-12-24' },
  { id: 'f-ahorro', nombre: 'Ahorro', monto: 300, tipo: 'ahorro', activo: true, frec: 'pago' },
  { id: 'f-gas', nombre: 'Gasolina', monto: 200, tipo: 'gasto', activo: true, frec: 'dias', dias: [7, 22] },
  { id: 'f-gym', nombre: 'Gym', monto: 90, tipo: 'gasto', activo: true, frec: 'dias', dias: [10] },
  { id: 'f-seguro', nombre: 'Seguro', monto: 600, tipo: 'gasto', activo: true, frec: 'anual', fecha: '2026-10-01' },
  { id: 'f-vuelo', nombre: 'Vuelo', monto: 1500, tipo: 'gasto', activo: true, frec: 'unica', fecha: '2027-03-20' },
  { id: 'f-cundina', nombre: 'Cundina', monto: 2000, tipo: 'ingreso', activo: true, frec: 'unica', fecha: '2027-03-25' },
];

function bloque(inicio: string, tipoBase: 'saldo' | 'recibo', base: number): ControlBloque {
  const fin = blockFin(set, inicio);
  return { id: `b${inicio}`, inicio, fin, tipoBase, base, recibido: false, tasa: null, gastado: null, items: genItems(fijos, inicio, fin, set) };
}

function plan(): ControlData {
  const b1 = bloque('2026-12-16', 'saldo', 4000);
  b1.items.push({ id: 'x-regalos', fecha: '2026-12-16', nombre: 'Regalos', monto: 800, tipo: 'gasto', pagado: false });
  sortItems(b1.items);
  const b2 = bloque('2026-12-30', 'recibo', 5000);
  const b3 = bloque('2027-01-15', 'recibo', 5000);
  b3.items.push({ id: 'x-tarjeta', fecha: '2027-01-25', nombre: 'Tarjeta', monto: 3000, tipo: 'gasto', pagado: false, noRestar: true });
  sortItems(b3.items);
  return { settings: clone(set), fijos: clone(fijos), bloques: [b1, b2, b3] };
}

const HOY = '2026-12-16';
const st = plan();
const label = (i: { fecha: string; nombre: string }) => `${i.fecha} ${i.nombre}`;

// Las listas salen de los fijos, en orden de fecha (y de la lista de fijos si es el mismo día)
assert.deepEqual(st.bloques.map((b) => [b.inicio, b.fin]), [['2026-12-16', '2026-12-29'], ['2026-12-30', '2027-01-14'], ['2027-01-15', '2027-01-28']]);
assert.deepEqual(st.bloques[0].items.map(label), ['2026-12-16 Regalos', '2026-12-20 Renta', '2026-12-22 Gasolina', '2026-12-24 Tanda', '2026-12-28 Streaming', '2026-12-29 Música']);
assert.deepEqual(st.bloques[1].items.map(label), ['2026-12-30 Ahorro', '2027-01-07 Tanda', '2027-01-07 Gasolina', '2027-01-10 Gym']);
assert.deepEqual(st.bloques[2].items.map(label), ['2027-01-15 Ahorro', '2027-01-20 Renta', '2027-01-21 Tanda', '2027-01-22 Gasolina', '2027-01-25 Tarjeta', '2027-01-28 Streaming']);
assert.ok(st.bloques.every((b) => b.items.every((i) => i.id)));

const calc = calcAll(st, HOY);
const [c1, c2, c3] = calc.list;
assert.equal(calc.list.length, 3);
assert.equal(calc.map[st.bloques[1].id], c2);

// Quincena 1: parte de lo que hay en la cuenta (saldo): el diario cuenta del día siguiente al último día
assert.equal(c1.dias, 13);
near(c1.base, 4000);
near(c1.fijos, 1849.5);
near(c1.extras, 800);
near(c1.resta, 1350.5); // 4000 - 1849.5 - 800
near(c1.plan, 1300); // 13 días x 100
near(c1.sobra, 50.5);
near(c1.acum, 50.5);
assert.equal(c1.previo, 0);
// Quincenas 2 y 3: parten del recibo, el diario cuenta el día de pago también
assert.equal(c2.dias, 16);
near(c2.fijos, 790);
near(c2.ahorro, 300);
near(c2.resta, 3910);
near(c2.plan, 1600);
near(c2.sobra, 2310);
near(c2.previo, 50.5);
near(c2.acum, 2360.5);
assert.equal(c3.dias, 14);
near(c3.resta, 2900);
near(c3.plan, 1400);
near(c3.sobra, 1500);
near(c3.acum, 3860.5);
near(c3.info, 3000); // la tarjeta ya apartada se ve, pero no resta

// Sin arrastrar: el acumulado es solo lo de la quincena
{
  const s2 = clone(st);
  s2.settings.arrastrar = false;
  const l = calcAll(s2, HOY).list;
  near(l[2].acum, 1500);
  assert.equal(l[2].previo, 0);
}

// Un diario distinto para una sola quincena
{
  const s2 = clone(st);
  s2.bloques[2].tasa = 150;
  const l = calcAll(s2, HOY).list;
  near(l[2].tasa, 150);
  near(l[2].plan, 14 * 150);
  near(l[1].plan, 1600); // las demás no cambian
}

// Lo realmente gastado solo cuenta cuando la quincena ya terminó, y se arrastra a la siguiente
{
  const s2 = clone(st);
  s2.bloques[0].gastado = 1500;
  near(calcAll(s2, '2026-12-20').list[0].sobra, 50.5); // sigue en curso: se usa el plan
  assert.equal(calcAll(s2, '2026-12-20').list[0].real, false);
  assert.equal(calcAll(s2, '2026-12-20').list[0].cerrable, false);
  assert.equal(calcAll(s2, '2026-12-29').list[0].cerrable, true);
  assert.equal(calcAll(s2, '2026-12-29').list[0].real, true);
  near(calcAll(s2, '2026-12-29').list[0].sobra, 1350.5 - 1500);
  near(calcAll(s2, '2026-12-30').list[1].acum, 3910 - 1600 + (1350.5 - 1500));
  s2.bloques[0].gastado = 0; // cero gastado es un dato válido, no "vacío"
  near(calcAll(s2, '2026-12-30').list[0].sobra, 1350.5);
}

// Marcar como pagado no cambia lo que resta: solo mueve "pagado" y "por pagar"
{
  const s2 = clone(st);
  s2.bloques[0].items.find((i) => i.id === 'x-regalos')!.pagado = true;
  const c = calcAll(s2, HOY).list[0];
  near(c.resta, 1350.5);
  near(c.pagado, 800);
  near(c.porPagar, 1849.5);
}

// Un ingreso extra suma, y mientras no se marque recibido aparece como "por recibir"
{
  const s2 = clone(st);
  s2.bloques[2].items.push({ id: 'x-ing', fecha: '2027-01-20', nombre: 'Reembolso', monto: 1000, tipo: 'ingreso', pagado: false });
  const c = calcAll(s2, HOY).list[2];
  near(c.resta, 2900 + 1000);
  near(c.ingresos, 1000);
  near(c.porRecibir, 1000);
  s2.bloques[2].items.find((i) => i.id === 'x-ing')!.pagado = true;
  near(calcAll(s2, HOY).list[2].porRecibir, 0);
}

// Quincenas que se acomodan solas aunque lleguen desordenadas
{
  const s2 = clone(st);
  s2.bloques.reverse();
  assert.deepEqual(calcAll(s2, HOY).list.map((c) => c.id), st.bloques.map((b) => b.id));
  near(calcAll(s2, HOY).list[2].acum, 3860.5);
}

/* ------------------------------------------------------------------ */
/* Crear las quincenas que siguen                                      */
/* ------------------------------------------------------------------ */

const nextInicio = addDays(st.bloques[2].fin, 1);
assert.equal(nextInicio, '2027-01-29'); // empieza el día de pago
const nextFin = blockFin(set, nextInicio);
assert.equal(nextFin, '2027-02-14');
assert.deepEqual(genItems(fijos, nextInicio, nextFin, set).map(label), ['2027-01-29 Música', '2027-01-29 Ahorro', '2027-02-04 Tanda', '2027-02-07 Gasolina', '2027-02-10 Gym']);
// Un pago de una sola vez entra en su quincena
assert.deepEqual(genItems(fijos, '2027-03-15', blockFin(set, '2027-03-15'), set).filter((i) => i.nombre === 'Vuelo').map((i) => `${i.fecha} ${i.monto}`), ['2027-03-20 1500']);
// Un ingreso programado entra como ingreso
assert.deepEqual(genItems(fijos, '2027-03-15', blockFin(set, '2027-03-15'), set).filter((i) => i.tipo === 'ingreso').map((i) => `${i.fecha} ${i.monto}`), ['2027-03-25 2000']);
// Un fijo apagado no genera nada
assert.deepEqual(genItems([{ ...fijos[0], activo: false }], '2026-12-16', '2027-01-31', set), []);

/* ------------------------------------------------------------------ */
/* Mantener las quincenas al día cuando cambia un fijo                  */
/* ------------------------------------------------------------------ */

const streamItems = (s: ControlData) => s.bloques.map((b) => b.items.filter((i) => i.fijoId === 'f-stream').map((i) => `${i.fecha} ${i.monto}`));
const fijoDe = (s: ControlData, id: string) => s.fijos.find((f) => f.id === id)!;

// Cambiar el monto actualiza lo que aún no pasa
{
  const s2 = clone(st);
  const old = fijoDe(s2, 'f-stream');
  const ch = syncFijo(s2, { ...old, monto: 149 }, old, HOY);
  assert.deepEqual(ch.sort(), ['b2026-12-16', 'b2027-01-15']);
  assert.deepEqual(streamItems(s2), [['2026-12-28 149'], [], ['2027-01-28 149']]);
}
// Lo ya pagado no se toca
{
  const s2 = clone(st);
  s2.bloques[0].items.find((i) => i.fijoId === 'f-stream')!.pagado = true;
  const old = fijoDe(s2, 'f-stream');
  syncFijo(s2, { ...old, monto: 149 }, old, HOY);
  assert.deepEqual(streamItems(s2), [['2026-12-28 100'], [], ['2027-01-28 149']]);
}
// Lo que ya pasó (antes de hoy) tampoco: la renta del 20 dic se queda, la del 20 ene sube
{
  const s2 = clone(st);
  const old = fijoDe(s2, 'f-renta');
  const ch = syncFijo(s2, { ...old, monto: 1200 }, old, '2026-12-23');
  assert.deepEqual(ch, ['b2027-01-15']);
  assert.equal(s2.bloques[0].items.find((i) => i.fijoId === 'f-renta')!.monto, 1000);
  assert.equal(s2.bloques[2].items.find((i) => i.fijoId === 'f-renta')!.monto, 1200);
}
// Una quincena que ya terminó completa no se toca aunque tenga el fijo
{
  const s2 = clone(st);
  const old = fijoDe(s2, 'f-stream');
  const ch = syncFijo(s2, { ...old, monto: 149 }, old, '2027-01-02');
  assert.deepEqual(ch, ['b2027-01-15']);
  assert.deepEqual(streamItems(s2), [['2026-12-28 100'], [], ['2027-01-28 149']]);
}
// Borrar un fijo quita lo que viene
{
  const s2 = clone(st);
  const tanda = fijoDe(s2, 'f-tanda');
  const ch = syncFijo(s2, null, tanda, HOY);
  assert.equal(s2.bloques.every((b) => b.items.every((i) => i.fijoId !== 'f-tanda')), true);
  assert.equal(ch.length, 3);
}
// Apagar un fijo también quita lo que viene, y volver a encenderlo lo repone
{
  const s2 = clone(st);
  const gym = fijoDe(s2, 'f-gym');
  syncFijo(s2, { ...gym, activo: false }, gym, HOY);
  assert.equal(s2.bloques.some((b) => b.items.some((i) => i.fijoId === 'f-gym')), false);
  syncFijo(s2, { ...gym, activo: true }, { ...gym, activo: false }, HOY);
  assert.deepEqual(s2.bloques[1].items.filter((i) => i.fijoId === 'f-gym').map((i) => i.fecha), ['2027-01-10']);
}
// Un fijo nuevo cae en su quincena
{
  const s2 = clone(st);
  const yoga: ControlFijo = { id: 'f-yoga', nombre: 'Yoga', monto: 300, tipo: 'gasto', frec: 'dias', dias: [3], activo: true };
  const ch = syncFijo(s2, yoga, null, HOY);
  assert.deepEqual(s2.bloques.map((b) => b.items.filter((i) => i.fijoId === 'f-yoga').map((i) => i.fecha)), [[], ['2027-01-03'], []]);
  assert.deepEqual(ch, ['b2026-12-30']);
  assert.ok(s2.bloques[1].items.every((v, k, a) => k === 0 || a[k - 1].fecha <= v.fecha), 'sigue en orden de fecha');
}
// Cambiar el calendario regenera sus fechas
{
  const s2 = clone(st);
  const gym = fijoDe(s2, 'f-gym');
  syncFijo(s2, { ...gym, dias: [11] }, gym, HOY);
  assert.deepEqual(s2.bloques[1].items.filter((i) => i.fijoId === 'f-gym').map((i) => i.fecha), ['2027-01-11']);
}
// "Agregar fijos que falten": no duplica y repone lo borrado
{
  const s2 = clone(st);
  assert.equal(fillBlock(s2, s2.bloques[1]), 0);
  s2.bloques[1].items = s2.bloques[1].items.filter((i) => i.fijoId !== 'f-gym');
  assert.equal(fillBlock(s2, s2.bloques[1]), 1);
  assert.equal(s2.bloques[1].items.filter((i) => i.fijoId === 'f-gym').length, 1);
}

/* ------------------------------------------------------------------ */
/* Fecha -> quincena, agrupar por día, fijos al mes                    */
/* ------------------------------------------------------------------ */

assert.equal(blockForDate(st, '2027-01-03')?.id, 'b2026-12-30');
assert.equal(blockForDate(st, '2026-12-30')?.id, 'b2026-12-30'); // el día de pago ya es de la nueva
assert.equal(blockForDate(st, '2026-12-29')?.id, 'b2026-12-16');
assert.equal(blockForDate(st, '2027-03-01'), null);
assert.equal(blockForDate(st, '2026-12-01'), null);

assert.deepEqual(groupByDay(st.bloques[1].items).map((g) => [g.fecha, g.items.length]), [['2026-12-30', 1], ['2027-01-07', 2], ['2027-01-10', 1]]);
assert.deepEqual(groupByDay([]), []);

{
  const m = mensual(fijos, set);
  // renta + streaming + música + tanda (26 pagos al año) + gasolina x2 + gym + seguro anual entre 12
  near(m.gasto, 1000 + 100 + 49.5 + (500 * 30.4375) / 14 + 400 + 90 + 600 / 12);
  near(m.ahorro, 600); // 300 en cada uno de los 2 pagos del mes
  near(m.ingreso, 0); // lo de una sola vez no cuenta como mensual
  // con fecha de término tampoco cuenta
  near(mensual([{ ...fijos[0], hasta: '2027-06-30' }], set).gasto, 0);
}

/* ------------------------------------------------------------------ */
/* Texto para las Notas                                                */
/* ------------------------------------------------------------------ */

{
  const s2 = clone(st);
  s2.bloques[2].items.find((i) => i.fijoId === 'f-renta')!.pagado = true;
  s2.bloques[2].items.push({ id: 'x-ing', fecha: '2027-01-18', nombre: 'Reembolso', monto: 250.5, tipo: 'ingreso', pagado: true });
  sortItems(s2.bloques[2].items);
  const c = calcAll(s2, HOY);
  const notas = toNotes(s2.bloques[2], c.map[s2.bloques[2].id]);
  assert.equal(
    notas,
    [
      '15 ene RECIBO 5000',
      '-15/01/27',
      '    300 AHORRO',
      '-18/01/27',
      '    +250.50 REEMBOLSO ✅',
      '-20/01/27',
      '    1000 RENTA ✅',
      '-21/01/27',
      '    500 TANDA',
      '-22/01/27',
      '    200 GASOLINA',
      '-25/01/27',
      '    3000 TARJETA (YA APARTADO)',
      '-28/01/27',
      '    100 STREAMING',
      'RESTA= 3150.50',
      'DIARIO= 1400 (14x100)',
      'SOBRA= 1750.50',
      'ACUMULADO= 4111',
    ].join('\n'),
  );
}
{
  // la primera quincena parte de un saldo y no tiene acumulado previo
  const notas = toNotes(st.bloques[0], c1).split('\n');
  assert.equal(notas[0], '16 dic SALDO 4000');
  assert.ok(notas.includes('RESTA= 1350.50') && notas.includes('DIARIO= 1300 (13x100)') && notas.includes('SOBRA= 50.50'));
  assert.equal(notas.some((l) => l.startsWith('ACUMULADO')), false);
  // con lo realmente gastado
  const s2 = clone(st);
  s2.bloques[0].gastado = 1500;
  const cc = calcAll(s2, '2026-12-30');
  const conReal = toNotes(s2.bloques[0], cc.map[s2.bloques[0].id]).split('\n');
  assert.ok(conReal.includes('DIARIO REAL= 1500'));
  assert.ok(conReal.includes('SOBRA= -149.50'));
}
// septiembre se escribe "sept" como en las notas de siempre
{
  const b: ControlBloque = { id: 'b2027-09-15', inicio: '2027-09-15', fin: '2027-09-29', tipoBase: 'recibo', base: 100, recibido: false, tasa: null, gastado: null, items: [] };
  assert.equal(toNotes(b, calcAll({ settings: set, fijos: [], bloques: [b] }, HOY).list[0]).split('\n')[0], '15 sept RECIBO 100');
}

/* ------------------------------------------------------------------ */
/* Respaldo: ida y vuelta y datos dañados                              */
/* ------------------------------------------------------------------ */

{
  const back = normalize(clone(st));
  assert.deepEqual(back, st);
  assert.deepEqual(calcAll(back, HOY).list[2].acum, c3.acum);
}
assert.throws(() => normalize(null));
assert.throws(() => normalize('texto'));
assert.deepEqual(normalize({}), { settings: DEFAULTS, fijos: [], bloques: [] });
assert.equal(normalize({ bloques: [{ inicio: 'x' }] }).bloques.length, 0); // quincena rota
assert.equal(normalize({ bloques: [{ inicio: '2027-02-30' }] }).bloques.length, 0); // fecha imposible
assert.equal(normalize({ fijos: [{ id: 'a' }, { nombre: 'sin id' }, null] }).fijos.length, 0);
{
  const n = normalize({
    settings: { diario: 80 },
    fijos: [{ id: 'a', nombre: 'Raro', monto: '70', tipo: 'otro', frec: 'rara', nota: 'se conserva' }],
    bloques: [
      {
        inicio: '2027-01-15',
        base: '5000',
        tasa: '',
        gastado: null,
        items: [{ fecha: '2027-01-20', monto: '10.5' }, { fecha: 'nunca', monto: 5 }, { fecha: '2027-01-16', nombre: 'Antes', tipo: 'ingreso', pagado: 1, monto: 5 }],
      },
    ],
  });
  assert.equal(n.settings.diario, 80);
  assert.equal(n.settings.recibo, DEFAULTS.recibo);
  assert.equal(n.fijos[0].monto, 70);
  assert.equal(n.fijos[0].tipo, 'gasto');
  assert.equal(n.fijos[0].activo, true);
  assert.equal((n.fijos[0] as unknown as { nota: string }).nota, 'se conserva');
  const b = n.bloques[0];
  assert.equal(b.id, 'b2027-01-15');
  assert.equal(b.fin, '2027-01-28'); // se calcula si falta
  assert.equal(b.tipoBase, 'recibo');
  assert.equal(b.base, 5000);
  assert.equal(b.tasa, null);
  assert.equal(b.gastado, null);
  assert.deepEqual(b.items.map((i) => [i.fecha, i.nombre, i.tipo, i.pagado, i.monto]), [['2027-01-16', 'Antes', 'ingreso', true, 5], ['2027-01-20', 'Sin nombre', 'gasto', false, 10.5]]);
  assert.ok(b.items.every((i) => typeof i.id === 'string' && i.id.length > 0));
}

/* ------------------------------------------------------------------ */
/* Respaldo de solo el control                                         */
/* ------------------------------------------------------------------ */

{
  assert.equal(hasControlData(undefined), false);
  assert.equal(hasControlData(emptyControl()), false);
  assert.equal(hasControlData(st), true);
  assert.deepEqual(emptyControl(), { settings: DEFAULTS, fijos: [], bloques: [] });

  // ida y vuelta
  const out = exportBackup(st);
  assert.equal(JSON.parse(out).app, 'control-quincenas');
  const back = parseBackup(out);
  assert.ok('data' in back);
  assert.deepEqual((back as { data: ControlData }).data, st);
  // el respaldo de toda la app y un control suelto también se leen
  const whole = JSON.stringify({ app: 'mis-gastos', version: 1, exportedAt: HOY, db: { accounts: [], txs: [], control: st } });
  assert.deepEqual((parseBackup(whole) as { data: ControlData }).data, st);
  assert.deepEqual((parseBackup(JSON.stringify(st)) as { data: ControlData }).data, st);
  // lo que no es un respaldo del control se rechaza con un mensaje
  const malos = ['', 'hola', '[]', '42', 'null', '{}', JSON.stringify({ app: 'mis-gastos', db: { accounts: [], txs: [] } }), JSON.stringify({ bloques: [], fijos: [] }), JSON.stringify({ bloques: [{ inicio: 'x' }] })];
  for (const bad of malos) {
    const r = parseBackup(bad);
    assert.ok('error' in r && r.error.length > 0, `"${bad}" no debería leerse`);
  }

  // normalizar dos veces da lo mismo (la nube y el teléfono no se ven "distintos" por eso)
  assert.deepEqual(normalize(normalize(st)), normalize(st));
  assert.equal(tryNormalize('basura'), undefined);
  assert.equal(tryNormalize(undefined), undefined);
  assert.deepEqual(tryNormalize(st), st);
}

/* ------------------------------------------------------------------ */
/* Textos para la pantalla                                             */
/* ------------------------------------------------------------------ */

{
  assert.equal(dshort('2026-12-16'), '16 dic');
  assert.equal(dlong('2026-12-16'), 'mié 16 dic');
  assert.equal(dlong('2027-01-30'), 'sáb 30 ene');
  assert.equal(dfull('2026-12-16'), '16 dic 2026');
  assert.deepEqual([908.4, 999.6, 1000, 2729, 12000, 15500, -2729, 0].map(short), ['908', '1k', '1k', '2.7k', '12k', '16k', '2.7k', '0']);

  const base = { id: 'a', nombre: 'x', monto: 1, tipo: 'gasto', activo: true } as const;
  assert.equal(schedTxt({ ...base, frec: 'pago' }, set), 'Cada pago (días 15 y 30)');
  assert.equal(schedTxt({ ...base, frec: 'dias', dias: [7, 22] }, set), 'Día 7 y 22 de cada mes');
  assert.equal(schedTxt({ ...base, frec: 'cada', cada: 14, ancla: '2026-12-24' }, set), 'Cada 14 días desde el 24 dic 2026');
  assert.equal(schedTxt({ ...base, frec: 'anual', fecha: '2026-10-01' }, set), 'Cada año, 1 oct');
  assert.equal(schedTxt({ ...base, frec: 'unica', fecha: '2027-02-15', desde: '2027-01-01', hasta: '2027-03-01' }, set), 'Una vez, 15 feb 2027 · desde 1 ene · hasta 1 mar');
  assert.equal(schedTxt({ ...base, frec: 'unica' }, set), 'Una vez'); // datos incompletos: no truena
}

/* ------------------------------------------------------------------ */
/* Lo que se escribe en los formularios                                */
/* ------------------------------------------------------------------ */

{
  assert.deepEqual(parseDias('7, 22'), [7, 22]);
  assert.deepEqual(parseDias('22 y 7'), [7, 22]);
  assert.deepEqual(parseDias('0, 32, 15, 15'), [15]);
  assert.deepEqual(parseDias(''), []);

  // movimiento
  const it = { nombre: ' Regalo ', monto: '1,200+300', fecha: '2026-12-20', tipo: 'gasto', pagado: false, noRestar: true } as const;
  assert.deepEqual(buildItem(it), { item: { nombre: 'Regalo', monto: 1500, fecha: '2026-12-20', tipo: 'gasto', pagado: false, noRestar: true } });
  assert.deepEqual(buildItem({ ...it, tipo: 'ingreso' }), { item: { nombre: 'Regalo', monto: 1500, fecha: '2026-12-20', tipo: 'ingreso', pagado: false, noRestar: false } }); // un ingreso nunca es "ya apartado"
  assert.deepEqual(buildItem({ ...it, nombre: '  ', tipo: 'ahorro' }), { item: { nombre: 'Ahorro', monto: 1500, fecha: '2026-12-20', tipo: 'ahorro', pagado: false, noRestar: true } });
  assert.deepEqual(buildItem({ ...it, nombre: '', tipo: 'gasto' }), { item: { nombre: 'Extra', monto: 1500, fecha: '2026-12-20', tipo: 'gasto', pagado: false, noRestar: true } });
  assert.deepEqual(buildItem({ ...it, monto: '0' }), { error: 'Escribe un monto mayor a cero' });
  assert.deepEqual(buildItem({ ...it, monto: '' }), { error: 'Escribe un monto mayor a cero' });
  assert.deepEqual(buildItem({ ...it, monto: '-5' }), { error: 'Escribe un monto mayor a cero' });
  assert.deepEqual(buildItem({ ...it, fecha: '2026-02-30' }), { error: 'Elige una fecha válida (AAAA-MM-DD)' });
  assert.deepEqual(buildItem({ ...it, fecha: '' }), { error: 'Elige una fecha válida (AAAA-MM-DD)' });

  // fijo
  const f = { nombre: 'Gym', monto: '90', tipo: 'gasto', frec: 'dias', dias: '10', cada: '', ancla: '', fecha: '', desde: '', hasta: '', activo: true } as const;
  assert.deepEqual(buildFijo({ ...f, id: 'f-gym' }), { fijo: { id: 'f-gym', nombre: 'Gym', monto: 90, tipo: 'gasto', frec: 'dias', activo: true, dias: [10] } });
  const nuevo = buildFijo({ ...f, activo: false }) as { fijo: ControlFijo };
  assert.ok(nuevo.fijo.id.startsWith('f') && nuevo.fijo.id.length > 3, 'un fijo nuevo recibe su id');
  assert.equal(nuevo.fijo.activo, true); // uno nuevo siempre empieza activo
  assert.equal((buildFijo({ ...f, id: 'x', activo: false }) as { fijo: ControlFijo }).fijo.activo, false); // editar uno apagado lo respeta
  assert.deepEqual(buildFijo({ ...f, id: 'a', frec: 'cada', cada: '14', ancla: '2026-12-24', dias: '' }), {
    fijo: { id: 'a', nombre: 'Gym', monto: 90, tipo: 'gasto', frec: 'cada', activo: true, cada: 14, ancla: '2026-12-24' },
  });
  assert.deepEqual(buildFijo({ ...f, id: 'a', frec: 'anual', fecha: '2026-10-01', desde: '2027-01-01', hasta: '2028-01-01' }), {
    fijo: { id: 'a', nombre: 'Gym', monto: 90, tipo: 'gasto', frec: 'anual', activo: true, fecha: '2026-10-01', desde: '2027-01-01', hasta: '2028-01-01' },
  });
  assert.deepEqual(buildFijo({ ...f, id: 'a', frec: 'pago' }), { fijo: { id: 'a', nombre: 'Gym', monto: 90, tipo: 'gasto', frec: 'pago', activo: true } });
  assert.deepEqual(buildFijo({ ...f, nombre: '  ' }), { error: 'Ponle un nombre' });
  assert.deepEqual(buildFijo({ ...f, monto: '0' }), { error: 'Escribe un monto mayor a cero' });
  assert.deepEqual(buildFijo({ ...f, dias: 'x' }), { error: 'Escribe al menos un día del mes (1 al 31)' });
  assert.deepEqual(buildFijo({ ...f, frec: 'cada', cada: '0', ancla: '2026-12-24' }), { error: 'Escribe cada cuántos días se repite' });
  assert.deepEqual(buildFijo({ ...f, frec: 'cada', cada: '7', ancla: '' }), { error: 'Elige la primera fecha' });
  assert.deepEqual(buildFijo({ ...f, frec: 'unica', fecha: '2027-02-30' }), { error: 'Elige la fecha' });
  assert.deepEqual(buildFijo({ ...f, desde: '2027-02-30' }), { error: 'La fecha “desde” no es válida' });
  assert.deepEqual(buildFijo({ ...f, hasta: 'x' }), { error: 'La fecha “hasta” no es válida' });
  assert.deepEqual(buildFijo({ ...f, desde: '2027-05-01', hasta: '2027-03-01' }), { error: '“Desde” debe ser antes que “hasta”' });

  // quincena
  assert.deepEqual(buildBlock({ base: '5,000', tasa: '', recibido: true }), { base: 5000, tasa: null, recibido: true });
  assert.deepEqual(buildBlock({ base: '5000', tasa: '150', recibido: false }), { base: 5000, tasa: 150, recibido: false });
  assert.deepEqual(buildBlock({ base: 'x', tasa: '', recibido: false }), { error: 'Escribe un monto válido' });
  assert.deepEqual(buildBlock({ base: '-5', tasa: '', recibido: false }), { error: 'Escribe un monto válido' });
  assert.deepEqual(buildBlock({ base: '5', tasa: 'abc', recibido: false }), { error: 'El diario debe ser un número' });

  // primera quincena y lo gastado
  assert.deepEqual(buildStart({ saldo: '3,210.75', diario: '200', recibo: '7500' }), { saldo: 3210.75, diario: 200, recibo: 7500 });
  assert.deepEqual(buildStart({ saldo: '', diario: '200', recibo: '7500' }), { error: 'Escribe cuánto tienes hoy en la cuenta' });
  assert.deepEqual(buildStart({ saldo: '10', diario: '-1', recibo: '7500' }), { error: 'Revisa el gasto diario y el recibo' });
  assert.deepEqual(buildStart({ saldo: '10', diario: '100', recibo: 'x' }), { error: 'Revisa el gasto diario y el recibo' });
  assert.deepEqual(buildGastado(''), { gastado: null });
  assert.deepEqual(buildGastado(' 1,500 '), { gastado: 1500 });
  assert.deepEqual(buildGastado('0'), { gastado: 0 });
  assert.deepEqual(buildGastado('x'), { error: 'Escribe un monto válido' });
  assert.deepEqual(buildGastado('-5'), { error: 'Escribe un monto válido' });

  // ajustes
  assert.deepEqual(buildSettings({ diario: '150', recibo: '7500', diasPago: '15 y 30', finSemana: true, arrastrar: false }), {
    settings: { diario: 150, recibo: 7500, diasPago: [15, 30], finSemana: 'viernes', arrastrar: false },
  });
  assert.deepEqual(buildSettings({ diario: '0', recibo: '0', diasPago: '1', finSemana: false, arrastrar: true }), {
    settings: { diario: 0, recibo: 0, diasPago: [1], finSemana: 'ninguno', arrastrar: true },
  });
  assert.deepEqual(buildSettings({ diario: 'x', recibo: '7500', diasPago: '15', finSemana: true, arrastrar: true }), { error: 'El gasto diario debe ser un número' });
  assert.deepEqual(buildSettings({ diario: '100', recibo: '-1', diasPago: '15', finSemana: true, arrastrar: true }), { error: 'El recibo debe ser un número' });
  assert.deepEqual(buildSettings({ diario: '100', recibo: '1', diasPago: 'x', finSemana: true, arrastrar: true }), { error: 'Escribe al menos un día de pago (1 al 31)' });
}

console.log('OK: control de quincenas');
