import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { colors, radius, space } from '../theme';

export function Button({
  title,
  onPress,
  variant = 'primary',
  loading,
  disabled,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'ghost';
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
}) {
  const primary = variant === 'primary';
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        s.btn,
        primary ? s.btnPrimary : s.btnGhost,
        (disabled || loading) && { opacity: 0.45 },
        pressed && { opacity: 0.75 },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={colors.text} /> : <Text style={s.btnText}>{title}</Text>}
    </Pressable>
  );
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[s.chip, active && s.chipActive]}>
      <Text style={[s.chipText, active && { color: colors.text }]}>{label}</Text>
    </Pressable>
  );
}

/** Minimal slider substitute: −/+ stepper with a value bar (no extra native dependency). */
export function Stepper({
  label,
  value,
  min,
  max,
  step,
  format = (v) => v.toFixed(2),
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const pct = (value - min) / (max - min);
  return (
    <View style={s.stepper}>
      <Text style={s.stepLabel}>{label}</Text>
      <Pressable style={s.stepBtn} onPress={() => onChange(clamp(value - step))}>
        <Text style={s.stepBtnText}>−</Text>
      </Pressable>
      <View style={s.track}>
        <View style={[s.fill, { width: `${pct * 100}%` }]} />
        <Text style={s.stepValue}>{format(value)}</Text>
      </View>
      <Pressable style={s.stepBtn} onPress={() => onChange(clamp(value + step))}>
        <Text style={s.stepBtnText}>+</Text>
      </Pressable>
    </View>
  );
}

export function Row({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: space(2) }, style]}>{children}</View>;
}

const s = StyleSheet.create({
  btn: { height: 50, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space(6) },
  btnPrimary: { backgroundColor: colors.accent },
  btnGhost: { backgroundColor: colors.surfaceHi, borderWidth: 1, borderColor: colors.border },
  btnText: { color: colors.text, fontSize: 15, fontWeight: '600', letterSpacing: 0.3 },
  chip: {
    paddingHorizontal: space(4),
    paddingVertical: space(2),
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  chipActive: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  chipText: { color: colors.textDim, fontSize: 13, fontWeight: '500' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space(2), marginVertical: space(1) },
  stepLabel: { color: colors.textDim, width: 78, fontSize: 13 },
  stepBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceHi,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: { color: colors.text, fontSize: 20, lineHeight: 22 },
  track: {
    flex: 1,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: colors.accentSoft },
  stepValue: { color: colors.text, textAlign: 'center', fontSize: 12, fontVariant: ['tabular-nums'] },
});
