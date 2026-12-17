import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type ScrollViewInstance } from 'react-native';
import { copyToClipboard } from '../control/clipboard';
import {
  blockFin,
  blockForDate,
  calcAll,
  cfg,
  emptyControl,
  exportBackup,
  fillBlock,
  genItems,
  groupByDay,
  hasControlData,
  parseBackup,
  sortItems,
  syncFijo,
  toNotes,
  uid,
} from '../control/engine';
import { dlong, dshort, short } from '../control/format';
import { buildBlock, buildFijo, buildGastado, buildItem, buildSettings, buildStart, type BlockInput, type FijoInput, type ItemInput, type SettingsInput } from '../control/forms';
import { AjustesSheet, BlockEditSheet, BlockMenuSheet, FijoSheet, FijosSheet, ItemSheet, RestoreSheet, TextSheet } from '../control/sheets';
import type { BloqueCalc, ControlBloque, ControlData, ControlItem, ControlSettings } from '../control/types';
import { CheckCircle, DotsIcon, Tag } from '../control/ui';
import { addDays, daysBetween, todayStr } from '../dates';
import { cashNow } from '../finance';
import { confirm } from '../forms';
import { money } from '../money';
import { useStore } from '../store';
import { C } from '../theme';
import { Button, Card, Field, s } from '../ui';

type SheetState =
  | { k: 'item'; bid: string; iid?: string }
  | { k: 'block'; bid: string }
  | { k: 'editBlock'; bid: string }
  | { k: 'fijos' }
  | { k: 'fijo'; id?: string }
  | { k: 'ajustes' }
  | { k: 'restore' }
  | { k: 'text'; title: string; text: string };

const clone = <T,>(o: T): T => JSON.parse(JSON.stringify(o));
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
const byInicio = (a: { inicio: string }, b: { inicio: string }) => (a.inicio < b.inicio ? -1 : a.inicio > b.inicio ? 1 : 0);

/** La quincena que se muestra: la elegida, o la de hoy, o la próxima, o la última. */
function pickSel(list: BloqueCalc[], sel: string | null, hoy: string): string | null {
  if (sel && list.some((c) => c.id === sel)) return sel;
  const cur = list.find((c) => hoy >= c.inicio && hoy <= c.fin) ?? list.find((c) => c.inicio > hoy) ?? list[list.length - 1];
  return cur ? cur.id : null;
}

export function Control() {
  const { db, saveControl } = useStore();
  const hoy = todayStr();
  const control = useMemo(() => db.control ?? emptyControl(), [db.control]);
  const calc = useMemo(() => calcAll(control, hoy), [control, hoy]);
  const set = useMemo(() => cfg(control.settings), [control.settings]);
  // Lo que ya hay en cuentas de débito y efectivo: sirve de saldo de partida al crear la primera quincena.
  const saldoCuentas = useMemo(() => {
    const total = cashNow(db, hoy);
    return total ? String(total) : '';
  }, [db, hoy]);

  const [sel, setSel] = useState<string | null>(null);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [toastMsg, setToastMsg] = useState('');
  const [fijosNote, setFijosNote] = useState('');
  const [how, setHow] = useState(false);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(''), 2600);
  }, []);

  const list = calc.list;
  const selId = pickSel(list, sel, hoy);
  const selIdx = list.findIndex((c) => c.id === selId);
  const bloque = selId ? control.bloques.find((b) => b.id === selId) : undefined;
  const c = selId ? calc.map[selId] : undefined;

  /* ---- la tira de quincenas se desliza sola hasta la elegida ---- */
  const chipsRef = useRef<ScrollViewInstance>(null);
  const chipX = useRef<Record<string, number>>({});
  const scrolledFor = useRef<string | null>(null);
  const scrollToChip = (id: string, animated: boolean) => {
    const x = chipX.current[id];
    if (x == null) return;
    scrolledFor.current = id;
    chipsRef.current?.scrollTo({ x: Math.max(0, x - 48), animated });
  };
  useEffect(() => {
    if (selId && scrolledFor.current !== selId) scrollToChip(selId, true);
  }, [selId]);
  const onChipLayout = (id: string, x: number) => {
    chipX.current[id] = x;
    if (id === selId && scrolledFor.current !== selId) scrollToChip(id, false);
  };

  /* ---- cambios: se copia lo que hay, se modifica la copia y se guarda ---- */
  const edit = (fn: (d: ControlData) => void) => {
    const d = clone(control);
    fn(d);
    saveControl(d);
  };
  const closeSheet = () => setSheet(null);

  const toggle = (bid: string, iid: string) =>
    edit((d) => {
      const it = d.bloques.find((b) => b.id === bid)?.items.find((x) => x.id === iid);
      if (it) it.pagado = !it.pagado;
    });

  const saveItem = (bid: string, iid: string | undefined, v: ItemInput): string | null => {
    const r = buildItem(v);
    if (r.error !== undefined) return r.error;
    const { item } = r;
    const target = blockForDate(control, item.fecha);
    if (!target) return 'Esa fecha no cae en ninguna quincena creada';
    edit((d) => {
      const b = d.bloques.find((x) => x.id === bid);
      const t = d.bloques.find((x) => x.id === target.id);
      if (!b || !t) return;
      const prev = iid ? b.items.find((x) => x.id === iid) : undefined;
      const it: ControlItem = prev ?? { id: uid(), fecha: item.fecha, nombre: item.nombre, monto: item.monto, tipo: item.tipo, pagado: item.pagado };
      Object.assign(it, { nombre: item.nombre, monto: item.monto, fecha: item.fecha, tipo: item.tipo, pagado: item.pagado });
      if (item.noRestar) it.noRestar = true;
      else delete it.noRestar;
      if (t.id !== b.id) {
        b.items = b.items.filter((x) => x.id !== it.id);
        t.items.push(it);
      } else if (!prev) b.items.push(it);
      sortItems(t.items);
    });
    closeSheet();
    if (target.id !== bid) {
      setSel(target.id);
      toast(`Se movió a la quincena del ${dshort(target.inicio)}`);
    }
    return null;
  };

  const deleteItem = (bid: string, iid: string) => {
    const it = control.bloques.find((b) => b.id === bid)?.items.find((x) => x.id === iid);
    if (!it) return;
    confirm('Eliminar movimiento', `${it.nombre} por ${money(it.monto)}. Esta quincena se recalcula sola.`, () => {
      edit((d) => {
        const b = d.bloques.find((x) => x.id === bid);
        if (b) b.items = b.items.filter((x) => x.id !== iid);
      });
      closeSheet();
      toast('Eliminado');
    });
  };

  const saveBlockEdit = (bid: string, v: BlockInput): string | null => {
    const r = buildBlock(v);
    if (r.error !== undefined) return r.error;
    edit((d) => {
      const b = d.bloques.find((x) => x.id === bid);
      if (!b) return;
      b.base = r.base;
      b.tasa = r.tasa;
      if (b.tipoBase === 'recibo') b.recibido = r.recibido;
    });
    closeSheet();
    return null;
  };

  const saveGastado = (bid: string, text: string): string | null => {
    const r = buildGastado(text);
    if (r.error !== undefined) return r.error;
    const actual = control.bloques.find((b) => b.id === bid)?.gastado ?? null;
    if (r.gastado !== actual) {
      edit((d) => {
        const b = d.bloques.find((x) => x.id === bid);
        if (b) b.gastado = r.gastado;
      });
    }
    return null;
  };

  const nextBlock = () => {
    const last = control.bloques.slice().sort(byInicio).pop();
    if (!last) return;
    const inicio = addDays(last.fin, 1);
    const ya = control.bloques.find((b) => b.inicio === inicio);
    if (ya) return setSel(ya.id);
    const fin = blockFin(set, inicio);
    const items = genItems(control.fijos, inicio, fin, set);
    const nb: ControlBloque = { id: `b${inicio}`, inicio, fin, tipoBase: 'recibo', base: set.recibo, recibido: false, tasa: null, gastado: null, items };
    edit((d) => {
      d.bloques.push(nb);
    });
    setSel(nb.id);
    toast(`Quincena del ${dshort(inicio)} lista, con ${items.length} movimientos`);
  };

  const startBlank = (v: { saldo: string; diario: string; recibo: string }): string | null => {
    const r = buildStart(v);
    if (r.error !== undefined) return r.error;
    const settings = cfg({ ...control.settings, diario: r.diario, recibo: r.recibo });
    const inicio = hoy;
    const fin = blockFin(settings, inicio);
    const nb: ControlBloque = { id: `b${inicio}`, inicio, fin, tipoBase: 'saldo', base: r.saldo, recibido: false, tasa: null, gastado: null, items: genItems(control.fijos, inicio, fin, settings) };
    saveControl({ settings, fijos: control.fijos, bloques: [nb] });
    setSel(nb.id);
    return null;
  };

  const fillMissing = (bid: string) => {
    let n = 0;
    edit((d) => {
      const b = d.bloques.find((x) => x.id === bid);
      if (b) n = fillBlock(d, b);
    });
    closeSheet();
    toast(n ? (n === 1 ? 'Se agregó 1 fijo' : `Se agregaron ${n} fijos`) : 'No faltaba ninguno');
  };

  const deleteBlock = (bid: string) => {
    const b = control.bloques.find((x) => x.id === bid);
    if (!b) return;
    confirm(`Eliminar la quincena del ${dshort(b.inicio)}`, 'Se borra con todos sus movimientos. No se puede deshacer.', () => {
      edit((d) => {
        d.bloques = d.bloques.filter((x) => x.id !== bid);
      });
      setSel(null);
      closeSheet();
      toast('Quincena eliminada');
    });
  };

  const saveFijo = (v: FijoInput): string | null => {
    const r = buildFijo(v);
    if (r.error !== undefined) return r.error;
    const nf = r.fijo;
    let changed: string[] = [];
    edit((d) => {
      const old = d.fijos.find((x) => x.id === nf.id) ?? null;
      changed = syncFijo(d, nf, old, hoy);
      if (old) d.fijos[d.fijos.indexOf(old)] = nf;
      else d.fijos.push(nf);
    });
    setFijosNote(changed.length ? `Guardado. Se actualizó ${plural(changed.length, 'quincena', 'quincenas')}` : 'Guardado');
    setSheet({ k: 'fijos' });
    return null;
  };

  const deleteFijo = (id: string) => {
    const f = control.fijos.find((x) => x.id === id);
    if (!f) return;
    confirm(`Eliminar “${f.nombre}”`, 'Se quita de tu lista y de las quincenas que aún no pasan. Lo ya pagado se queda.', () => {
      edit((d) => {
        const old = d.fijos.find((x) => x.id === id);
        if (!old) return;
        syncFijo(d, null, old, hoy);
        d.fijos = d.fijos.filter((x) => x.id !== id);
      });
      setFijosNote(`“${f.nombre}” eliminado`);
      setSheet({ k: 'fijos' });
    });
  };

  const saveAjustes = (v: SettingsInput): string | null => {
    const r = buildSettings(v);
    if (r.error !== undefined) return r.error;
    edit((d) => {
      d.settings = r.settings;
    });
    closeSheet();
    toast('Ajustes guardados');
    return null;
  };

  /* ---- notas y respaldo ---- */
  const notesFor = (ids?: string[]) => {
    const cc = calcAll(control, hoy);
    return control.bloques
      .slice()
      .sort(byInicio)
      .filter((b) => !ids || ids.includes(b.id))
      .map((b) => toNotes(b, cc.map[b.id]))
      .join('\n\n');
  };

  const copyText = async (text: string, msg: string) => {
    closeSheet();
    if (await copyToClipboard(text)) toast(msg);
    else setSheet({ k: 'text', title: 'Copiar texto', text });
  };

  const restoreFrom = (text: string): string | null => {
    const r = parseBackup(text);
    if ('error' in r) return r.error;
    const apply = () => {
      saveControl(r.data);
      setSel(null);
      closeSheet();
      toast('Respaldo cargado');
    };
    if (!hasControlData(control)) apply();
    else
      confirm(
        '¿Reemplazar todo?',
        `Se borra lo que hay ahora y se carga el respaldo (${plural(r.data.bloques.length, 'quincena', 'quincenas')}, ${plural(r.data.fijos.length, 'fijo', 'fijos')}).`,
        apply,
        'Restaurar',
      );
    return null;
  };

  const deleteAll = () =>
    confirm(
      '¿Borrar todo el control?',
      'Se borran tus quincenas, tus fijos y tus ajustes del control, también de la nube. Antes copia un respaldo si quieres conservarlos.',
      () => {
        saveControl(emptyControl());
        setSel(null);
        closeSheet();
        toast('Todo borrado');
      },
      'Borrar todo',
    );

  /* ---- lo que se dibuja ---- */
  const sItem = sheet?.k === 'item' && sheet.iid ? control.bloques.find((b) => b.id === sheet.bid)?.items.find((x) => x.id === sheet.iid) : undefined;
  const sBlock = sheet && (sheet.k === 'block' || sheet.k === 'editBlock') ? control.bloques.find((b) => b.id === sheet.bid) : undefined;
  const sFijo = sheet?.k === 'fijo' && sheet.id ? control.fijos.find((f) => f.id === sheet.id) : undefined;

  return (
    <View style={{ flex: 1 }}>
      <View style={st.top}>
        <View style={st.tools}>
          <Button
            kind="ghost"
            small
            label="Fijos y programados"
            onPress={() => {
              setFijosNote('');
              setSheet({ k: 'fijos' });
            }}
            style={{ flex: 1 }}
          />
          <Button kind="ghost" small label="Ajustes" onPress={() => setSheet({ k: 'ajustes' })} />
        </View>
        {list.length ? (
          <ScrollView ref={chipsRef} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.chips}>
            {list.map((cc) => {
              const on = cc.id === selId;
              const cur = hoy >= cc.inicio && hoy <= cc.fin;
              const neg = cc.sobra < 0;
              return (
                <Pressable
                  key={cc.id}
                  onLayout={(e) => onChipLayout(cc.id, e.nativeEvent.layout.x)}
                  onPress={() => setSel(cc.id)}
                  accessibilityLabel={`Quincena del ${dshort(cc.inicio)}`}
                  style={[st.chip, on && st.chipOn]}
                >
                  {cur ? <View style={[st.curDot, on && { backgroundColor: '#fff' }]} /> : null}
                  <Text style={[st.chipLabel, on && { color: '#fff' }]}>{dshort(cc.inicio)}</Text>
                  <Text style={[st.chipSub, { color: on ? '#fff' : neg ? C.danger : C.ingreso }]}>
                    {neg ? '−' : '+'}${short(cc.sobra)}
                  </Text>
                </Pressable>
              );
            })}
            <Pressable style={[st.chip, st.chipAdd]} onPress={nextBlock} accessibilityLabel="Crear la siguiente quincena">
              <Text style={st.chipAddText}>+</Text>
            </Pressable>
          </ScrollView>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
        {!c || !bloque || !selId ? (
          <Onboarding saldoInicial={saldoCuentas} settings={set} onStart={startBlank} onRestore={() => setSheet({ k: 'restore' })} />
        ) : (
          <>
            <BlockCard
              bloque={bloque}
              c={c}
              hoy={hoy}
              onMenu={() => setSheet({ k: 'block', bid: selId })}
              onEditBase={() => setSheet({ k: 'editBlock', bid: selId })}
              onToggle={(iid) => toggle(selId, iid)}
              onEditItem={(iid) => setSheet({ k: 'item', bid: selId, iid })}
            />
            <Card>
              <SumRow label={c.tipoBase === 'saldo' ? 'Saldo inicial' : 'Recibo'} value={money(c.base)} />
              {c.ingresos ? <SumRow label="+ Ingresos extra" value={money(c.ingresos)} /> : null}
              {c.fijos ? <SumRow sub label="− Fijos" value={money(c.fijos)} /> : null}
              {c.extras ? <SumRow sub label="− Extras" value={money(c.extras)} /> : null}
              {c.ahorro ? <SumRow sub label="− Ahorro" value={money(c.ahorro)} /> : null}
              <View style={st.line} />
              <BigRow label="Resta" value={money(c.resta)} />
              <SumRow label={c.real ? '− Diario real' : `− Diario · ${c.dias} × ${money(c.tasa)}`} value={money(c.usado)} />
              {c.tipoBase === 'saldo' && !c.real ? (
                <Text style={st.hint}>
                  Cuenta del {dshort(addDays(c.inicio, 1))} al {dshort(c.fin)}: el saldo ya trae lo gastado hoy.
                </Text>
              ) : null}
              {c.cerrable ? <CloseInput key={bloque.id} gastado={bloque.gastado} plan={c.plan} onCommit={(t) => saveGastado(bloque.id, t)} /> : null}
              <View style={st.line} />
              <BigRow label={`Sobra${c.real ? ' real' : ''}`} value={money(c.sobra)} color={c.sobra < 0 ? C.danger : C.ingreso} />
              {c.sobra < 0 ? <Text style={st.hint}>Te pasas por {money(-c.sobra)}. Baja el diario, pospón un extra o mueve un pago a otra quincena.</Text> : null}
              {selIdx > 0 && set.arrastrar ? (
                <>
                  <SumRow label="+ Acumulado anterior" value={money(c.previo)} />
                  <BigRow small label="Acumulado" value={money(c.acum)} />
                </>
              ) : null}
              <Pressable onPress={() => setHow(!how)} hitSlop={8}>
                <Text style={st.how}>{how ? 'Ocultar cómo se calcula' : '¿Cómo se calcula?'}</Text>
              </Pressable>
              {how ? (
                <Text style={st.hint}>
                  Resta = saldo o recibo, menos todo lo de la lista (fijos, extras y ahorro), más los ingresos extra. Diario = días de la quincena por tu gasto diario. Sobra = Resta menos Diario. Lo marcado como “ya apartado” se
                  muestra pero no se vuelve a restar.
                </Text>
              ) : null}
            </Card>
            {selIdx === list.length - 1 ? (
              <Pressable style={st.next} onPress={nextBlock}>
                <View style={{ flex: 1 }}>
                  <Text style={st.nextTitle}>Crear la siguiente quincena</Text>
                  <Text style={st.nextSub}>
                    {dshort(addDays(c.fin, 1))} → {dshort(blockFin(set, addDays(c.fin, 1)))}, con tus fijos
                  </Text>
                </View>
                <Text style={st.nextPlus}>+</Text>
              </Pressable>
            ) : null}
          </>
        )}
      </ScrollView>

      {selId ? (
        <Pressable style={st.fab} onPress={() => setSheet({ k: 'item', bid: selId })} accessibilityLabel="Agregar un extra">
          <Text style={st.fabPlus}>+</Text>
          <Text style={st.fabText}>Extra</Text>
        </Pressable>
      ) : null}

      {toastMsg ? (
        <View pointerEvents="none" style={st.toastWrap}>
          <Text style={st.toast}>{toastMsg}</Text>
        </View>
      ) : null}

      {sheet?.k === 'item' && bloque ? (
        <ItemSheet
          key={`${sheet.bid}/${sheet.iid ?? 'nuevo'}`}
          item={sItem}
          defaultFecha={hoy >= bloque.inicio && hoy <= bloque.fin ? hoy : bloque.inicio}
          onSave={(v) => saveItem(sheet.bid, sheet.iid, v)}
          onDelete={sItem ? () => deleteItem(sheet.bid, sItem.id) : undefined}
          onClose={closeSheet}
        />
      ) : null}
      {sheet?.k === 'block' && sBlock ? (
        <BlockMenuSheet
          onEdit={() => setSheet({ k: 'editBlock', bid: sBlock.id })}
          onCopy={() => copyText(notesFor([sBlock.id]), 'Quincena copiada')}
          onFill={() => fillMissing(sBlock.id)}
          onDelete={() => deleteBlock(sBlock.id)}
          onClose={closeSheet}
        />
      ) : null}
      {sheet?.k === 'editBlock' && sBlock ? <BlockEditSheet bloque={sBlock} settings={set} onSave={(v) => saveBlockEdit(sBlock.id, v)} onClose={closeSheet} /> : null}
      {sheet?.k === 'fijos' ? <FijosSheet control={control} note={fijosNote} onNew={() => setSheet({ k: 'fijo' })} onEdit={(id) => setSheet({ k: 'fijo', id })} onClose={closeSheet} /> : null}
      {sheet?.k === 'fijo' ? (
        <FijoSheet
          key={sheet.id ?? 'nuevo'}
          fijo={sFijo}
          onSave={saveFijo}
          onDelete={sFijo ? () => deleteFijo(sFijo.id) : undefined}
          onBack={() => setSheet({ k: 'fijos' })}
          onClose={closeSheet}
        />
      ) : null}
      {sheet?.k === 'ajustes' ? (
        <AjustesSheet
          settings={set}
          onSave={saveAjustes}
          onCopyAll={() => copyText(notesFor(), 'Todo copiado')}
          onCopyBackup={() => copyText(exportBackup(control), 'Respaldo copiado')}
          onRestore={() => setSheet({ k: 'restore' })}
          onDeleteAll={deleteAll}
          onClose={closeSheet}
        />
      ) : null}
      {sheet?.k === 'restore' ? <RestoreSheet onRestore={restoreFrom} onClose={closeSheet} /> : null}
      {sheet?.k === 'text' ? <TextSheet title={sheet.title} text={sheet.text} onClose={closeSheet} /> : null}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Piezas                                                              */
/* ------------------------------------------------------------------ */

function Onboarding({
  saldoInicial,
  settings,
  onStart,
  onRestore,
}: {
  saldoInicial: string;
  settings: ControlSettings;
  onStart: (v: { saldo: string; diario: string; recibo: string }) => string | null;
  onRestore: () => void;
}) {
  const [saldo, setSaldo] = useState(saldoInicial);
  const [diario, setDiario] = useState(String(settings.diario));
  const [recibo, setRecibo] = useState(String(settings.recibo));
  const [error, setError] = useState('');
  return (
    <Card>
      <Text style={st.h2}>Empieza tu control</Text>
      <Text style={st.p}>
        Escribe cuánto tienes hoy en la cuenta y se arma tu primera quincena. Después agrega tus gastos fijos con el botón de arriba, y cada quincena nueva sale sola.
      </Text>
      <Field
        label="Saldo de hoy en tu cuenta"
        value={saldo}
        onChangeText={setSaldo}
        keyboardType="decimal-pad"
        placeholder="0"
        hint={saldoInicial ? 'Es la suma de tus cuentas de débito y efectivo. Cámbialo si quieres.' : undefined}
      />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Field label="Gasto diario" value={diario} onChangeText={setDiario} keyboardType="decimal-pad" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Recibo por quincena" value={recibo} onChangeText={setRecibo} keyboardType="decimal-pad" />
        </View>
      </View>
      {error ? <Text style={st.err}>{error}</Text> : null}
      <Button
        label="Crear mi primera quincena"
        onPress={() => {
          const e = onStart({ saldo, diario, recibo });
          if (e) setError(e);
        }}
      />
      <Button kind="ghost" label="Restaurar desde un respaldo" onPress={onRestore} style={{ marginTop: 8 }} />
    </Card>
  );
}

function BlockCard({
  bloque,
  c,
  hoy,
  onMenu,
  onEditBase,
  onToggle,
  onEditItem,
}: {
  bloque: ControlBloque;
  c: BloqueCalc;
  hoy: string;
  onMenu: () => void;
  onEditBase: () => void;
  onToggle: (iid: string) => void;
  onEditItem: (iid: string) => void;
}) {
  const cur = hoy >= c.inicio && hoy <= c.fin;
  const kick = cur ? 'Quincena actual' : c.fin < hoy ? 'Quincena pasada' : 'Próxima quincena';
  let meta = `${c.dias} días de diario`;
  if (cur) {
    const d = daysBetween(hoy, addDays(c.fin, 1));
    meta = d === 1 ? 'Mañana es el próximo pago' : `Faltan ${d} días para el próximo pago`;
  }
  const groups = groupByDay(bloque.items);
  return (
    <Card>
      <View style={st.bhead}>
        <View style={{ flex: 1 }}>
          <Text style={st.kick}>{kick}</Text>
          <Text style={st.btitle}>
            {dshort(c.inicio)} → {dshort(c.fin)}
          </Text>
          <Text style={st.meta}>{meta}</Text>
        </View>
        <Pressable onPress={onMenu} hitSlop={10} accessibilityLabel="Más opciones de esta quincena" style={st.more}>
          <DotsIcon />
        </Pressable>
      </View>

      <Pressable style={st.base} onPress={onEditBase} accessibilityLabel="Editar saldo o recibo">
        <Text style={st.baseLabel}>{c.tipoBase === 'saldo' ? 'Saldo inicial' : 'Recibo'}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {bloque.recibido && c.tipoBase === 'recibo' ? <Tag tone="ok" text="recibido" /> : null}
          <Text style={st.baseValue}>{money(c.base)}</Text>
          <Text style={st.editHint}>Editar</Text>
        </View>
      </Pressable>

      <View style={st.progress}>
        <Text style={st.progText}>
          Pagado <Text style={st.progBold}>{money(c.pagado)}</Text>
        </Text>
        <Text style={st.progText}>
          Por pagar <Text style={st.progBold}>{money(c.porPagar)}</Text>
        </Text>
        {c.porRecibir ? (
          <Text style={st.progText}>
            Por recibir <Text style={st.progBold}>{money(c.porRecibir)}</Text>
          </Text>
        ) : null}
      </View>

      {groups.length === 0 ? (
        <Text style={st.empty}>Todavía no hay movimientos. Toca “Extra” para agregar uno, o agrega tus fijos desde el botón de arriba.</Text>
      ) : (
        groups.map((g) => (
          <View key={g.fecha} style={st.day}>
            <View style={[st.dayHead, g.fecha === hoy && st.dayHeadToday]}>
              <Text style={st.dayText}>{dlong(g.fecha)}</Text>
              {g.fecha === hoy ? <Text style={st.todayBadge}>hoy</Text> : null}
            </View>
            {g.items.map((it) => (
              <ItemRow key={it.id} it={it} hoy={hoy} onToggle={() => onToggle(it.id)} onEdit={() => onEditItem(it.id)} />
            ))}
          </View>
        ))
      )}
    </Card>
  );
}

function ItemRow({ it, hoy, onToggle, onEdit }: { it: ControlItem; hoy: string; onToggle: () => void; onEdit: () => void }) {
  const late = !it.pagado && !it.noRestar && it.fecha < hoy;
  const color = it.noRestar ? C.muted : it.tipo === 'ingreso' ? C.ingreso : it.tipo === 'ahorro' ? C.tarjeta : C.text;
  return (
    <View style={[st.item, it.pagado && { opacity: 0.55 }]}>
      <CheckCircle on={it.pagado} onPress={onToggle} label={`${it.pagado ? 'Desmarcar' : 'Marcar'} ${it.nombre}`} />
      <Pressable style={st.itemBody} onPress={onEdit}>
        <View style={{ flex: 1 }}>
          <Text style={[st.itemName, it.pagado && { textDecorationLine: 'line-through' }]}>
            {it.fijoId ? <Text style={st.repeat}>↻ </Text> : null}
            {it.nombre}
          </Text>
          <View style={st.tags}>
            {late ? <Tag tone="warn" text={it.tipo === 'ingreso' ? 'por recibir' : 'atrasado'} /> : null}
            {it.noRestar ? <Tag tone="mut" text="ya apartado" /> : null}
            {it.tipo === 'ahorro' && !it.noRestar ? <Tag tone="sav" text="ahorro" /> : null}
            {it.tipo === 'ingreso' ? <Tag tone="ok" text="ingreso" /> : null}
          </View>
        </View>
        <Text style={[st.amount, { color }]}>
          {it.tipo === 'ingreso' ? '+' : ''}
          {money(it.monto)}
        </Text>
      </Pressable>
    </View>
  );
}

function SumRow({ label, value, sub }: { label: string; value: string; sub?: boolean }) {
  return (
    <View style={st.srow}>
      <Text style={[st.srowL, sub && { paddingLeft: 12 }]}>{label}</Text>
      <Text style={st.srowV}>{value}</Text>
    </View>
  );
}

function BigRow({ label, value, color, small }: { label: string; value: string; color?: string; small?: boolean }) {
  return (
    <View style={st.bigrow}>
      <Text style={[st.bigL, small && { fontSize: 14 }]}>{label}</Text>
      <Text style={[st.bigV, small && { fontSize: 16 }, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

/** Lo que de verdad se gastó en el día a día, una vez que la quincena terminó. */
function CloseInput({ gastado, plan, onCommit }: { gastado: number | null; plan: number; onCommit: (text: string) => string | null }) {
  const [txt, setTxt] = useState(gastado == null ? '' : String(gastado));
  const [err, setErr] = useState('');
  const commit = () => setErr(onCommit(txt) ?? '');
  return (
    <View style={st.close}>
      <Text style={s.label}>Lo que gasté en el día a día (opcional)</Text>
      <TextInput
        value={txt}
        onChangeText={setTxt}
        onBlur={commit}
        onSubmitEditing={commit}
        keyboardType="decimal-pad"
        placeholder={`Plan: ${money(plan)}`}
        placeholderTextColor="#9AA7A3"
        style={s.input}
      />
      {err ? <Text style={st.err}>{err}</Text> : <Text style={st.hint}>La quincena ya terminó: escribe lo real y lo que sobró de verdad pasa a la siguiente.</Text>}
    </View>
  );
}

const st = StyleSheet.create({
  top: { paddingHorizontal: 16, paddingBottom: 4, gap: 10 },
  tools: { flexDirection: 'row', gap: 8 },
  chips: { gap: 8, paddingRight: 16, alignItems: 'stretch' },
  chip: { minWidth: 62, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: C.primary, borderColor: C.primary },
  chipAdd: { minWidth: 44, backgroundColor: C.primarySoft, borderColor: C.primarySoft },
  chipAddText: { fontSize: 22, fontWeight: '700', color: C.primary, marginTop: -2 },
  chipLabel: { fontSize: 13, fontWeight: '800', color: C.text },
  chipSub: { fontSize: 12, fontWeight: '700' },
  curDot: { position: 'absolute', top: 5, right: 6, width: 6, height: 6, borderRadius: 3, backgroundColor: C.primary },

  h2: { fontSize: 18, fontWeight: '800', color: C.text, marginBottom: 6 },
  p: { fontSize: 14, color: C.muted, marginBottom: 14 },
  err: { color: C.danger, marginBottom: 8, fontSize: 13 },
  hint: { fontSize: 12, color: C.muted, marginTop: 6 },
  empty: { color: C.muted, textAlign: 'center', paddingVertical: 18, fontSize: 14 },

  bhead: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 10 },
  kick: { fontSize: 11, fontWeight: '800', color: C.primary, textTransform: 'uppercase', letterSpacing: 0.6 },
  btitle: { fontSize: 22, fontWeight: '800', color: C.text },
  meta: { fontSize: 13, color: C.muted, marginTop: 2 },
  more: { width: 40, height: 36, borderRadius: 12, backgroundColor: '#F3F5F4', alignItems: 'center', justifyContent: 'center' },
  base: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#F7FAF9', borderRadius: 12, paddingVertical: 11, paddingHorizontal: 12, borderWidth: 1, borderColor: C.line },
  baseLabel: { fontSize: 14, fontWeight: '600', color: C.muted },
  baseValue: { fontSize: 18, fontWeight: '800', color: C.text },
  editHint: { fontSize: 12, fontWeight: '700', color: C.primary },
  progress: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, paddingVertical: 10 },
  progText: { fontSize: 13, color: C.muted },
  progBold: { fontWeight: '800', color: C.text },

  day: { marginTop: 6 },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4, paddingHorizontal: 2 },
  dayHeadToday: { backgroundColor: C.primarySoft, borderRadius: 8, paddingHorizontal: 8 },
  dayText: { fontSize: 12, fontWeight: '800', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 },
  todayBadge: { fontSize: 11, fontWeight: '800', color: '#fff', backgroundColor: C.primary, borderRadius: 8, paddingHorizontal: 7, overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  itemBody: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  itemName: { fontSize: 15, fontWeight: '600', color: C.text },
  repeat: { color: C.muted, fontWeight: '700' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 3 },
  amount: { fontSize: 15, fontWeight: '800' },

  srow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  srowL: { fontSize: 14, color: C.muted },
  srowV: { fontSize: 14, fontWeight: '700', color: C.text },
  line: { height: StyleSheet.hairlineWidth, backgroundColor: C.line, marginVertical: 8 },
  bigrow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', paddingVertical: 4 },
  bigL: { fontSize: 16, fontWeight: '800', color: C.text },
  bigV: { fontSize: 22, fontWeight: '800', color: C.text },
  close: { marginTop: 10 },
  how: { fontSize: 13, fontWeight: '700', color: C.primary, marginTop: 12 },

  next: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.primary, backgroundColor: C.primarySoft },
  nextTitle: { fontSize: 15, fontWeight: '800', color: C.primary },
  nextSub: { fontSize: 12, color: C.muted, marginTop: 2 },
  nextPlus: { fontSize: 28, fontWeight: '700', color: C.primary },

  fab: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    height: 48,
    paddingHorizontal: 18,
    borderRadius: 24,
    backgroundColor: C.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  fabPlus: { color: '#fff', fontSize: 24, fontWeight: '600', marginTop: -2 },
  fabText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  toastWrap: { position: 'absolute', left: 16, right: 16, bottom: 76, alignItems: 'center' },
  toast: { backgroundColor: '#0F1B18', color: '#fff', paddingVertical: 10, paddingHorizontal: 16, borderRadius: 20, fontSize: 14, overflow: 'hidden', textAlign: 'center' },
});
