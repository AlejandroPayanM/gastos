import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { C } from '../theme';

/** Icono de lista (tres renglones con su punto), dibujado con vistas: sin emojis ni librerías de iconos. */
export function ListIcon({ color, size = 18 }: { color: string; size?: number }) {
  const dot = Math.round(size * 0.2);
  const bar = Math.max(2, Math.round(size * 0.12));
  return (
    <View style={{ width: size, height: size, justifyContent: 'space-between', paddingVertical: Math.round(size * 0.1) }}>
      {[0, 1, 2].map((k) => (
        <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: Math.round(size * 0.14) }}>
          <View style={{ width: dot, height: dot, borderRadius: dot, backgroundColor: color }} />
          <View style={{ flex: 1, height: bar, borderRadius: bar, backgroundColor: color }} />
        </View>
      ))}
    </View>
  );
}

/** Tres puntos para el menú de la quincena. */
export function DotsIcon({ color = C.muted }: { color?: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 3 }}>
      {[0, 1, 2].map((k) => (
        <View key={k} style={{ width: 4, height: 4, borderRadius: 2, backgroundColor: color }} />
      ))}
    </View>
  );
}

/** Círculo para marcar un movimiento como pagado. */
export function CheckCircle({ on, onPress, label, color = C.primary }: { on: boolean; onPress: () => void; label: string; color?: string }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={10}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      accessibilityLabel={label}
      style={[st.circle, on && { backgroundColor: color, borderColor: color }]}
    >
      {on ? <Text style={st.tick}>✓</Text> : null}
    </Pressable>
  );
}

/** Casilla con texto, para las opciones de los formularios. */
export function CheckRow({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable onPress={() => onChange(!value)} accessibilityRole="checkbox" accessibilityState={{ checked: value }} style={st.checkRow}>
      <View style={[st.box, value && { backgroundColor: C.primary, borderColor: C.primary }]}>{value ? <Text style={st.boxTick}>✓</Text> : null}</View>
      <View style={{ flex: 1 }}>
        <Text style={st.checkLabel}>{label}</Text>
        {hint ? <Text style={st.checkHint}>{hint}</Text> : null}
      </View>
    </Pressable>
  );
}

/** Renglón de un menú dentro de una hoja. */
export function MenuRow({ label, hint, onPress, danger }: { label: string; hint?: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [st.menuRow, pressed && { backgroundColor: '#F7FAF9' }]}>
      <Text style={[st.menuLabel, danger && { color: C.danger }]}>{label}</Text>
      {hint ? <Text style={st.menuHint}>{hint}</Text> : null}
    </Pressable>
  );
}

const TONES = {
  warn: { bg: '#FEF3C7', fg: '#B45309' },
  mut: { bg: '#EDF1F0', fg: C.muted },
  sav: { bg: '#EDE9FE', fg: C.tarjeta },
  ok: { bg: '#DCFCE7', fg: C.ingreso },
};

export function Tag({ text, tone }: { text: string; tone: keyof typeof TONES }) {
  return (
    <View style={[st.tag, { backgroundColor: TONES[tone].bg }]}>
      <Text style={[st.tagText, { color: TONES[tone].fg }]}>{text}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  circle: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: '#B8C4C0', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  tick: { color: '#fff', fontSize: 14, fontWeight: '800', marginTop: -1 },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 8, marginBottom: 6 },
  box: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: '#B8C4C0', alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff', marginTop: 1 },
  boxTick: { color: '#fff', fontSize: 14, fontWeight: '800', marginTop: -1 },
  checkLabel: { fontSize: 15, color: C.text },
  checkHint: { fontSize: 12, color: C.muted, marginTop: 2 },
  menuRow: { paddingVertical: 14, paddingHorizontal: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  menuLabel: { fontSize: 16, fontWeight: '600', color: C.text },
  menuHint: { fontSize: 12, color: C.muted, marginTop: 2 },
  tag: { paddingVertical: 1, paddingHorizontal: 7, borderRadius: 8 },
  tagText: { fontSize: 11, fontWeight: '700' },
});
