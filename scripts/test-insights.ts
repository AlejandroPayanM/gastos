import assert from 'node:assert/strict';
import { cardPayments, cashNow, cycleOf, fixedOccs, quincenasAntesDe, summarize, todayView } from '../src/finance';
import { historyRows, historyTotals, projection, toCsv } from '../src/insights';
import { periodFor } from '../src/dates';
const round = (n: number) => Math.round(n * 100) / 100;
import type { DB } from '../src/types';

const mk = (): DB => ({
  accounts: [
    { id: 'deb', name: 'Débito', kind: 'debito', color: '#000', initialBalance: 2100 },
    { id: 'nu', name: 'Nu', kind: 'credito', color: '#800', cutDay: 26, dueDay: 16, creditLimit: 12000, payFromId: 'deb' },
  ],
  txs: [
    { id: '1', type: 'gasto', amount: 1000, concept: 'Super, y "otros"', category: 'Comida', date: '2026-11-10', accountId: 'nu' },
    { id: '2', type: 'imprevisto', amount: 300, concept: 'Llanta', category: 'Auto', date: '2026-11-12', accountId: 'deb' },
  ],
  fixed: [
    { id: 'g', name: 'Gasolina', amount: 1000, kind: 'gasto', freq: 'quincenal', days: [13, 30], startDate: '2026-01-01', accountId: 'deb' },
    { id: 'i', name: 'Internet', amount: 350, kind: 'gasto', freq: 'mensual', day: 13, startDate: '2026-01-01', accountId: 'deb' },
    { id: 's', name: 'Sueldo', amount: 9000, kind: 'ingreso', freq: 'quincenal', days: [13, 30], startDate: '2026-01-01', accountId: 'deb' },
  ],
  plans: [
    { id: 'p1', accountId: 'nu', name: 'Saldo corte', monthlyAmount: 4212, months: 1, firstDue: '2026-11-16' },
    { id: 'p2', accountId: 'nu', name: 'Taller', monthlyAmount: 3215.41, months: 1, firstDue: '2026-12-16' },
  ],
  paid: {},
  overrides: {},
  settings: { carryOver: true }, // las pruebas de abajo suponen que el sobrante pasa a la siguiente quincena
});

const today = '2026-11-12';

// --- Sobrante que no se arrastra (por defecto) ---
{
  const db = mk();
  db.settings = {};
  // Mismas quincenas: el sobrante de cada una se asume gastado, solo queda lo que entra en la siguiente
  const q = projection(db, 'quincena', today, 4);
  assert.equal(q.carryOver, false);
  assert.deepEqual(q.rows.map((r) => r.startBalance), [1800, 0, 0, 0]);
  assert.deepEqual(q.rows.map((r) => r.endBalance), [0, 0, 0, 0]);
  assert.deepEqual(q.rows.map((r) => r.dropped), [9800, 13238 - 9800, 21238 - 13238, 24672.59 - 21238]);
  // En vista mensual el cierre de noviembre ya no suma el sobrante de la 1ª quincena a la paga del 30
  const m = projection(db, 'mes', today, 2);
  const conArrastre = projection(mk(), 'mes', today, 2);
  assert.equal(m.rows[0].dropped, 13238); // sobrantes de las quincenas 30-oct y 13-nov
  assert.equal(m.rows[0].endBalance, round(conArrastre.rows[0].endBalance - 13238)); // solo queda lo que entra el 30
  assert.equal(m.rows[1].startBalance, m.rows[0].endBalance);
  // Guardar el sobrante de una quincena concreta (p. ej. diciembre) sí lo suma
  const db2 = mk();
  db2.settings = { keepPeriods: ['2026-11-13'] };
  const k = projection(db2, 'quincena', today, 3);
  assert.deepEqual(k.rows.map((r) => r.endBalance), [0, 13238 - 9800, 0]);
  assert.equal(k.rows[2].startBalance, 13238 - 9800);
  // Un faltante (negativo) no se descarta
  const db3 = mk();
  db3.settings = {};
  db3.fixed[2].amount = 100; // sueldo muy bajo
  const n = projection(db3, 'quincena', today, 3);
  assert.ok(n.rows[1].endBalance < 0);
  assert.equal(n.rows[2].startBalance, n.rows[1].endBalance);
}

// --- Estimación sin historial de gasto variable ---
// El sueldo cae el 13 y el 30 → quincenas de paga a paga: 30-oct..12-nov, 13..29-nov, 30-nov..10-dic, 11..29-dic
{
  const proj = projection(mk(), 'quincena', today, 4);
  assert.equal(proj.startBalance, 1800);
  assert.deepEqual(
    proj.rows.map((r) => [r.period.start, r.period.end]),
    [
      ['2026-10-30', '2026-11-12'],
      ['2026-11-13', '2026-11-29'],
      ['2026-11-30', '2026-12-10'],
      ['2026-12-11', '2026-12-29'],
    ],
  );
  // La 1ª incluye la paga del 30-oct que no está marcada como recibida (+9000 − 1000 de gasolina)
  assert.deepEqual(
    proj.rows.map((r) => r.endBalance),
    [9800, 13238, 21238, 24672.59],
  );
  assert.equal(proj.rows[1].tarjetas, 4212); // pago de tarjeta del 16-nov cae en la quincena que empieza el 13
  assert.equal(proj.rows[3].tarjetas, 4215.41); // 1000 de compras + 3215.41 del taller
  assert.equal(proj.lowest?.period.start, '2026-10-30');
  assert.equal(proj.variable, 0);
  assert.equal(proj.freeNow, 9800);
  assert.equal(proj.daysLeft, 1); // hoy es el último día de la quincena
  assert.equal(proj.perDay, 9800);
}

// --- Estimado propio de gasto variable (por quincena) ---
{
  const db = mk();
  db.settings.variableEstimate = 500;
  // La llanta de $300 es un imprevisto: baja el saldo pero no cuenta contra el estimado del día a día
  assert.equal(projection(db, 'quincena', today, 1).rows[0].variable, 500);
  // Un gasto normal sí se descuenta
  db.txs.push({ id: 'comida', type: 'gasto', amount: 300, concept: 'Super', category: 'Comida', date: today, accountId: 'deb' });
  const q = projection(db, 'quincena', today, 2);
  assert.equal(q.rows[0].variable, 200); // 500 − 300 ya gastado en la quincena
  assert.equal(q.rows[1].variable, 500);
  const m = projection(db, 'mes', today, 1);
  assert.equal(m.variable, 1000); // dos quincenas
}

// --- Promedio automático con historial completo ---
{
  const db = mk();
  db.txs.push({ id: 'a', type: 'gasto', amount: 600, concept: 'x', category: 'Comida', date: '2026-09-30', accountId: 'deb' }); // quincena 30-sep..12-oct (primer dato: periodo completo)
  db.txs.push({ id: 'b', type: 'gasto', amount: 400, concept: 'y', category: 'Comida', date: '2026-10-20', accountId: 'deb' }); // 2ª quincena oct
  db.txs.push({ id: 'c', type: 'gasto', amount: 5000, concept: 'tarjeta', category: 'Ropa', date: '2026-10-21', accountId: 'nu' }); // no cuenta
  db.txs.push({ id: 'd', type: 'imprevisto', amount: 2000, concept: 'Mecánico', category: 'Auto', date: '2026-10-21', accountId: 'deb' }); // un imprevisto tampoco infla el promedio
  const p = projection(db, 'quincena', today, 1);
  assert.equal(p.variableSamples, 2);
  assert.equal(p.variableAuto, 500);
}

// --- Ajustes por periodo ---
{
  const db = mk();
  db.overrides['i|2026-11-13'] = 400;
  db.overrides['card:nu|2026-12-16'] = 4000;
  const occ = fixedOccs(db, '2026-11-01', '2026-11-30').find((o) => o.key === 'i|2026-11-13')!;
  assert.equal(occ.amount, 400);
  assert.equal(occ.adjusted, true);
  assert.equal(fixedOccs(db, '2026-12-01', '2026-12-31').find((o) => o.key === 'i|2026-12-13')!.amount, 350); // otros meses no cambian
  const pay = cardPayments(db, '2026-12-01', '2026-12-31')[0];
  assert.equal(pay.amount, 4000);
  assert.equal(pay.computed, 4215.41);
  assert.equal(summarize(db, periodFor('quincena', '2026-11-01')).fijos, 1400);
}

// --- Historial y CSV ---
{
  const db = mk();
  db.paid['g|2026-11-13'] = 1000;
  db.paid['s|2026-11-13'] = 9000;
  db.paid['card:nu|2026-11-16'] = 4212;
  db.paid['g|2026-11-27'] = 0; // un pendiente "descartado" no mueve dinero ni aparece en el historial
  const rows = historyRows(db, '2026-11-01', '2026-11-30');
  assert.equal(rows.length, 5); // 2 movimientos + 3 marcados como pagados
  assert.equal(rows[0].concept, 'Pago Nu'); // más reciente primero
  const t = historyTotals(rows);
  assert.equal(t.entradas, 9000);
  assert.equal(t.imprevistos, 300);
  assert.equal(t.salidas, 1000 + 4212); // gasolina + pago de tarjeta; la compra con tarjeta no se duplica
  assert.equal(t.neto, 9000 - 300 - 5212);

  const csv = toCsv(rows);
  assert.ok(csv.startsWith('﻿Fecha,Tipo,Concepto'));
  assert.ok(csv.includes('"Super, y ""otros"""'));
  assert.ok(csv.includes(',-300.00'));
  assert.equal(csv.split('\r\n').length, 6);
}

// --- Disponible hoy: el ingreso fijo aún no recibido no cuenta ---
{
  const db = mk();
  db.fixed[2].cycle = false; // quincenas de calendario para este caso
  const p = periodFor('quincena', today);
  const s = summarize(db, p);
  assert.equal(cashNow(db, today), 1800);
  assert.equal(s.entradasPorRecibir, 9000);
  assert.equal(s.pendiente, 1350); // gasolina + internet del 13
  assert.equal(cashNow(db, today) - s.pendiente, 450); // disponible hoy
  assert.equal(s.disponible, 9000 - 1350 - 300); // proyectado de la quincena: sueldo − fijos − imprevisto ya gastado

  // Al marcar el sueldo como recibido (aunque su fecha sea el 13 y hoy el 12) ya cuenta en el saldo
  db.paid['s|2026-11-13'] = 9000;
  const s2 = summarize(db, p);
  assert.equal(s2.entradasPorRecibir, 0);
  assert.equal(cashNow(db, today), 10800);
  assert.equal(cashNow(db, today) - s2.pendiente, 9450);
  // La estimación no lo cuenta dos veces
  assert.equal(projection(db, 'quincena', today, 1).rows[0].endBalance, 10800 - 1350);
}

// --- Vista "con lo que tengo hoy": la 1ª quincena aparta lo que vence el 16 ---
{
  const db = mk();
  db.fixed[2].cycle = false; // quincenas de calendario: se aparta hasta fin de mes
  db.plans = [{ id: 'p1', accountId: 'nu', name: 'Saldo corte', monthlyAmount: 4212, months: 1, firstDue: '2026-11-16' }];
  const q1 = periodFor('quincena', today); // 1–15 nov
  const v = todayView(db, q1, today);
  assert.equal(v.cash, 1800);
  assert.equal(v.fijosTotal, 1350); // gasolina + internet del 13
  assert.equal(v.tarjetasTotal, 4212); // vence el 16, ya cuenta aunque caiga en la 2ª quincena
  assert.equal(v.tarjetas.length, 1);
  assert.equal(v.available, 1800 - 1350 - 4212);
  assert.equal(v.porRecibirTotal, 9000);
  assert.equal(v.withIncome, 1800 - 1350 - 4212 + 9000);
  // En vista de mes cuenta todo el mes: ambas quincenas de fijos (gasolina 13 y 30, internet 13)
  const m = todayView(db, periodFor('mes', today), today);
  assert.equal(m.fijosTotal, 1000 + 350 + 1000);
  assert.equal(m.porRecibirTotal, 18000);
  // Pagar la tarjeta antes de su fecha la quita de lo pendiente y baja el saldo (se paga desde Débito)
  db.paid['card:nu|2026-11-16'] = 4212;
  const paid = todayView(db, q1, today);
  assert.equal(paid.tarjetasTotal, 0);
  assert.equal(paid.cash, 1800 - 4212);
}

// --- Lo que no tiene cuenta asignada se toma de la primera cuenta de débito ---
{
  const db = mk();
  db.accounts[1].payFromId = undefined; // la tarjeta no tiene cuenta de pago
  db.fixed[2].accountId = undefined; // sueldo sin cuenta
  db.txs.push({ id: 'z', type: 'gasto', amount: 100, concept: 'efectivo', category: 'Otros', date: '2026-11-11' });
  db.paid['card:nu|2026-12-16'] = 1000;
  db.paid['s|2026-11-13'] = 9000;
  assert.equal(cashNow(db, today), 2100 - 300 - 100 - 1000 + 9000);
}

// --- Atrasados: lo que quedó sin marcar antes de la quincena sigue contando (ingreso tardío, pago vencido) ---
{
  const db: DB = {
    accounts: [
      { id: 'deb', name: 'Débito', kind: 'debito', color: '#000', initialBalance: 5000 },
      { id: 'nu', name: 'Nu', kind: 'credito', color: '#800', cutDay: 6, dueDay: 16, creditLimit: 11000, payFromId: 'deb' },
    ],
    txs: [],
    fixed: [
      { id: 'n', name: 'Nómina', amount: 6300, kind: 'ingreso', freq: 'quincenal', days: [15, 30], weekend: 'igual', cycle: true, accountId: 'deb', startDate: '2026-11-20' },
      { id: 'c', name: 'Complemento', amount: 2700, kind: 'ingreso', freq: 'quincenal', days: [15, 30], weekend: 'igual', cycle: false, accountId: 'deb', startDate: '2026-11-20' },
      { id: 't', name: 'Tanda', amount: 1000, kind: 'gasto', freq: 'bisemanal', accountId: 'deb', startDate: '2026-11-13' }, // 13 y 27 nov, 11 y 25 dic
    ],
    plans: [{ id: 'p1', accountId: 'nu', name: 'Saldo', monthlyAmount: 500, months: 1, firstDue: '2026-11-16' }],
    // La nómina del 30 nov ya llegó y la tanda del 27 nov ya se pagó; el complemento del 30 nov nunca se marcó
    // (llegó tarde), la tanda del 11 dic quedó sin marcar y el pago de Nu del 16 nov tampoco.
    paid: { 'n|2026-11-30': 6300, 't|2026-11-27': 1000 },
    overrides: {},
    settings: { carryOver: true },
  };
  const hoy = '2026-12-16';
  const per = periodFor('quincena', hoy, cycleOf(db));
  assert.equal(per.start, '2026-12-15');
  assert.equal(per.end, '2026-12-29');
  assert.equal(cashNow(db, hoy), 5000 + 6300 - 1000);

  // Sin la opción, la vista es la de siempre: solo lo de esta quincena
  const base = todayView(db, per, hoy);
  assert.equal(base.atrasados.length, 0);
  assert.equal(base.fijosTotal, 1000); // tanda del 25 dic
  assert.equal(base.porRecibirTotal, 9000); // nómina y complemento del 15 dic
  assert.equal(base.tarjetasTotal, 0);

  // Con la opción, lo atrasado también cuenta: complemento del 30 nov, tanda del 11 dic y el pago de Nu del 16 nov
  const v = todayView(db, per, hoy, { overdueDays: 30 });
  assert.deepEqual(v.atrasados.map((o) => o.key).sort(), ['c|2026-11-30', 't|2026-12-11']);
  assert.equal(v.fijosTotal, 2000);
  assert.equal(v.porRecibirTotal, 2700 + 9000);
  assert.equal(v.tarjetasTotal, 500);
  assert.equal(v.available, 10300 - 2000 - 500);
  assert.equal(v.withIncome, 10300 - 2000 - 500 + 11700);

  // "Descartar" (marcar con $0) lo quita sin mover dinero; marcarlo con su monto sí mueve el saldo
  const d = JSON.parse(JSON.stringify(db)) as DB;
  d.paid['c|2026-11-30'] = 0;
  const vd = todayView(d, per, hoy, { overdueDays: 30 });
  assert.deepEqual(vd.atrasados.map((o) => o.key), ['t|2026-12-11']);
  assert.equal(vd.porRecibirTotal, 9000);
  assert.equal(cashNow(d, hoy), 10300);
  d.paid['t|2026-12-11'] = 1000;
  assert.equal(cashNow(d, hoy), 9300);
  assert.equal(todayView(d, per, hoy, { overdueDays: 30 }).atrasados.length, 0);

  // La ventana es de 30 días: lo de antes (la tanda del 13 nov) ya no aparece
  assert.ok(!v.atrasados.some((o) => o.date < '2026-11-15'));

  // La estimación también lo cuenta, y solo en el periodo de hoy
  const sin = projection(db, 'quincena', hoy, 2).rows;
  const con = projection(db, 'quincena', hoy, 2, { overdueDays: 30 }).rows;
  assert.equal(sin[0].entradas, 9000);
  assert.equal(con[0].entradas, 2700 + 9000);
  assert.equal(con[0].fijos, 2000);
  assert.equal(con[0].tarjetas, 500);
  assert.equal(con[0].endBalance, 10300 + 11700 - 2000 - 500);
  assert.equal(con[1].entradas, sin[1].entradas); // la quincena siguiente no cambia
}

// --- Apartar con tiempo para un pago de tarjeta que vence en la quincena siguiente ---
{
  const db: DB = {
    accounts: [
      { id: 'deb', name: 'Débito', kind: 'debito', color: '#000', initialBalance: 10000 },
      { id: 'nu', name: 'Nu', kind: 'credito', color: '#800', cutDay: 6, dueDay: 16, creditLimit: 11000, payFromId: 'deb' },
      { id: 'mp', name: 'MP', kind: 'credito', color: '#444', cutDay: 6, dueDay: 17, creditLimit: 8000, payFromId: 'deb' },
    ],
    txs: [],
    fixed: [{ id: 'n', name: 'Nómina', amount: 9000, kind: 'ingreso', freq: 'quincenal', days: [15, 30], weekend: 'igual', cycle: true, accountId: 'deb', startDate: '2026-11-30' }],
    plans: [
      { id: 'p1', accountId: 'nu', name: 'Saldo', monthlyAmount: 7244, months: 1, firstDue: '2026-12-16' },
      { id: 'p2', accountId: 'nu', name: 'Enero', monthlyAmount: 1000, months: 1, firstDue: '2027-01-16' },
      { id: 'p3', accountId: 'mp', name: 'Válvula', monthlyAmount: 262.5, months: 3, firstDue: '2026-12-17' },
    ],
    paid: {},
    overrides: {},
    settings: {},
  };
  const hoy = '2026-11-30';
  const per = periodFor('quincena', hoy, cycleOf(db)); // 30 nov – 14 dic
  assert.equal(per.end, '2026-12-14');

  // Sin apartar: el pago del 16 dic cae en la quincena que sigue, así que hoy no resta nada
  const v0 = todayView(db, per, hoy);
  assert.equal(v0.tarjetasTotal, 0);
  assert.equal(v0.apartado, 0);
  assert.equal(v0.available, 10000);
  // Solo el siguiente pago de cada tarjeta (el de enero de Nu todavía no)
  assert.deepEqual(v0.proximas.map((c) => [c.account.id, c.due, c.amount]), [['nu', '2026-12-16', 7244], ['mp', '2026-12-17', 262.5]]);

  // Apartar $3,000 para Nu: se resta de lo disponible (sin mover dinero) y se ve en `apartado`
  db.settings.cardReserve = { 'card:nu|2026-12-16': 3000 };
  const v1 = todayView(db, per, hoy);
  assert.equal(v1.apartado, 3000);
  assert.equal(v1.available, 7000);
  assert.equal(cashNow(db, hoy), 10000); // el dinero sigue en la cuenta
  assert.equal(v1.withIncome, 7000 + 9000);

  // Lo apartado nunca pasa del monto del pago; varias tarjetas suman
  db.settings.cardReserve = { 'card:nu|2026-12-16': 99999, 'card:mp|2026-12-17': 100 };
  assert.equal(todayView(db, per, hoy).apartado, 7244 + 100);

  // Al pagar la tarjeta el apartado deja de contar y el siguiente pago pasa a ser el de enero
  db.paid['card:nu|2026-12-16'] = 7244;
  const v2 = todayView(db, per, hoy);
  assert.equal(v2.apartado, 100);
  assert.deepEqual(v2.proximas.map((c) => c.due), ['2026-12-17', '2027-01-16']); // por fecha: MP del 17 dic y Nu de enero

  // Cuando ya vence dentro del periodo cuenta completo como pago normal y deja de ser "próximo"
  const dic = periodFor('quincena', '2026-12-16', cycleOf(db)); // 15 – 29 dic
  const vd = todayView(db, dic, '2026-12-16');
  assert.equal(vd.tarjetas.map((c) => c.account.id).join(','), 'mp'); // Nu ya está pagada
  assert.equal(vd.apartado, 0);

  // Cuántas quincenas hay para repartir el apartado
  assert.equal(quincenasAntesDe(db, hoy, '2026-12-16'), 1); // solo esta quincena
  assert.equal(quincenasAntesDe(db, hoy, '2027-01-16'), 3); // 30 nov, 15 dic y 30 dic
}

console.log('OK: insights (estimación, ajustes, historial, csv, atrasados, apartado de tarjeta)');
