import React, { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { AdjustSheet, type AdjustTarget } from '../adjust';
import { CardReserveSheet } from '../cardReserve';
import { addDays, daysBetween, formatDay, todayStr } from '../dates';
import { confirm } from '../forms';
import { OVERDUE_DAYS, quincenasAntesDe, summarize, todayView, type CardPayment, type FixedOcc } from '../finance';
import { money } from '../money';
import { ReconcileSheet } from '../reconcile';
import { useStore } from '../store';
import { C } from '../theme';
import type { Period } from '../types';
import { Card, Empty, Row, SectionTitle, Segmented } from '../ui';

function Line({ label, value, color, bold, note }: { label: string; value: string; color?: string; bold?: boolean; note?: string }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: bold ? '800' : '500' }}>{label}</Text>
        {note ? <Text style={{ color: C.muted, fontSize: 12 }}>{note}</Text> : null}
      </View>
      <Text style={{ color: color ?? C.text, fontSize: 15, fontWeight: bold ? '800' : '700' }}>{value}</Text>
    </View>
  );
}

function PayButton({ paid, onPress, doneLabel, label }: { paid: boolean; onPress: () => void; doneLabel: string; label: string }) {
  return (
    <Pressable onPress={onPress} style={{ paddingVertical: 7, paddingHorizontal: 12, borderRadius: 10, backgroundColor: paid ? '#DCFCE7' : C.primarySoft }}>
      <Text style={{ fontSize: 12, fontWeight: '700', color: paid ? C.ingreso : C.primary }}>{paid ? `✓ ${doneLabel}` : label}</Text>
    </Pressable>
  );
}

/** Días de adelanto con los que se puede marcar algo sin preguntar (pagar un día antes es normal). */
const EARLY_OK = 3;

export function Resumen({ period }: { period: Period }) {
  const { db, togglePaid, setOverride } = useStore();
  const [adjust, setAdjust] = useState<AdjustTarget | undefined>();
  const [reconcile, setReconcile] = useState(false);
  const [reserveFor, setReserveFor] = useState<CardPayment | undefined>();
  const s = summarize(db, period);
  const today = todayStr();
  const neg = s.disponible < 0;

  // "Hoy": lo que realmente hay en cuentas menos lo que falta por pagar (fijos del periodo y tarjetas
  // que vencen este mes), sin contar ingresos que todavía no marcas como recibidos. Lo que quedó sin
  // marcar en la quincena anterior (un ingreso tardío, un pago vencido) también cuenta.
  const isCurrent = today >= period.start && today <= period.end;
  const tv = todayView(db, period, today, { overdueDays: OVERDUE_DAYS });
  const [view, setView] = useState<'hoy' | 'proyectado'>('hoy');
  const showToday = isCurrent && view === 'hoy';
  const cardList = showToday ? tv.tarjetas : s.pagos;

  // Ritmo: cuánto se puede gastar al día hasta que termine el periodo (la próxima paga en quincena).
  const daysLeft = Math.max(1, daysBetween(today, period.end) + 1);
  const perDay = tv.available > 0 ? tv.available / daysLeft : 0;
  const perDayIncome = tv.withIncome > 0 ? tv.withIncome / daysLeft : 0;
  const estimate = db.settings?.variableEstimate;
  const target = estimate !== undefined && estimate > 0 ? estimate / 15 : undefined; // el estimado es por quincena
  const paceBase = tv.porRecibirTotal > 0 ? perDayIncome : perDay;
  const behind = target !== undefined && paceBase < target;
  const until = period.mode === 'quincena' ? 'la próxima paga' : 'el fin del periodo';

  // Aviso suave: cuadrar el saldo con el banco al menos una vez por semana.
  const lastReconcile = db.settings?.lastReconcile;
  const sinceReconcile = lastReconcile ? daysBetween(lastReconcile, today) : undefined;
  const hasData = db.txs.length > 0 || db.fixed.length > 0 || db.plans.length > 0;
  const showReconcile = isCurrent && hasData && (sinceReconcile === undefined || sinceReconcile >= 7);

  // Marcar algo cuya fecha está lejos mueve dinero hoy: se pide confirmar (evita tocar "recibido" de la quincena que sigue).
  const markFixed = (o: FixedOcc) => {
    const inc = o.fixed.kind === 'ingreso';
    if (!o.paid && o.date > addDays(today, EARLY_OK)) {
      confirm(
        'Esta fecha aún no llega',
        `${o.fixed.name} es del ${formatDay(o.date)}. Si lo marcas ahora, ${money(o.amount)} se ${inc ? 'suma a' : 'resta de'} tu saldo de hoy aunque el dinero todavía no ${inc ? 'haya llegado' : 'haya salido'}.`,
        () => togglePaid(o.key, o.amount),
        inc ? 'Marcar recibido' : 'Marcar pagado',
      );
      return;
    }
    togglePaid(o.key, o.amount);
  };
  const markCard = (p: CardPayment) => {
    if (!p.paid && p.due > addDays(today, EARLY_OK)) {
      confirm(
        'Esta fecha aún no llega',
        `${p.account.name} vence el ${formatDay(p.due)}. Si lo marcas como pagado ahora, ${money(p.amount)} se resta de tu saldo de hoy.`,
        () => togglePaid(p.key, p.amount),
        'Marcar pagado',
      );
      return;
    }
    togglePaid(p.key, p.amount);
  };

  const fixedList = s.occs.filter((o) => !o.onCard);
  const maxCat = Math.max(1, ...s.byCategory.map((c) => c.total));

  return (
    <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 110 }}>
      {isCurrent ? (
        <>
          <Card style={{ backgroundColor: tv.available < 0 ? '#7F1D1D' : C.primary, borderColor: 'transparent' }}>
            <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 13, fontWeight: '600' }}>Disponible hoy</Text>
            <Text style={{ color: '#fff', fontSize: 36, fontWeight: '800', marginVertical: 2 }}>{money(tv.available)}</Text>
            <Text style={{ color: 'rgba(255,255,255,0.9)', fontSize: 13 }}>
              En cuentas {money(tv.cash)} − por pagar {money(tv.fijosTotal + tv.tarjetasTotal + tv.apartado)}
              {tv.apartado > 0 ? ` (incluye ${money(tv.apartado)} apartados)` : ''}
            </Text>
            {tv.available > 0 ? (
              <Text style={{ color: '#fff', fontSize: 14, fontWeight: '800', marginTop: 6 }}>
                ≈ {money(perDay)} al día · {daysLeft} {daysLeft === 1 ? 'día' : 'días'} hasta {until}
              </Text>
            ) : null}
            {tv.available < 0 && tv.porRecibirTotal > 0 ? (
              <Text style={{ color: '#fff', fontSize: 12, fontWeight: '700', marginTop: 6 }}>
                Con tus ingresos por recibir ({money(tv.porRecibirTotal)}) quedarían {money(tv.withIncome)}.
              </Text>
            ) : tv.porRecibirTotal > 0 ? (
              <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 12, marginTop: 6 }}>
                No cuenta {money(tv.porRecibirTotal)} de ingresos que aún no marcas como recibidos.
              </Text>
            ) : null}
            {tv.cash === 0 ? (
              <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 12, marginTop: 6 }}>Pon tu saldo real en Cuentas para que esto sea exacto.</Text>
            ) : null}
          </Card>
          <View style={{ marginBottom: 12 }}>
            <Segmented
              value={view}
              onChange={setView}
              options={[
                { value: 'hoy', label: 'Con lo que tengo hoy' },
                { value: 'proyectado', label: 'Proyectado' },
              ]}
            />
          </View>
          {showReconcile ? (
            <Pressable
              onPress={() => setReconcile(true)}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, backgroundColor: '#FEF3C7', borderRadius: 12, padding: 12, marginBottom: 12 }}
            >
              <Text style={{ flex: 1, color: '#78350F', fontSize: 13 }}>
                {sinceReconcile === undefined ? 'Aún no cuadras tu saldo con el banco.' : `Hace ${sinceReconcile} días que no cuadras tu saldo con el banco.`}
              </Text>
              <Text style={{ color: '#78350F', fontWeight: '800', fontSize: 13 }}>Ajustar saldo ›</Text>
            </Pressable>
          ) : null}
        </>
      ) : (
        <Card style={{ backgroundColor: neg ? '#7F1D1D' : C.primary, borderColor: 'transparent' }}>
          <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 13, fontWeight: '600' }}>Disponible del periodo</Text>
          <Text style={{ color: '#fff', fontSize: 36, fontWeight: '800', marginVertical: 2 }}>{money(s.disponible)}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 13 }}>
            Entradas {money(s.entradas)} − salidas {money(s.salidas)}
          </Text>
          {s.pendiente > 0 ? (
            <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700', marginTop: 8 }}>Por pagar todavía: {money(s.pendiente)}</Text>
          ) : null}
        </Card>
      )}

      {isCurrent && tv.atrasados.length > 0 ? (
        <>
          <SectionTitle>Pendientes de antes</SectionTitle>
          <Card>
            <Text style={{ color: C.muted, fontSize: 12, marginBottom: 4 }}>
              Se quedaron sin marcar y ya cuentan en los números de arriba. Márcalos cuando pasen o descártalos si no aplican.
            </Text>
            {tv.atrasados.map((o) => {
              const inc = o.fixed.kind === 'ingreso';
              return (
                <Row
                  key={o.key}
                  left={
                    <>
                      <Text style={{ fontWeight: '600', color: C.text }}>{o.fixed.name}</Text>
                      <Text style={{ fontSize: 12, color: C.muted }}>
                        {formatDay(o.date)} · {inc ? 'sin confirmar' : 'vencido'}
                      </Text>
                    </>
                  }
                  right={
                    <View style={{ alignItems: 'flex-end', gap: 6 }}>
                      <Text style={{ fontWeight: '800', color: inc ? C.ingreso : C.gasto }}>{money(inc ? o.amount : -o.amount)}</Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <PayButton paid={false} onPress={() => togglePaid(o.key, o.amount)} label={inc ? 'Marcar recibido' : 'Marcar pagado'} doneLabel="" />
                        <Pressable onPress={() => togglePaid(o.key, 0)} style={{ paddingVertical: 7, paddingHorizontal: 12, borderRadius: 10, backgroundColor: C.line }}>
                          <Text style={{ fontSize: 12, fontWeight: '700', color: C.muted }}>Descartar</Text>
                        </Pressable>
                      </View>
                    </View>
                  }
                />
              );
            })}
          </Card>
        </>
      ) : null}

      <SectionTitle>{showToday ? 'Con lo que tengo hoy' : 'Desglose'}</SectionTitle>
      {showToday ? (
        <Card>
          <Line label="En cuentas hoy" value={money(tv.cash)} bold note="saldo real de débito y efectivo" />
          <Line
            label="Pagos fijos pendientes"
            value={money(-tv.fijosTotal)}
            color={C.gasto}
            note={tv.fijos.length ? `${tv.fijos.length} por pagar en ${period.mode === 'mes' ? 'el mes' : 'este periodo'}` : 'nada pendiente'}
          />
          <Line
            label={tv.throughMonth ? 'Tarjetas por pagar este mes' : 'Tarjetas por pagar en este periodo'}
            value={money(-tv.tarjetasTotal)}
            color={C.tarjeta}
            note={tv.tarjetas.length ? 'lo que hay que apartar para sus fechas límite' : tv.throughMonth ? 'ninguna pendiente este mes' : 'ninguna vence en este periodo'}
          />
          {tv.apartado > 0 ? (
            <Line label="Apartado para próximas tarjetas" value={money(-tv.apartado)} color={C.tarjeta} note="no mueve dinero: solo lo quita de lo que puedes gastar" />
          ) : null}
          <View style={{ height: 1, backgroundColor: C.line, marginVertical: 6 }} />
          <Line label="Disponible hoy" value={money(tv.available)} bold color={tv.available < 0 ? C.danger : C.text} />
          <View style={{ height: 1, backgroundColor: C.line, marginVertical: 6 }} />
          <Line label="Ingresos por recibir" value={money(tv.porRecibirTotal, { sign: true })} color={C.ingreso} note="no cuentan hasta que los marques como recibidos" />
          <Line label="Si llegan todos" value={money(tv.withIncome)} bold color={tv.withIncome < 0 ? C.danger : C.text} />
          <View style={{ height: 1, backgroundColor: C.line, marginVertical: 6 }} />
          <Line
            label="Para gastar por día"
            value={`≈ ${money(perDay)}`}
            color={behind ? C.danger : C.text}
            note={[
              `${daysLeft} ${daysLeft === 1 ? 'día' : 'días'} hasta ${until}`,
              tv.porRecibirTotal > 0 ? `con tus ingresos por recibir ≈ ${money(perDayIncome)}` : '',
              target !== undefined ? `tu estimado ≈ ${money(target)}` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          />
        </Card>
      ) : (
      <Card>
        <Line label="Entradas" value={money(s.entradas, { sign: true })} color={C.ingreso} note={s.entradasFijas ? `incluye ${money(s.entradasFijas)} de ingresos fijos` : undefined} />
        <Line label="Salidas (débito / efectivo)" value={money(-s.gastos)} color={C.gasto} />
        <Line label="Imprevistos" value={money(-s.imprevistos)} color={C.imprevisto} />
        <Line label="Pagos fijos" value={money(-s.fijos)} color={C.gasto} note={s.fijosPendientes ? `${money(s.fijosPendientes)} pendientes` : undefined} />
        <Line
          label="Pagos de tarjeta"
          value={money(-s.pagosTarjeta)}
          color={C.tarjeta}
          note={s.pagos.length ? 'calculados según corte y fecha límite' : 'ninguna fecha límite en este periodo'}
        />
        <View style={{ height: 1, backgroundColor: C.line, marginVertical: 6 }} />
        <Line label="Disponible proyectado" value={money(s.disponible)} bold color={neg ? C.danger : C.text} />
        {s.comprasTarjeta > 0 ? (
          <Text style={{ color: C.muted, fontSize: 12, marginTop: 6 }}>
            Además cargaste {money(s.comprasTarjeta)} a tarjetas en este periodo; se pagarán en la fecha límite de su estado de cuenta.
          </Text>
        ) : null}
      </Card>
      )}

      <SectionTitle>{showToday ? (tv.throughMonth ? 'Apartar para tarjetas (vencen este mes)' : 'Apartar para tarjetas (vencen en este periodo)') : 'Pagos de tarjeta'}</SectionTitle>
      <Card>
        {cardList.length === 0 ? (
          <Empty>{showToday ? 'No tienes pagos de tarjeta pendientes en este periodo.' : 'Ninguna tarjeta vence en este periodo.'}</Empty>
        ) : (
          cardList.map((p) => (
            <Row
              key={p.key}
              onPress={() =>
                setAdjust({
                  key: p.key,
                  title: `${p.account.name} · vence ${formatDay(p.due)}`,
                  subtitle: `Corte ${formatDay(p.cut)} · calculado ${money(p.computed)}`,
                  original: p.computed,
                  current: p.amount,
                  adjusted: p.adjusted,
                  paid: p.paid,
                })
              }
              left={
                <>
                  <Text style={{ fontWeight: '700', color: C.text }}>
                    <Text style={{ color: p.account.color }}>● </Text>
                    {p.account.name} · vence {formatDay(p.due)}
                  </Text>
                  <Text style={{ fontSize: 12, color: C.muted }}>
                    Corte {formatDay(p.cut)} · compras {money(p.charges)}
                    {p.plans ? ` + meses/saldos ${money(p.plans)}` : ''}
                    {p.adjusted ? ' · ajustado' : ''}
                    {!p.paid && p.due < today ? ' · vencido' : ''}
                  </Text>
                </>
              }
              right={
                <View style={{ alignItems: 'flex-end', gap: 6 }}>
                  <Text style={{ fontWeight: '800', color: C.tarjeta }}>{money(p.amount)}</Text>
                  <PayButton paid={p.paid} onPress={() => markCard(p)} label="Marcar pagado" doneLabel="Pagado" />
                </View>
              }
            />
          ))
        )}
      </Card>

      {showToday && tv.proximas.length > 0 ? (
        <>
          <SectionTitle>Próximos pagos de tarjeta</SectionTitle>
          <Card>
            <Text style={{ color: C.muted, fontSize: 12, marginBottom: 4 }}>
              Aparta con tiempo lo que puedas para que la quincena donde vencen no pegue de golpe.
            </Text>
            {tv.proximas.map((p) => {
              const reserved = Math.min(db.settings?.cardReserve?.[p.key] ?? 0, p.amount);
              const falta = Math.max(0, p.amount - reserved);
              const quincenas = Math.max(1, quincenasAntesDe(db, today, p.due));
              const each = Math.ceil(falta / quincenas / 50) * 50; // redondeado a $50
              const dias = daysBetween(today, p.due);
              return (
                <Row
                  key={p.key}
                  onPress={() => setReserveFor(p)}
                  left={
                    <>
                      <Text style={{ fontWeight: '700', color: C.text }}>
                        <Text style={{ color: p.account.color }}>● </Text>
                        {p.account.name} · vence {formatDay(p.due)}
                      </Text>
                      <Text style={{ fontSize: 12, color: C.muted }}>
                        {dias === 1 ? 'mañana' : `en ${dias} días`} · {money(p.amount)}
                        {reserved > 0 ? ` · apartado ${money(reserved)}` : ''}
                      </Text>
                      {falta > 0 && quincenas >= 2 ? (
                        <Text style={{ fontSize: 12, color: C.muted }}>
                          Para llegar parejo: ≈ {money(each)} por quincena ({quincenas} quincenas)
                        </Text>
                      ) : null}
                    </>
                  }
                  right={<PayButton paid={reserved >= p.amount} onPress={() => setReserveFor(p)} label={reserved > 0 ? 'Editar' : 'Apartar'} doneLabel="Apartado" />}
                />
              );
            })}
          </Card>
        </>
      ) : null}

      <SectionTitle>Pagos e ingresos fijos</SectionTitle>
      <Card>
        {fixedList.length === 0 ? (
          <Empty>No hay pagos fijos en este periodo.</Empty>
        ) : (
          fixedList.map((o) => {
            const inc = o.fixed.kind === 'ingreso';
            return (
              <Row
                key={o.key}
                onPress={() =>
                  setAdjust({
                    key: o.key,
                    title: o.fixed.name,
                    subtitle: formatDay(o.date),
                    original: o.fixed.amount,
                    current: o.paid ? db.paid[o.key] : o.amount,
                    adjusted: o.adjusted,
                    paid: o.paid,
                  })
                }
                left={
                  <>
                    <Text style={{ fontWeight: '600', color: C.text }}>{o.fixed.name}</Text>
                    <Text style={{ fontSize: 12, color: C.muted }}>
                      {formatDay(o.date)}
                      {o.adjusted ? ' · ajustado' : ''}
                      {!o.paid && o.date < today ? (inc ? ' · sin confirmar' : ' · vencido') : ''}
                    </Text>
                  </>
                }
                right={
                  <View style={{ alignItems: 'flex-end', gap: 6 }}>
                    <Text style={{ fontWeight: '800', color: inc ? C.ingreso : C.gasto }}>{money(inc ? (o.paid ? db.paid[o.key] : o.amount) : -(o.paid ? db.paid[o.key] : o.amount))}</Text>
                    <PayButton paid={o.paid} onPress={() => markFixed(o)} label={inc ? 'Marcar recibido' : 'Marcar pagado'} doneLabel={inc ? 'Recibido' : 'Pagado'} />
                  </View>
                }
              />
            );
          })
        )}
      </Card>

      {s.byCategory.length > 0 ? (
        <>
          <SectionTitle>En qué se va</SectionTitle>
          <Card>
            {s.byCategory.map((c) => (
              <View key={c.category} style={{ marginBottom: 10 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ color: C.text, fontSize: 14 }}>{c.category}</Text>
                  <Text style={{ color: C.text, fontWeight: '700', fontSize: 14 }}>{money(c.total)}</Text>
                </View>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: C.line, marginTop: 4 }}>
                  <View style={{ height: 6, borderRadius: 3, backgroundColor: C.primary, width: `${(c.total / maxCat) * 100}%` }} />
                </View>
              </View>
            ))}
          </Card>
        </>
      ) : null}
      <Text style={{ color: C.muted, fontSize: 12 }}>Toca un pago para ajustar su monto solo en ese periodo.</Text>
      <AdjustSheet target={adjust} onClose={() => setAdjust(undefined)} onSave={setOverride} />
      <ReconcileSheet visible={reconcile} onClose={() => setReconcile(false)} />
      <CardReserveSheet
        payment={reserveFor}
        perQuincena={
          reserveFor
            ? (() => {
                const quincenas = Math.max(1, quincenasAntesDe(db, today, reserveFor.due));
                return { quincenas, amount: Math.ceil(reserveFor.amount / quincenas / 50) * 50 };
              })()
            : undefined
        }
        onClose={() => setReserveFor(undefined)}
      />
    </ScrollView>
  );
}
