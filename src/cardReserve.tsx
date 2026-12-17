import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { formatDay } from './dates';
import type { CardPayment } from './finance';
import { money, parseAmount, round2 } from './money';
import { useStore } from './store';
import { C } from './theme';
import { Button, Field, Sheet } from './ui';

/**
 * "Apartar" para un pago de tarjeta que todavía no cae en tu periodo: no mueve dinero, solo lo resta de
 * "Disponible hoy" para que no lo gastes y el pago no llegue de golpe en la quincena donde vence.
 */
export function CardReserveSheet({ payment, perQuincena, onClose }: { payment: CardPayment | undefined; perQuincena?: { amount: number; quincenas: number }; onClose: () => void }) {
  const { db, updateSettings } = useStore();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const key = payment?.key;
  const current = key ? db.settings?.cardReserve?.[key] ?? 0 : 0;

  useEffect(() => {
    setError('');
    setValue(current > 0 ? String(current) : '');
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!payment) return <Sheet visible={false} title="" onClose={onClose}>{null}</Sheet>;

  const save = (amount: number) => {
    const map = { ...(db.settings?.cardReserve ?? {}) };
    if (amount > 0) map[payment.key] = Math.min(round2(amount), payment.amount);
    else delete map[payment.key];
    updateSettings({ cardReserve: map });
    onClose();
  };

  const submit = () => {
    const n = value.trim() ? parseAmount(value) : 0;
    if (!Number.isFinite(n) || n < 0) return setError('Escribe un monto válido');
    save(n);
  };

  return (
    <Sheet
      visible
      title="Apartar para la tarjeta"
      onClose={onClose}
      footer={
        <>
          {current > 0 ? <Button kind="danger" label="Quitar" onPress={() => save(0)} /> : null}
          <Button label="Guardar" onPress={submit} style={{ flex: 1 }} />
        </>
      }
    >
      <Text style={{ fontSize: 17, fontWeight: '800', color: C.text }}>
        <Text style={{ color: payment.account.color }}>● </Text>
        {payment.account.name}
      </Text>
      <Text style={{ color: C.muted, marginBottom: 12 }}>
        Vence {formatDay(payment.due)} · {money(payment.amount)}
      </Text>
      <Field
        label="¿Cuánto apartas ahora?"
        value={value}
        onChangeText={(v) => {
          setValue(v);
          setError('');
        }}
        keyboardType="decimal-pad"
        placeholder="0.00"
        autoFocus
        hint={
          perQuincena && perQuincena.quincenas >= 2
            ? `Para llegar parejo: ≈ ${money(perQuincena.amount)} en cada una de las ${perQuincena.quincenas} quincenas que faltan.`
            : undefined
        }
      />
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
        <Button kind="ghost" small label={`Todo ${money(payment.amount)}`} onPress={() => setValue(String(payment.amount))} />
        <Button kind="ghost" small label={`Mitad ${money(round2(payment.amount / 2))}`} onPress={() => setValue(String(round2(payment.amount / 2)))} />
      </View>
      {error ? <Text style={{ color: C.danger, marginBottom: 8 }}>{error}</Text> : null}
      <Text style={{ fontSize: 12, color: C.muted }}>
        Apartar no mueve dinero: solo lo quita de "Disponible hoy" para que no lo gastes. Si ya lo pasaste a una cajita, no lo apartes aquí otra vez. Al pagar la tarjeta, el apartado deja de contar.
      </Text>
    </Sheet>
  );
}
