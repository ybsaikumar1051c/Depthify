import React, { useMemo, useRef, useState } from 'react';
import { Animated, Image, PanResponder, StyleSheet, View } from 'react-native';
import Svg, { Circle, Polyline } from 'react-native-svg';
import { fileUri, type Stroke, type WallpaperConfig } from '../../modules/depthify-native';
import { LAYER_FACTOR, MAX_SHIFT, OVERSCAN } from '../clockStyles';
import { useTilt } from '../hooks/useTilt';
import { colors } from '../theme';
import { ClockPreview } from './ClockPreview';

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
};

/**
 * Live preview that mirrors DepthRenderer.kt: background → mid → clock → subject, with gyroscope parallax.
 * In 'mask' mode it shows the cut-out over a dimmed photo and turns finger drags into brush/erase strokes.
 */
export function WallpaperPreview({ width, height, image, layers, config, mode, brush, onStroke }: Props) {
  const parallax = mode === 'wallpaper' && config.parallax.enabled;
  const tilt = useTilt(parallax);

  // Cover-fit geometry (identical to the renderer) — also used to map touches to image coordinates.
  const over = config.parallax.enabled ? OVERSCAN : 1;
  const scale = Math.max(width / image.width, height / image.height) * over;
  const dw = image.width * scale;
  const dh = image.height * scale;
  const left = (width - dw) / 2;
  const top = (height - dh) / 2;
  const shift = width * MAX_SHIFT * config.parallax.strength;

  const move = (f: number) => ({
    transform: [
      { translateX: Animated.multiply(tilt.x, shift * f) },
      { translateY: Animated.multiply(tilt.y, shift * f) },
    ],
  });
  const imgStyle = { position: 'absolute' as const, left, top, width: dw, height: dh };

  // ---- brush capture ----
  const [live, setLive] = useState<number[]>([]);
  const points = useRef<number[]>([]);
  const brushRef = useRef(brush);
  brushRef.current = brush;
  const strokeRef = useRef(onStroke);
  strokeRef.current = onStroke;

  const responder = useMemo(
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
          const lx = p[p.length - 2];
          const ly = p[p.length - 1];
          if (Math.hypot(locationX - lx, locationY - ly) < 3) return;
          p.push(locationX, locationY);
          setLive([...p]);
        },
        onPanResponderRelease: () => {
          const b = brushRef.current;
          const p = points.current;
          setLive([]);
          if (!b || p.length < 2) return;
          const norm: number[] = [];
          for (let i = 0; i < p.length; i += 2) {
            norm.push((p[i] - left) / dw, (p[i + 1] - top) / dh);
          }
          strokeRef.current?.({ mode: b.mode, size: b.sizePx / dw, hardness: 0.75, points: norm });
        },
      }),
    [left, top, dw, dh]
  );

  const strokeColor = brush?.mode === 'erase' ? colors.danger : colors.ok;

  return (
    <View style={[s.frame, { width, height }]}>
      {mode === 'depth' && layers.depth ? (
        <Image source={{ uri: fileUri(layers.depth) }} style={imgStyle} />
      ) : (
        <>
          <Animated.View style={[StyleSheet.absoluteFill, move(LAYER_FACTOR.background)]}>
            <Image source={{ uri: fileUri(layers.source) }} style={[imgStyle, mode === 'mask' && { opacity: 0.28 }]} />
          </Animated.View>

          {mode === 'wallpaper' && layers.mid ? (
            <Animated.View style={[StyleSheet.absoluteFill, move(LAYER_FACTOR.mid)]}>
              <Image source={{ uri: fileUri(layers.mid) }} style={imgStyle} />
            </Animated.View>
          ) : null}

          {mode === 'wallpaper' && config.dim > 0 ? (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: `rgba(0,0,0,${config.dim})` }]} />
          ) : null}

          {mode === 'wallpaper' ? (
            <Animated.View style={[StyleSheet.absoluteFill, move(LAYER_FACTOR.clock)]} pointerEvents="none">
              <ClockPreview config={config.clock} width={width} height={height} />
            </Animated.View>
          ) : null}

          {layers.foreground ? (
            <Animated.View style={[StyleSheet.absoluteFill, move(LAYER_FACTOR.subject)]}>
              <Image source={{ uri: fileUri(layers.foreground) }} style={imgStyle} fadeDuration={0} />
            </Animated.View>
          ) : null}
        </>
      )}

      {mode === 'mask' ? (
        <View style={StyleSheet.absoluteFill} {...responder.panHandlers}>
          <Svg width={width} height={height}>
            {live.length >= 4 ? (
              <Polyline
                points={live.join(',')}
                fill="none"
                stroke={strokeColor}
                strokeOpacity={0.55}
                strokeWidth={brush?.sizePx ?? 20}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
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
