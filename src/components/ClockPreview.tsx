import React, { useEffect, useState } from 'react';
import Svg, { Text as SvgText } from 'react-native-svg';
import type { ClockConfig } from '../../modules/depthify-native';
import { getClockStyle } from '../clockStyles';

// Approximate Roboto font metrics, matching Paint.fontMetrics used by DepthRenderer.kt.
const ASCENT = 0.93;
const DESCENT = 0.24;

function useNow() {
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 10_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** SVG clock laid out exactly like DepthRenderer.drawClock (same sizes, positions, styles). */
export function ClockPreview({ config, width, height }: { config: ClockConfig; width: number; height: number }) {
  const now = useNow();
  const style = getClockStyle(config.styleId);
  const size = width * style.size * config.scale;
  const cx = width / 2;
  let y = height * config.y;

  const pad = (n: number) => String(n).padStart(2, '0');
  const h24 = now.getHours();
  const hours = config.use24h ? pad(h24) : String(h24 % 12 || 12);
  const minutes = pad(now.getMinutes());

  const elements: React.ReactNode[] = [];
  if (config.showDate) {
    const ds = width * 0.045;
    y += ds;
    const label = now.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long' });
    elements.push(
      <SvgText key="d" x={cx} y={y} fontSize={ds} fontFamily="sans-serif-medium" fill={config.color} textAnchor="middle">
        {label}
      </SvgText>
    );
    y += ds * 0.35;
  }

  const lineH = size * (ASCENT + DESCENT) * (style.stacked ? 0.78 : 1);
  y += size * ASCENT * (style.stacked ? 0.85 : 0.92);
  const common = {
    x: cx,
    fontSize: size,
    fontFamily: style.family,
    fontWeight: (style.bold ? 'bold' : 'normal') as 'bold' | 'normal',
    letterSpacing: (style.letterSpacing ?? 0) * size,
    textAnchor: 'middle' as const,
    fill: style.outline ? 'none' : config.color,
    stroke: style.outline ? config.color : undefined,
    strokeWidth: style.outline ? size * 0.022 : 0,
  };
  if (style.stacked) {
    elements.push(<SvgText key="h" y={y} {...common}>{hours}</SvgText>);
    elements.push(<SvgText key="m" y={y + lineH} {...common}>{minutes}</SvgText>);
  } else {
    elements.push(<SvgText key="t" y={y} {...common}>{`${hours}:${minutes}`}</SvgText>);
  }

  return (
    <Svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      {elements}
    </Svg>
  );
}
