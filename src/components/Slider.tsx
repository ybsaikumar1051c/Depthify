import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';
import { colors, space } from '../theme';

/** Dependency-free slider: drag anywhere on the track. */
export function Slider({
  label,
  value,
  min,
  max,
  step = 0,
  format = (v) => v.toFixed(2),
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}) {
  const [width, setWidth] = useState(1);
  const ref = useRef({ width, min, max, step, onChange });
  ref.current = { width, min, max, step, onChange };

  const responder = useMemo(() => {
    const set = (x: number) => {
      const r = ref.current;
      let v = r.min + (Math.min(Math.max(x, 0), r.width) / r.width) * (r.max - r.min);
      if (r.step > 0) v = Math.round(v / r.step) * r.step;
      r.onChange(Math.min(r.max, Math.max(r.min, Number(v.toFixed(4)))));
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => set(e.nativeEvent.locationX),
      onPanResponderMove: (e) => set(e.nativeEvent.locationX),
    });
  }, []);

  const pct = Math.min(1, Math.max(0, (value - min) / (max - min)));
  return (
    <View style={s.row}>
      <Text style={s.label}>{label}</Text>
      <View style={s.trackWrap} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} {...responder.panHandlers}>
        <View style={s.track} pointerEvents="none">
          <View style={[s.fill, { width: `${pct * 100}%` }]} />
        </View>
        <View style={[s.thumb, { left: pct * width - 10 }]} pointerEvents="none" />
      </View>
      <Text style={s.value}>{format(value)}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space(3), marginVertical: space(1.5) },
  label: { color: colors.textDim, width: 84, fontSize: 13 },
  trackWrap: { flex: 1, height: 36, justifyContent: 'center' },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.surfaceHi, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: colors.accent },
  thumb: {
    position: 'absolute',
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#fff',
    top: 8,
  },
  value: { color: colors.text, width: 52, textAlign: 'right', fontSize: 12, fontVariant: ['tabular-nums'] },
});
