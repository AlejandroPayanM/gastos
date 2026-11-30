import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { todayStr } from './dates';
import { accountBalance } from './finance';
import { money, parseAmount, round2 } from './money';
import { uid, useStore } from './store';
import { C } from './theme';
import { Button, Field, Sheet } from './ui';

/**
 * "Ajustar saldo": captura lo que realmente tienes hoy en cada cuenta de débito/efectivo.
 * La diferencia contra lo que calcula la app se guarda como un movimiento "Sin registrar"
 * (gasto si falta dinero, ingreso si sobra), así los gastos chicos que no capturaste
 * quedan reflejados y también alimentan el promedio de gasto del día a día.
 */
export function ReconcileSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { db, saveTx, updateSettings } = useStore();
  const today = todayStr();
  const accounts = db.accounts.filter((a) => a.kind !== 'credito');
  const [real, setReal] = useState<Record<string, string>>({});

  useEffect(() => {
    if (visible) setReal({});
  }, [visible]);

  const rows = accounts.map((a) => {
    const app = accountBalance(db, a, today);
    const txt = real[a.id];
    const val = txt !== undefined && txt.trim() !== '' ? parseAmount(txt) : undefined;
    const diff = val !== undefined && Number.isFinite(val) ? round2(val - app) : 0;
    return { a, app, txt, diff };
  });
  const changes = rows.filter((r) => r.diff !== 0);
  // Si escribiste al menos un saldo real cuenta como "cuadrado hoy", aunque no haya diferencia.
  const typed = rows.some((r) => r.txt !== undefined && r.txt.trim() !== '' && Number.isFinite(parseAmount(r.txt)));
  const hasEfectivo = accounts.some((a) => a.kind === 'efectivo');

  const save = () => {
    if (typed) updateSettings({ lastReconcile: today });
    for (const r of changes) {
      saveTx({
        id: uid(),
        type: r.diff < 0 ? 'gasto' : 'ingreso',
        amount: Math.abs(r.diff),
        concept: r.diff < 0 ? 'Gastos sin registrar' : 'Ajuste de saldo',
        category: 'Sin registrar',
        date: today,
        accountId: r.a.id,
      });
    }
    onClose();
  };

  return (
    <Sheet
      visible={visible}
      title="Ajustar saldo"
      onClose={onClose}
      footer={
        <>
          <Button kind="ghost" label="Cancelar" onPress={onClose} style={{ flex: 1 }} />
          <Button
            label={changes.length ? `Guardar ${changes.length === 1 ? 'ajuste' : 'ajustes'}` : typed ? 'Todo cuadra' : 'Sin cambios'}
            onPress={changes.length || typed ? save : onClose}
            style={{ flex: 1 }}
          />
        </>
      }
    >
      <Text style={{ fontSize: 13, color: C.muted, marginBottom: 12 }}>
        Escribe cuánto tienes de verdad hoy. Si no coincide con la app, la diferencia se guarda como movimiento de hoy para que las cuentas cuadren.
      </Text>
      {rows.map(({ a, app, txt, diff }) => (
        <View key={a.id}>
          <Field
            label={`${a.name} · la app calcula ${money(app)}`}
            value={txt ?? ''}
            onChangeText={(v) => setReal((r) => ({ ...r, [a.id]: v }))}
            keyboardType="decimal-pad"
            placeholder={`Saldo real (${money(app)})`}
            hint={diff === 0 ? undefined : diff < 0 ? `Faltan ${money(-diff)}: se guardan como gasto sin registrar` : `Sobran ${money(diff)}: se guardan como ajuste a favor`}
          />
        </View>
      ))}
      {!hasEfectivo ? (
        <Text style={{ fontSize: 12, color: C.muted }}>
          Tip: si llevas efectivo, agrega una cuenta tipo "Efectivo" en Cuentas para ajustar cada una por separado.
        </Text>
      ) : null}
    </Sheet>
  );
}
