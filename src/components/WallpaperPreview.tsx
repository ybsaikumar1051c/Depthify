import React, { useMemo, useRef, useState } from 'react';
import { Animated, GestureResponderEvent, Image, PanResponder, StyleSheet, View } from 'react-native';
import Svg, { Circle, Line, Polyline } from 'react-native-svg';
import { fileUri, type Stroke, type WallpaperConfig } from '../../modules/depthify-native';
import { clockBox, computeLayout, dateBox, photoRect } from '../clockLayout';
import { LAYER_FACTOR, MAX_SHIFT } from '../clockStyles';
import { useTilt } from '../hooks/useTilt';
import { colors } from '../theme';
import { ClockLayer } from './ClockLayer';

export type PreviewMode = 'wallpaper' | 'depth' | 'mask';

type Props = {
  width: number;
  height: number;
  image: { width: number; height: number };
  layers: { source: string; mid?: string; foreground?: string; depth?: string };
  config: WallpaperConfig;
  mode: PreviewMode;
  brush?: { mode: 'brush' | 'erase'; sizePx: number };
  onStroke?: (stroke: Stroke) => void;
  /** When set, drag = move clock/date, pinch = resize, two-finger twist = rotate. */
  onConfigChange?: (c: WallpaperConfig) => void;
  /** Keep a free-floating date from landing on top of the clock. */
  preventDateOverlap?: boolean;
  /** 'photo': drag pans the photo and pinch zooms it, instead of moving the clock. */
  gestureTarget?: 'clock' | 'photo';
};

const touches = (e: GestureResponderEvent) => e.nativeEvent.touches ?? [];
const dist = (t: readonly { pageX: number; pageY: number }[]) => Math.hypot(t[1].pageX - t[0].pageX, t[1].pageY - t[0].pageY);
const angle = (t: readonly { pageX: number; pageY: number }[]) =>
  (Math.atan2(t[1].pageY - t[0].pageY, t[1].pageX - t[0].pageX) * 180) / Math.PI;

/**
 * Live preview that mirrors DepthRenderer.kt: background → mid → clock → subject (→ clock again for overlap < 1),
 * with gyroscope parallax. In 'mask' mode finger drags become brush/erase strokes.
 */
export function WallpaperPreview(props: Props) {
  const { width, height, image, layers, config, mode, brush, onStroke, onConfigChange } = props;
  const parallax = mode === 'wallpaper' && config.parallax.enabled && !onConfigChange;
  const tilt = useTilt(parallax);

  // Cover-fit geometry (identical to the renderer); also maps touches to image coordinates.
  const { left, top, dw, dh } = photoRect(config, image, width, height);
  const shift = width * MAX_SHIFT * config.parallax.strength;

  const move = (f: number) => ({
    transform: [
      { translateX: Animated.multiply(tilt.x, shift * f) },
      { translateY: Animated.multiply(tilt.y, shift * f) },
    ],
  });
  const imgStyle = { position: 'absolute' as const, left, top, width: dw, height: dh };

  // ---------- brush capture ----------
  const [live, setLive] = useState<number[]>([]);
  const points = useRef<number[]>([]);
  const latest = useRef(props);
  latest.current = props;

  const brushResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: (e) => {
          points.current = [e.nativeEvent.locationX, e.nativeEvent.locationY];
          setLive([...points.current]);
        },
        onPanResponderMove: (e) => {
          const { locationX, locationY } = e.nativeEvent;
          const p = points.current;
          if (Math.hypot(locationX - p[p.length - 2], locationY - p[p.length - 1]) < 3) return;
          p.push(locationX, locationY);
          setLive([...p]);
        },
        onPanResponderRelease: () => {
          const b = latest.current.brush;
          const p = points.current;
          setLive([]);
          if (!b || p.length < 2) return;
          const norm: number[] = [];
          for (let i = 0; i < p.length; i += 2) norm.push((p[i] - left) / dw, (p[i + 1] - top) / dh);
          latest.current.onStroke?.({ mode: b.mode, size: b.sizePx / dw, hardness: 0.75, points: norm });
        },
      }),
    [left, top, dw, dh]
  );

  // ---------- clock / date gestures ----------
  const [guide, setGuide] = useState(false);
  const g = useRef<{
    target: 'clock' | 'date' | 'photo';
    start: WallpaperConfig;
    d0?: number;
    a0?: number;
    pinchStart?: WallpaperConfig;
  } | null>(null);

  const clockResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => {
          const cfg = latest.current.config;
          if (latest.current.gestureTarget === 'photo') {
            g.current = { target: 'photo', start: cfg };
            return;
          }
          const L = computeLayout(cfg, width, height);
          const { locationX: x, locationY: y } = e.nativeEvent;
          const db = dateBox(cfg, L, width);
          const pad = 16;
          const onDate =
            cfg.date.show && !cfg.date.attached &&
            x > db.left - pad && x < db.right + pad && y > db.top - pad && y < db.bottom + pad;
          g.current = { target: onDate ? 'date' : 'clock', start: cfg };
        },
        onPanResponderMove: (e, gs) => {
          const st = g.current;
          const cb = latest.current.onConfigChange;
          if (!st || !cb) return;
          const t = touches(e);
          if (t.length >= 2) {
            // pinch to resize + twist to rotate (clock only)
            if (st.d0 === undefined) {
              st.d0 = dist(t);
              st.a0 = angle(t);
              st.pinchStart = latest.current.config;
            }
            const base = st.pinchStart!;
            const k = dist(t) / Math.max(1, st.d0);
            if (st.target === 'photo') {
              cb({ ...base, image: { ...base.image, scale: Math.min(5, Math.max(0.4, base.image.scale * k)) } });
              return;
            }
            let rot = base.clock.rotation + (angle(t) - st.a0!);
            rot = ((rot + 540) % 360) - 180;
            if (Math.abs(rot) < 4) rot = 0; // snap upright
            cb({
              ...base,
              clock: { ...base.clock, size: Math.min(1.1, Math.max(0.05, base.clock.size * k)), rotation: Math.round(rot) },
            });
            return;
          }
          if (st.d0 !== undefined) return; // ignore the leftover finger after a pinch
          const s0 = st.start;
          if (st.target === 'photo') {
            cb({ ...s0, image: { ...s0.image, x: s0.image.x + gs.dx / width, y: s0.image.y + gs.dy / height } });
            return;
          }
          if (st.target === 'date') {
            cb({ ...s0, date: { ...s0.date, x: s0.date.x + gs.dx / width, y: s0.date.y + gs.dy / height } });
          } else {
            let x = s0.clock.x + gs.dx / width;
            const centred = s0.clock.align === 'center' && Math.abs(x - 0.5) < 0.02;
            if (centred) x = 0.5; // snap to the centre line
            setGuide(centred);
            cb({ ...s0, clock: { ...s0.clock, x, y: s0.clock.y + gs.dy / height } });
          }
        },
        onPanResponderRelease: () => {
          setGuide(false);
          const st = g.current;
          g.current = null;
          const { config: cfg, onConfigChange: cb, preventDateOverlap } = latest.current;
          if (!st || !cb || !preventDateOverlap || !cfg.date.show || cfg.date.attached) return;
          // keep a free date from sitting on the clock
          const L = computeLayout(cfg, width, height);
          const a = clockBox(cfg, L, width);
          const b = dateBox(cfg, L, width);
          const hit = a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
          if (hit) cb({ ...cfg, date: { ...cfg.date, y: (a.bottom + width * 0.02) / height } });
        },
      }),
    [width, height]
  );

  const strokeColor = brush?.mode === 'erase' ? colors.danger : colors.ok;
  const front = 1 - config.clock.overlap;

  return (
    <View style={[s.frame, { width, height }]}>
      {mode === 'depth' && layers.depth ? (
        <Image source={{ uri: fileUri(layers.depth) }} style={imgStyle} />
      ) : (
        <>
          <Animated.View style={[StyleSheet.absoluteFill, move(LAYER_FACTOR.background)]}>
            <Image source={{ uri: fileUri(layers.source) }} style={[imgStyle, mode === 'mask' && { opacity: 0.28 }]}
              blurRadius={mode === 'wallpaper' ? config.depth.blur * 18 : 0} />
          </Animated.View>

          {mode === 'wallpaper' && layers.mid ? (
            <Animated.View style={[StyleSheet.absoluteFill, move(LAYER_FACTOR.mid)]}>
              <Image source={{ uri: fileUri(layers.mid) }} style={imgStyle} blurRadius={config.depth.blur * 9} />
            </Animated.View>
          ) : null}

          {mode === 'wallpaper' && config.dim > 0 ? (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${config.dim})` }]} />
          ) : null}

          {mode === 'wallpaper' ? (
            <Animated.View style={[StyleSheet.absoluteFill, move(LAYER_FACTOR.clock)]} pointerEvents="none">
              <ClockLayer config={config} width={width} height={height} idPrefix="b" />
            </Animated.View>
          ) : null}

          {mode === 'wallpaper' && layers.foreground && config.depth.shadow > 0.01 ? (
            <Animated.View style={[StyleSheet.absoluteFill, move(LAYER_FACTOR.subject)]} pointerEvents="none">
              <Image source={{ uri: fileUri(layers.foreground) }} blurRadius={6} tintColor="#000"
                style={[imgStyle, { left: left + width * 0.012, top: top + width * 0.022, opacity: config.depth.shadow * 0.78 }]} />
            </Animated.View>
          ) : null}

          {layers.foreground ? (
            <Animated.View style={[StyleSheet.absoluteFill, move(LAYER_FACTOR.subject)]}>
              <Image source={{ uri: fileUri(layers.foreground) }} style={imgStyle} fadeDuration={0} />
            </Animated.View>
          ) : null}

          {mode === 'wallpaper' && front > 0.003 ? (
            <Animated.View style={[StyleSheet.absoluteFill, move(LAYER_FACTOR.clock)]} pointerEvents="none">
              <ClockLayer config={config} width={width} height={height} alphaMul={front} idPrefix="f" />
            </Animated.View>
          ) : null}
        </>
      )}

      {mode === 'wallpaper' && onConfigChange ? (
        <View style={StyleSheet.absoluteFill} {...clockResponder.panHandlers}>
          {guide ? (
            <Svg width={width} height={height} pointerEvents="none">
              <Line x1={width / 2} y1={0} x2={width / 2} y2={height} stroke={colors.accent} strokeWidth={1} strokeDasharray="6,6" />
            </Svg>
          ) : null}
        </View>
      ) : null}

      {mode === 'mask' ? (
        <View style={StyleSheet.absoluteFill} {...brushResponder.panHandlers}>
          <Svg width={width} height={height}>
            {live.length >= 4 ? (
              <Polyline points={live.join(',')} fill="none" stroke={strokeColor} strokeOpacity={0.55}
                strokeWidth={brush?.sizePx ?? 20} strokeLinecap="round" strokeLinejoin="round" />
            ) : live.length === 2 ? (
              <Circle cx={live[0]} cy={live[1]} r={(brush?.sizePx ?? 20) / 2} fill={strokeColor} fillOpacity={0.55} />
            ) : null}
          </Svg>
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  frame: { overflow: 'hidden', backgroundColor: '#000', borderRadius: 28, borderWidth: 1, borderColor: colors.border },
});
