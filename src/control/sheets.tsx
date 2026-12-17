import React, { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { todayStr } from '../dates';
import { money } from '../money';
import { C } from '../theme';
import { Button, Card, Chips, DateField, Empty, Field, Row, Segmented, Sheet, s } from '../ui';
import { cfg, mensual } from './engine';
import { schedTxt } from './format';
import type { BlockInput, FijoInput, ItemInput, SettingsInput } from './forms';
import type { ControlBloque, ControlData, ControlFijo, ControlFrec, ControlItem, ControlSettings, ControlTipo } from './types';
import { CheckRow, MenuRow } from './ui';

const TIPOS: { value: ControlTipo; label: string }[] = [
  { value: 'gasto', label: 'Gasto' },
  { value: 'ahorro', label: 'Ahorro' },
  { value: 'ingreso', label: 'Ingreso' },
];
const TIPO_COLORS: Record<ControlTipo, string> = { gasto: C.gasto, ahorro: C.tarjeta, ingreso: C.ingreso };
const pagadoLabel = (t: ControlTipo) => (t === 'ingreso' ? 'Ya lo recibí' : t === 'ahorro' ? 'Ya lo aparté' : 'Ya lo pagué');

const FRECS: { value: ControlFrec; label: string }[] = [
  { value: 'pago', label: 'Cada día de pago' },
  { value: 'dias', label: 'Días fijos del mes' },
  { value: 'cada', label: 'Cada cierto número de días' },
  { value: 'anual', label: 'Una vez al año' },
  { value: 'unica', label: 'Una sola vez' },
];

const hintStyle = { color: C.muted, fontSize: 13, marginBottom: 12 } as const;
const errorStyle = { color: C.danger, marginBottom: 8 } as const;

const Err = ({ children }: { children: string }) => (children ? <Text style={errorStyle}>{children}</Text> : null);

/* ------------------------------------------------------------------ */
/* Movimiento (extra, ahorro o ingreso)                                */
/* ------------------------------------------------------------------ */

export function ItemSheet({
  item,
  defaultFecha,
  onSave,
  onDelete,
  onClose,
}: {
  item?: ControlItem;
  defaultFecha: string;
  /** Devuelve un mensaje si no se pudo guardar; si guardó, quien la llama cierra la hoja. */
  onSave: (v: ItemInput) => string | null;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [tipo, setTipo] = useState<ControlTipo>(item?.tipo ?? 'gasto');
  const [nombre, setNombre] = useState(item?.nombre ?? '');
  const [monto, setMonto] = useState(item ? String(item.monto) : '');
  const [fecha, setFecha] = useState(item?.fecha ?? defaultFecha);
  const [noRestar, setNoRestar] = useState(!!item?.noRestar);
  const [pagado, setPagado] = useState(!!item?.pagado);
  const [error, setError] = useState('');

  const save = () => {
    const e = onSave({ nombre, monto, fecha, tipo, pagado, noRestar });
    if (e) setError(e);
  };

  return (
    <Sheet
      visible
      title={item ? 'Editar movimiento' : 'Agregar extra'}
      onClose={onClose}
      footer={
        <>
          {onDelete ? <Button kind="danger" label="Eliminar" onPress={onDelete} /> : null}
          <Button label="Guardar" onPress={save} style={{ flex: 1 }} />
        </>
      }
    >
      <View style={{ marginBottom: 14 }}>
        <Segmented value={tipo} onChange={setTipo} options={TIPOS} colors={TIPO_COLORS} />
      </View>
      <Field label="Nombre" value={nombre} onChangeText={setNombre} placeholder="Ej. Regalo mamá" autoFocus={!item} />
      <Field label="Monto" value={monto} onChangeText={setMonto} keyboardType="decimal-pad" placeholder="0" hint="También puedes sumar, por ejemplo 500+250." />
      <DateField label="Fecha" value={fecha} onChange={setFecha} />
      {tipo !== 'ingreso' ? (
        <CheckRow label="Ya está apartado" hint="No lo restes otra vez: úsalo para pagos que ya fuiste apartando, como la tarjeta." value={noRestar} onChange={setNoRestar} />
      ) : null}
      <CheckRow label={pagadoLabel(tipo)} value={pagado} onChange={setPagado} />
      <Err>{error}</Err>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ */
/* Quincena: editar y menú                                             */
/* ------------------------------------------------------------------ */

export function BlockEditSheet({
  bloque,
  settings,
  onSave,
  onClose,
}: {
  bloque: ControlBloque;
  settings: ControlSettings;
  onSave: (v: BlockInput) => string | null;
  onClose: () => void;
}) {
  const saldo = bloque.tipoBase === 'saldo';
  const [base, setBase] = useState(String(bloque.base));
  const [tasa, setTasa] = useState(bloque.tasa == null ? '' : String(bloque.tasa));
  const [recibido, setRecibido] = useState(bloque.recibido);
  const [error, setError] = useState('');

  return (
    <Sheet
      visible
      title="Editar quincena"
      onClose={onClose}
      footer={
        <Button
          label="Guardar"
          onPress={() => {
            const e = onSave({ base, tasa, recibido });
            if (e) setError(e);
          }}
          style={{ flex: 1 }}
        />
      }
    >
      <Field
        label={saldo ? 'Saldo inicial' : 'Recibo (lo que te pagan)'}
        value={base}
        onChangeText={setBase}
        keyboardType="decimal-pad"
        hint={saldo ? 'Lo que tienes en la cuenta el día que empieza la quincena.' : undefined}
      />
      {!saldo ? <CheckRow label="Ya lo recibí" hint="Es solo una marca para que no se te pase." value={recibido} onChange={setRecibido} /> : null}
      <Field
        label="Diario por día en esta quincena"
        value={tasa}
        onChangeText={setTasa}
        keyboardType="decimal-pad"
        placeholder={`${settings.diario} (el de Ajustes)`}
        hint="Déjalo vacío para usar el de Ajustes."
      />
      <Err>{error}</Err>
    </Sheet>
  );
}

export function BlockMenuSheet({
  onEdit,
  onCopy,
  onFill,
  onDelete,
  onClose,
}: {
  onEdit: () => void;
  onCopy: () => void;
  onFill: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet visible title="Esta quincena" onClose={onClose}>
      <MenuRow label="Editar saldo, recibo o diario" onPress={onEdit} />
      <MenuRow label="Copiar como nota" hint="En el formato de lista de tus Notas" onPress={onCopy} />
      <MenuRow label="Agregar fijos que falten" hint="Revisa tu lista de fijos y repone lo que no esté" onPress={onFill} />
      <MenuRow label="Eliminar esta quincena" danger onPress={onDelete} />
    </Sheet>
  );
}

/* ------------------------------------------------------------------ */
/* Fijos y programados                                                 */
/* ------------------------------------------------------------------ */

export function FijosSheet({
  control,
  note,
  onNew,
  onEdit,
  onClose,
}: {
  control: ControlData;
  /** Aviso de lo último que se hizo (guardar, eliminar): dentro de la hoja, porque un toast quedaría detrás de ella. */
  note?: string;
  onNew: () => void;
  onEdit: (id: string) => void;
  onClose: () => void;
}) {
  const set = cfg(control.settings);
  const m = mensual(control.fijos, set);
  return (
    <Sheet visible title="Fijos y programados" onClose={onClose} footer={<Button label="+ Nuevo fijo" onPress={onNew} style={{ flex: 1 }} />}>
      <Text style={hintStyle}>Lo que pones aquí aparece solo en cada quincena nueva y en las que aún no pasan. Lo ya pagado no cambia.</Text>
      {note ? (
        <View style={{ backgroundColor: C.primarySoft, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12, marginBottom: 12 }}>
          <Text style={{ color: C.primary, fontWeight: '700', fontSize: 13 }}>{note}</Text>
        </View>
      ) : null}
      {control.fijos.length ? (
        <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
          <Card style={{ flex: 1, marginBottom: 0 }}>
            <Text style={{ color: C.muted, fontSize: 12 }}>Fijos al mes</Text>
            <Text style={{ color: C.text, fontSize: 18, fontWeight: '800' }}>≈ {money(m.gasto)}</Text>
          </Card>
          <Card style={{ flex: 1, marginBottom: 0 }}>
            <Text style={{ color: C.muted, fontSize: 12 }}>Ahorro al mes</Text>
            <Text style={{ color: C.tarjeta, fontSize: 18, fontWeight: '800' }}>≈ {money(m.ahorro)}</Text>
          </Card>
        </View>
      ) : null}
      <Card style={{ paddingVertical: 4 }}>
        {control.fijos.length === 0 ? (
          <Empty>Aún no hay fijos. Agrega tu internet, tu renta, tus suscripciones…</Empty>
        ) : (
          control.fijos.map((f) => (
            <Row
              key={f.id}
              onPress={() => onEdit(f.id)}
              left={
                <View style={{ opacity: f.activo === false ? 0.5 : 1 }}>
                  <Text style={{ fontWeight: '600', color: C.text, fontSize: 15 }}>
                    {f.nombre}
                    {f.activo === false ? <Text style={{ color: C.muted, fontWeight: '400' }}>  apagado</Text> : null}
                  </Text>
                  <Text style={{ fontSize: 12, color: C.muted }}>{schedTxt(f, set)}</Text>
                </View>
              }
              right={
                <Text style={{ fontWeight: '800', color: f.tipo === 'ingreso' ? C.ingreso : f.tipo === 'ahorro' ? C.tarjeta : C.text }}>
                  {f.tipo === 'ingreso' ? '+' : ''}
                  {money(f.monto)}
                </Text>
              }
            />
          ))
        )}
      </Card>
    </Sheet>
  );
}

export function FijoSheet({
  fijo,
  onSave,
  onDelete,
  onBack,
  onClose,
}: {
  fijo?: ControlFijo;
  onSave: (v: FijoInput) => string | null;
  onDelete?: () => void;
  onBack: () => void;
  onClose: () => void;
}) {
  const hoy = todayStr();
  const [tipo, setTipo] = useState<ControlTipo>(fijo?.tipo ?? 'gasto');
  const [nombre, setNombre] = useState(fijo?.nombre ?? '');
  const [monto, setMonto] = useState(fijo ? String(fijo.monto) : '');
  const [frec, setFrec] = useState<ControlFrec>(fijo?.frec ?? 'dias');
  const [dias, setDias] = useState((fijo?.dias ?? []).join(', '));
  const [cada, setCada] = useState(String(fijo?.cada ?? 14));
  const [ancla, setAncla] = useState(fijo?.ancla ?? hoy);
  const [fecha, setFecha] = useState(fijo?.fecha ?? hoy);
  const [desde, setDesde] = useState(fijo?.desde ?? '');
  const [hasta, setHasta] = useState(fijo?.hasta ?? '');
  const [activo, setActivo] = useState(fijo ? fijo.activo !== false : true);
  const [error, setError] = useState('');

  const save = () => {
    const e = onSave({ id: fijo?.id, nombre, monto, tipo, frec, dias, cada, ancla, fecha, desde, hasta, activo });
    if (e) setError(e);
  };

  return (
    <Sheet
      visible
      title={fijo ? 'Editar fijo' : 'Nuevo fijo'}
      onClose={onClose}
      footer={
        <>
          <Button kind="ghost" label="Volver" onPress={onBack} />
          {onDelete ? <Button kind="danger" label="Eliminar" onPress={onDelete} /> : null}
          <Button label="Guardar" onPress={save} style={{ flex: 1 }} />
        </>
      }
    >
      <View style={{ marginBottom: 14 }}>
        <Segmented value={tipo} onChange={setTipo} options={TIPOS} colors={TIPO_COLORS} />
      </View>
      <Field label="Nombre" value={nombre} onChangeText={setNombre} placeholder="Ej. Netflix" autoFocus={!fijo} />
      <Field label="Monto" value={monto} onChangeText={setMonto} keyboardType="decimal-pad" placeholder="0" />
      <View style={s.field}>
        <Text style={s.label}>Cuándo</Text>
        <Chips options={FRECS} value={frec} onChange={setFrec} />
      </View>
      {frec === 'dias' ? <Field label="Días del mes" value={dias} onChangeText={setDias} keyboardType="numbers-and-punctuation" placeholder="Ej. 20   o   7, 22" hint="Si el mes no tiene ese día, cae el último." /> : null}
      {frec === 'cada' ? (
        <>
          <Field label="Cada cuántos días" value={cada} onChangeText={setCada} keyboardType="number-pad" />
          <DateField label="Primera fecha" value={ancla} onChange={setAncla} />
        </>
      ) : null}
      {frec === 'anual' || frec === 'unica' ? <DateField label={frec === 'anual' ? 'Fecha (se repite cada año)' : 'Fecha'} value={fecha} onChange={setFecha} /> : null}
      <Field label="Desde (opcional)" value={desde} onChangeText={setDesde} placeholder="AAAA-MM-DD" autoCapitalize="none" autoCorrect={false} />
      <Field label="Hasta (opcional)" value={hasta} onChangeText={setHasta} placeholder="AAAA-MM-DD" autoCapitalize="none" autoCorrect={false} hint="Sirve para algo que termina, como una mensualidad a meses." />
      {fijo ? <CheckRow label="Activo" hint="Si lo apagas, deja de aparecer en las quincenas que vienen." value={activo} onChange={setActivo} /> : null}
      <Err>{error}</Err>
    </Sheet>
  );
}

/* ------------------------------------------------------------------ */
/* Ajustes, respaldo y texto                                           */
/* ------------------------------------------------------------------ */

export function AjustesSheet({
  settings,
  onSave,
  onCopyAll,
  onCopyBackup,
  onRestore,
  onDeleteAll,
  onClose,
}: {
  settings: ControlSettings;
  onSave: (v: SettingsInput) => string | null;
  onCopyAll: () => void;
  onCopyBackup: () => void;
  onRestore: () => void;
  onDeleteAll: () => void;
  onClose: () => void;
}) {
  const [diario, setDiario] = useState(String(settings.diario));
  const [recibo, setRecibo] = useState(String(settings.recibo));
  const [diasPago, setDiasPago] = useState(settings.diasPago.join(', '));
  const [finSemana, setFinSemana] = useState(settings.finSemana === 'viernes');
  const [arrastrar, setArrastrar] = useState(settings.arrastrar);
  const [error, setError] = useState('');

  return (
    <Sheet
      visible
      title="Ajustes del control"
      onClose={onClose}
      footer={
        <Button
          label="Guardar"
          onPress={() => {
            const e = onSave({ diario, recibo, diasPago, finSemana, arrastrar });
            if (e) setError(e);
          }}
          style={{ flex: 1 }}
        />
      }
    >
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Field label="Gasto diario" value={diario} onChangeText={setDiario} keyboardType="decimal-pad" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Recibo por quincena" value={recibo} onChangeText={setRecibo} keyboardType="decimal-pad" />
        </View>
      </View>
      <Field label="Días de pago" value={diasPago} onChangeText={setDiasPago} keyboardType="numbers-and-punctuation" hint="Cambiarlo solo afecta las quincenas que crees después." />
      <CheckRow label="Si cae en fin de semana, pagan el viernes" value={finSemana} onChange={setFinSemana} />
      <CheckRow label="Pasar lo que sobra a la siguiente quincena" hint="Así ves un acumulado que va creciendo." value={arrastrar} onChange={setArrastrar} />
      <Err>{error}</Err>
      <Text style={[s.sectionTitle, { marginTop: 14, marginBottom: 4 }]}>Notas y respaldo</Text>
      <MenuRow label="Copiar todo como nota" hint="Todas las quincenas, en tu formato de lista" onPress={onCopyAll} />
      <MenuRow label="Copiar respaldo" hint="Un texto con todos los datos del control" onPress={onCopyBackup} />
      <MenuRow label="Restaurar respaldo" onPress={onRestore} />
      <MenuRow label="Borrar todo el control" danger onPress={onDeleteAll} />
    </Sheet>
  );
}

export function RestoreSheet({ onRestore, onClose }: { onRestore: (text: string) => string | null; onClose: () => void }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  return (
    <Sheet
      visible
      title="Restaurar respaldo"
      onClose={onClose}
      footer={
        <>
          <Button kind="ghost" label="Cancelar" onPress={onClose} />
          <Button
            kind="danger"
            label="Restaurar"
            onPress={() => {
              if (!text.trim()) return setError('Pega primero el texto del respaldo.');
              const e = onRestore(text);
              if (e) setError(e);
            }}
            style={{ flex: 1 }}
          />
        </>
      }
    >
      <Text style={hintStyle}>
        Pega el texto del respaldo del control: el que copiaste de Ajustes, el de la página anterior o el de toda la app. Reemplaza lo que hay ahora en esta pestaña.
      </Text>
      <TextInput
        value={text}
        onChangeText={setText}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        placeholder="{ ... }"
        placeholderTextColor="#9AA7A3"
        style={[s.input, { minHeight: 160, textAlignVertical: 'top', marginBottom: 10 }]}
      />
      <Err>{error}</Err>
    </Sheet>
  );
}

/** Por si el portapapeles no deja copiar: el texto a la vista para seleccionarlo a mano. */
export function TextSheet({ title, text, onClose }: { title: string; text: string; onClose: () => void }) {
  return (
    <Sheet visible title={title} onClose={onClose} footer={<Button label="Listo" onPress={onClose} style={{ flex: 1 }} />}>
      <Text style={hintStyle}>Mantén presionado el texto, elige “Seleccionar todo” y copia.</Text>
      <TextInput
        value={text}
        onChangeText={() => {}}
        multiline
        autoFocus
        selectTextOnFocus
        autoCapitalize="none"
        autoCorrect={false}
        style={[s.input, { minHeight: 200, textAlignVertical: 'top' }]}
      />
    </Sheet>
  );
}
