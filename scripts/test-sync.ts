import assert from 'node:assert/strict';
import { SyncEngine, isPristine, mergeDbs, normalizeDb, sameDb, summaryOf, type CloudApi, type RemoteRow, type SyncMeta, type SyncState } from '../src/cloud/engine';
import { blockFin, cfg } from '../src/control/engine';
import type { ControlBloque, ControlData, ControlItem } from '../src/control/types';
import type { DB } from '../src/types';

const empty = (): DB => ({
  accounts: [{ id: 'debito-1', name: 'Débito', kind: 'debito', color: '#0F766E', initialBalance: 0 }],
  txs: [],
  fixed: [],
  plans: [],
  paid: {},
  overrides: {},
  settings: {},
});
const tx = (id: string, amount = 10) => ({ id, type: 'gasto' as const, amount, concept: id, category: 'Otros', date: '2026-11-12', accountId: 'debito-1' });

/** Nube simulada en memoria con control de versión, igual que la tabla user_data. */
class FakeCloud implements CloudApi {
  row: RemoteRow | null = null;
  calls: string[] = [];
  failNext = false;
  private maybeFail() {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('sin conexión');
    }
  }
  async pull() {
    this.calls.push('pull');
    this.maybeFail();
    return this.row ? { data: structuredClone(this.row.data), version: this.row.version } : null;
  }
  async insert(db: DB) {
    this.calls.push('insert');
    this.maybeFail();
    if (this.row) return 'conflict' as const;
    this.row = { data: structuredClone(db), version: 1 };
    return { data: db, version: 1 };
  }
  async update(db: DB, base: number) {
    this.calls.push('update');
    this.maybeFail();
    if (!this.row || this.row.version !== base) return 'conflict' as const;
    this.row = { data: structuredClone(db), version: base + 1 };
    return { data: db, version: base + 1 };
  }
}

/** "Dispositivo": datos locales + motor, con getDb que refleja applyDb al instante. */
function device(cloud: CloudApi, local: DB, meta?: SyncMeta) {
  const d = {
    db: local,
    states: [] as SyncState[],
    meta: meta as SyncMeta | undefined,
    engine: undefined as unknown as SyncEngine,
    edit(fn: (db: DB) => void) {
      const next = structuredClone(d.db);
      fn(next);
      d.db = next;
      d.engine.markDirty();
    },
  };
  d.engine = new SyncEngine(
    cloud,
    {
      getDb: () => d.db,
      applyDb: (x) => (d.db = x),
      onState: (s) => d.states.push(s),
      saveMeta: (m) => (d.meta = m),
    },
    meta,
  );
  return d;
}

(async () => {
  // --- utilidades ---
  assert.equal(isPristine(empty()), true);
  const withTx = empty();
  withTx.txs.push(tx('a'));
  assert.equal(isPristine(withTx), false);
  const withBalance = empty();
  withBalance.accounts[0].initialBalance = 100;
  assert.equal(isPristine(withBalance), false);
  assert.equal(sameDb({ ...empty() }, JSON.parse(JSON.stringify(empty()))), true);
  const m = mergeDbs({ ...empty(), txs: [tx('a', 1), tx('b')], paid: { x: 1 } }, { ...empty(), txs: [tx('a', 99), tx('c')], paid: { y: 2 } });
  assert.deepEqual(m.txs.map((t) => [t.id, t.amount]).sort(), [['a', 1], ['b', 10], ['c', 10]]); // gana lo local
  assert.deepEqual(m.paid, { y: 2, x: 1 });

  // --- 1) Nube vacía: se sube lo del dispositivo (migración de lo que ya tenías) ---
  {
    const cloud = new FakeCloud();
    const a = device(cloud, { ...empty(), txs: [tx('a')] });
    await a.engine.start();
    assert.equal(cloud.row?.version, 1);
    assert.equal(cloud.row?.data.txs.length, 1);
    assert.equal(a.engine.state.status, 'synced');
    assert.equal(a.meta?.version, 1);
    assert.equal(a.meta?.dirty, false);
  }

  // --- 2) Dispositivo nuevo y vacío: baja lo de la nube ---
  {
    const cloud = new FakeCloud();
    cloud.row = { data: { ...empty(), txs: [tx('a'), tx('b')] }, version: 3 };
    const b = device(cloud, empty());
    await b.engine.start();
    assert.equal(b.db.txs.length, 2);
    assert.equal(b.engine.version, 3);
    assert.equal(b.engine.state.status, 'synced');
  }

  // --- 3) Datos distintos en ambos lados la primera vez: pide decidir ---
  {
    const mk = () => {
      const cloud = new FakeCloud();
      cloud.row = { data: { ...empty(), txs: [tx('nube')] }, version: 2 };
      return cloud;
    };
    // nube
    let cloud = mk();
    let c = device(cloud, { ...empty(), txs: [tx('local')] });
    await c.engine.start();
    assert.equal(c.engine.state.status, 'conflict');
    assert.equal(c.db.txs[0].id, 'local'); // aún no toca nada
    await c.engine.resolve('nube');
    assert.deepEqual(c.db.txs.map((t) => t.id), ['nube']);
    assert.equal(c.engine.state.status, 'synced');
    // dispositivo
    cloud = mk();
    c = device(cloud, { ...empty(), txs: [tx('local')] });
    await c.engine.start();
    await c.engine.resolve('dispositivo');
    assert.deepEqual(cloud.row?.data.txs.map((t) => t.id), ['local']);
    assert.equal(cloud.row?.version, 3);
    // combinar
    cloud = mk();
    c = device(cloud, { ...empty(), txs: [tx('local')] });
    await c.engine.start();
    await c.engine.resolve('combinar');
    assert.deepEqual(cloud.row?.data.txs.map((t) => t.id).sort(), ['local', 'nube']);
    assert.deepEqual(c.db.txs.map((t) => t.id).sort(), ['local', 'nube']);
  }

  // --- 4) Cambios locales se suben; un segundo dispositivo los recibe ---
  {
    const cloud = new FakeCloud();
    const a = device(cloud, empty());
    await a.engine.start();
    const b = device(cloud, empty());
    await b.engine.start();
    a.edit((db) => db.txs.push(tx('a1')));
    assert.equal(a.engine.state.status, 'pending');
    assert.equal(a.meta?.dirty, true); // se recuerda aunque se cierre la app
    await a.engine.sync();
    assert.equal(cloud.row?.version, 2);
    assert.equal(a.engine.state.status, 'synced');
    assert.equal(a.meta?.dirty, false);
    await b.engine.sync(); // b vuelve a la app
    assert.deepEqual(b.db.txs.map((t) => t.id), ['a1']);
  }

  // --- 5) Edición en los dos a la vez: se unen, no se pisa ---
  {
    const cloud = new FakeCloud();
    const a = device(cloud, empty());
    await a.engine.start();
    const b = device(cloud, empty());
    await b.engine.start();
    a.edit((db) => db.txs.push(tx('desde-a')));
    b.edit((db) => db.txs.push(tx('desde-b')));
    await a.engine.sync(); // a guarda primero
    await b.engine.sync(); // b está desactualizado → trae, une y guarda
    assert.deepEqual(cloud.row?.data.txs.map((t) => t.id).sort(), ['desde-a', 'desde-b']);
    assert.deepEqual(b.db.txs.map((t) => t.id).sort(), ['desde-a', 'desde-b']);
    await a.engine.sync();
    assert.deepEqual(a.db.txs.map((t) => t.id).sort(), ['desde-a', 'desde-b']);
  }

  // --- 6) Sin conexión: queda pendiente y se reintenta sin perder nada ---
  {
    const cloud = new FakeCloud();
    const a = device(cloud, empty());
    await a.engine.start();
    a.edit((db) => db.txs.push(tx('offline')));
    cloud.failNext = true;
    await a.engine.sync();
    assert.equal(a.engine.state.status, 'error');
    assert.equal(a.engine.state.error, 'sin conexión');
    assert.equal(a.engine.dirty, true);
    assert.equal(a.meta?.dirty, true);
    await a.engine.sync();
    assert.equal(a.engine.state.status, 'synced');
    assert.equal(cloud.row?.data.txs[0].id, 'offline');
  }

  // --- 7) Reiniciar la app con cambios pendientes: el estado recordado los sube ---
  {
    const cloud = new FakeCloud();
    const a = device(cloud, empty());
    await a.engine.start();
    a.edit((db) => db.txs.push(tx('pendiente')));
    const saved = a.meta as SyncMeta; // la app se cierra aquí
    const a2 = device(cloud, a.db, saved);
    await a2.engine.start();
    assert.equal(cloud.row?.data.txs[0].id, 'pendiente');
    assert.equal(a2.engine.state.status, 'synced');
  }

  // --- 8) Un cambio hecho mientras se guarda no se da por sincronizado ---
  {
    const cloud = new FakeCloud();
    const a = device(cloud, empty());
    await a.engine.start();
    a.edit((db) => db.txs.push(tx('uno')));
    const original = cloud.update.bind(cloud);
    cloud.update = async (db, base) => {
      a.edit((x) => x.txs.push(tx('dos'))); // el usuario edita durante la subida
      return original(db, base);
    };
    await a.engine.sync();
    assert.equal(a.engine.dirty, true);
    assert.equal(a.engine.state.status, 'pending');
    cloud.update = original;
    await a.engine.sync();
    assert.equal(cloud.row?.data.txs.length, 2);
    assert.equal(a.engine.dirty, false);
  }

  // --- 9) Otro dispositivo creó la nube justo antes: no se pierde nada ---
  {
    const cloud = new FakeCloud();
    const a = device(cloud, { ...empty(), txs: [tx('a')] });
    const insert = cloud.insert.bind(cloud);
    let first = true;
    cloud.insert = async (db) => {
      if (first) {
        first = false;
        cloud.row = { data: { ...empty(), txs: [tx('otro')] }, version: 1 };
      }
      return insert(db);
    };
    await a.engine.start();
    assert.equal(a.engine.state.status, 'conflict'); // ambos tienen datos distintos → decide el usuario
  }

  // --- 10) Control de quincenas: viaja con los demás datos ---
  {
    const item = (id: string, fecha: string, monto = 10, extra: Partial<ControlItem> = {}): ControlItem => ({ id, fecha, nombre: id, monto, tipo: 'gasto', pagado: false, ...extra });
    const bloque = (inicio: string, items: ControlItem[] = [], base = 1000): ControlBloque => ({
      id: `b${inicio}`,
      inicio,
      fin: blockFin(cfg(), inicio),
      tipoBase: 'recibo',
      base,
      recibido: false,
      tasa: null,
      gastado: null,
      items,
    });
    const withControl = (c: Partial<ControlData>): DB => ({ ...empty(), control: { settings: cfg(), fijos: [], bloques: [], ...c } });

    // "vacío" sigue siendo vacío si solo hay ajustes; con una quincena o un fijo ya no
    assert.equal(isPristine(withControl({})), true);
    assert.equal(isPristine(withControl({ bloques: [bloque('2026-12-30')] })), false);
    assert.equal(isPristine(withControl({ fijos: [{ id: 'f', nombre: 'Renta', monto: 5, tipo: 'gasto', activo: true, frec: 'dias', dias: [1] }] })), false);

    // lo que llega de la nube: se conserva, y lo ilegible se descarta sin romper nada
    assert.equal('control' in normalizeDb(empty()), false);
    assert.equal('control' in normalizeDb({ ...empty(), control: 'basura' as never }), false);
    const raw = withControl({ bloques: [bloque('2026-12-30', [item('x', '2026-12-31')])] });
    assert.deepEqual(normalizeDb(JSON.parse(JSON.stringify(raw))).control, raw.control);

    // resumen para la pantalla de conflicto
    assert.equal(summaryOf(empty()).control, 0);
    assert.equal(summaryOf(withControl({ bloques: [bloque('2026-12-30'), bloque('2027-01-15')] })).control, 2);

    // combinar: quincenas por id y, dentro de cada una, movimientos por id; lo local gana
    const local = withControl({ settings: { ...cfg(), diario: 150 }, bloques: [bloque('2026-12-30', [item('a', '2027-01-02', 1), item('b', '2027-01-05')])] });
    const remote = withControl({ bloques: [bloque('2026-12-30', [item('a', '2027-01-02', 99), item('c', '2027-01-03')]), bloque('2027-01-15')] });
    const merged = mergeDbs(local, remote).control as ControlData;
    assert.deepEqual(merged.bloques.map((b) => b.id), ['b2026-12-30', 'b2027-01-15']);
    assert.deepEqual(merged.bloques[0].items.map((i) => [i.id, i.monto]), [['a', 1], ['c', 10], ['b', 10]]);
    assert.equal(merged.settings.diario, 150);
    assert.deepEqual(mergeDbs(local, empty()).control, local.control);
    assert.deepEqual(mergeDbs(empty(), remote).control, remote.control);
    assert.equal('control' in mergeDbs(empty(), empty()), false);

    // un dispositivo lo sube, otro nuevo lo baja
    const cloud = new FakeCloud();
    const a = device(cloud, withControl({ bloques: [bloque('2026-12-30', [item('a', '2027-01-02')])] }));
    await a.engine.start();
    assert.equal(cloud.row?.data.control?.bloques.length, 1);
    const b = device(cloud, empty());
    await b.engine.start();
    assert.deepEqual(b.db.control, a.db.control);

    // un cambio en el control se sube y llega al otro
    a.edit((db) => {
      (db.control as ControlData).bloques[0].items[0].pagado = true;
    });
    await a.engine.sync();
    await b.engine.sync();
    assert.equal(b.db.control?.bloques[0].items[0].pagado, true);

    // los dos editan el control a la vez: se unen
    a.edit((db) => {
      (db.control as ControlData).bloques[0].items.push(item('desde-a', '2027-01-04'));
    });
    b.edit((db) => {
      (db.control as ControlData).bloques[0].items.push(item('desde-b', '2027-01-05'));
    });
    await a.engine.sync();
    await b.engine.sync();
    await a.engine.sync();
    for (const d of [a, b]) assert.deepEqual(d.db.control?.bloques[0].items.map((i) => i.id).sort(), ['a', 'desde-a', 'desde-b']);
    assert.equal(sameDb(a.db, b.db), true);
    assert.equal(sameDb(a.db, normalizeDb(cloud.row?.data as DB)), true); // lo guardado en la nube es lo mismo que lo local
  }

  console.log('OK: sincronización (nube simulada)');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
