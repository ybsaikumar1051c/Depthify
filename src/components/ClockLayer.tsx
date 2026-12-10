import React, { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Rect, Stop, TSpan, Text as SvgText } from 'react-native-svg';
import { Depthify, type Align, type ClockSnapshot, type WallpaperConfig } from '../../modules/depthify-native';
import { clockPivotY, computeLayout, datePivotY, stretchTransform, type ClockLayout } from '../clockLayout';
import { fontMetrics, fontProps } from '../fonts';

const anchor = (a: Align) => (a === 'left' ? 'start' : a === 'right' ? 'end' : 'middle') as 'start' | 'middle' | 'end';

/** x of every glyph, measured by the native Paint (identical to the wallpaper), memoised. */
const glyphCache = new Map<string, number[]>();
function glyphPositions(text: string, x: number, fontId: string, size: number, ls: number, align: Align): number[] {
  const key = `${fontId}|${size.toFixed(2)}|${ls}|${text}`;
  let rel = glyphCache.get(key);
  if (!rel) {
    const chars = Array.from(text);
    rel = [];
    let prefix = '';
    for (const ch of chars) {
      rel.push(prefix ? Depthify.measureText(fontId, size, ls, prefix) : 0);
      prefix += ch;
    }
    rel.push(Depthify.measureText(fontId, size, ls, text)); // total width last
    if (glyphCache.size > 400) glyphCache.clear();
    glyphCache.set(key, rel);
  }
  const total = rel[rel.length - 1];
  const start = align === 'left' ? x : align === 'right' ? x - total : x - total / 2;
  return rel.slice(0, -1).map((v) => start + v);
}

/** Live clock strings from the native side (same code the wallpaper uses), refreshed on the minute / second. */
export function useClockSnapshot(config: WallpaperConfig): ClockSnapshot {
  const [tick, setTick] = useState(0);
  const perSecond = config.clock.seconds;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      const now = Date.now();
      const delay = perSecond ? 1000 - (now % 1000) + 5 : 60_000 - (now % 60_000) + 20;
      timer = setTimeout(() => {
        setTick((t) => t + 1);
        schedule();
      }, delay);
    };
    schedule();
    // App coming back to the foreground (time/zone may have changed meanwhile)
    const sub = AppState.addEventListener('change', (s) => s === 'active' && setTick((t) => t + 1));
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, [perSecond]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => Depthify.clockSnapshot(config), [config, tick]);
}

type TextFx = {
  id: string;
  text: string;
  x: number;
  y: number;
  fontId: string;
  size: number;
  align: Align;
  letterSpacing: number;
  color: string;
  color2: string;
  fill: string;
  outline: boolean;
  shadow: string;
  glow: number;
  /** duo: second part drawn in color2 */
  part2?: string;
};

/** Mirror of ClockRenderer.styled(): glow, shadow, solid/gradient/glass/duo fill, outline. */
function StyledText(p: TextFx) {
  const fp = fontProps(p.fontId);
  const m = fontMetrics(p.fontId);
  // Letter spacing: react-native-svg spaces glyphs differently from the wallpaper renderer, so with spacing
  // every glyph is placed at the x the native Paint (same as the lock screen) gives it.
  const glyphX = p.part2 === undefined && p.letterSpacing !== 0 && p.text.length > 1
    ? glyphPositions(p.text, p.x, p.fontId, p.size, p.letterSpacing, p.align)
    : null;
  const common = glyphX
    ? { x: glyphX, fontSize: p.size, textAnchor: 'start' as const, ...fp }
    : {
        x: p.x,
        fontSize: p.size,
        letterSpacing: p.letterSpacing * p.size,
        textAnchor: anchor(p.align),
        ...fp,
      };
  const shiftX = (dx: number) => (glyphX ? glyphX.map((v) => v + dx) : p.x + dx);
  const content = (fill?: string) =>
    p.part2 !== undefined ? (
      <>
        {p.text}
        <TSpan fill={fill ?? p.color2} stroke={p.outline ? p.color2 : undefined}>
          {p.part2}
        </TSpan>
      </>
    ) : (
      p.text
    );

  const layers: React.ReactNode[] = [];
  // glow: soft halo made of wide translucent strokes
  if (p.glow > 0) {
    [0.22, 0.12, 0.06].forEach((wv, i) =>
      layers.push(
        <SvgText key={`g${i}`} y={p.y} {...common} fill={p.color} fillOpacity={0.25 * p.glow} stroke={p.color}
          strokeOpacity={0.18 * p.glow} strokeWidth={p.size * wv * p.glow} strokeLinejoin="round">
          {content(p.color)}
        </SvgText>
      )
    );
  }
  // drop shadow: a few offset dark copies approximate the blurred shadow layer
  if (p.shadow !== 'none') {
    const strong = p.shadow === 'strong';
    const dy = p.size * (strong ? 0.035 : 0.02);
    const spread = p.size * (strong ? 0.012 : 0.03);
    const op = strong ? 0.45 : 0.16;
    [-spread, 0, spread].forEach((dx, i) =>
      layers.push(
        <SvgText key={`s${i}`} y={p.y + dy} {...common} x={shiftX(dx)} fill="#000" fillOpacity={op}
          stroke={p.outline ? '#000' : undefined} strokeOpacity={op} strokeWidth={p.outline ? p.size * 0.022 : 0}>
          {content('#000')}
        </SvgText>
      )
    );
  }

  const gradId = `${p.id}-grad`;
  let mainFill: string = p.color;
  let defs: React.ReactNode = null;
  if (p.fill === 'gradient' || p.fill === 'glass') {
    const [c1, o1, c2, o2] = p.fill === 'gradient' ? [p.color, 1, p.color2, 1] : [p.color, 0.92, p.color, 0.38];
    const y1 = p.y - m.ascent * p.size;
    const y2 = p.y + m.descent * p.size;
    defs = (
      <Defs key="d">
        <LinearGradient id={gradId} x1="0" y1={y1} x2="0" y2={y2} gradientUnits="userSpaceOnUse">
          <Stop offset="0" stopColor={c1} stopOpacity={o1} />
          <Stop offset="1" stopColor={c2} stopOpacity={o2} />
        </LinearGradient>
      </Defs>
    );
    mainFill = `url(#${gradId})`;
  }
  layers.push(defs);
  layers.push(
    <SvgText key="m" y={p.y} {...common}
      fill={p.outline ? 'none' : mainFill}
      stroke={p.outline ? mainFill : undefined}
      strokeWidth={p.outline ? p.size * 0.022 : 0}>
      {content()}
    </SvgText>
  );
  if (p.fill === 'glass' && !p.outline) {
    layers.push(
      <SvgText key="hl" y={p.y} {...common} fill="none" stroke="#FFFFFF" strokeOpacity={0.55} strokeWidth={p.size * 0.012}>
        {content('none')}
      </SvgText>
    );
  }
  return <>{layers}</>;
}

/**
 * Two-tone line (hours in colour 1, minutes in colour 2). Mirror of ClockRenderer.duoLine(): both parts are measured
 * natively and drawn left-aligned from a shared start, because SVG TSpans mis-position centred text on Android.
 */
function DuoLine({ idPrefix, fx, part1, part2, L, color2 }: {
  idPrefix: string; fx: Omit<TextFx, 'id' | 'text' | 'x' | 'y' | 'fill'>; part1: string; part2: string; L: ClockLayout; color2: string;
}) {
  const w1 = Depthify.measureText(fx.fontId, L.s, fx.letterSpacing, part1);
  const total = Depthify.measureText(fx.fontId, L.s, fx.letterSpacing, part1 + part2);
  const start = fx.align === 'left' ? L.anchorX : fx.align === 'right' ? L.anchorX - total : L.anchorX - total / 2;
  return (
    <>
      <StyledText id={`${idPrefix}t1`} {...fx} align="left" text={part1} x={start} y={L.baseline1} fill="solid" />
      <StyledText id={`${idPrefix}t2`} {...fx} align="left" color={color2} text={part2} x={start + w1} y={L.baseline1} fill="solid" />
    </>
  );
}

function FlipClock({ cfg, L, snap }: { cfg: WallpaperConfig; L: ClockLayout; snap: ClockSnapshot }) {
  const c = cfg.clock;
  const digits = c.seconds ? [snap.hours, snap.minutes, snap.seconds] : [snap.hours, snap.minutes];
  return (
    <>
      {digits.map((dg, i) => {
        const x0 = L.left + i * (L.cardW + L.cardGap);
        const col = c.fill === 'duo' && i >= 1 ? c.color2 : c.color;
        return (
          <G key={i}>
            {c.shadow !== 'none' ? (
              <Rect x={x0} y={L.top + L.s * (c.shadow === 'strong' ? 0.035 : 0.02)} width={L.cardW} height={L.cardH}
                rx={L.cardW * 0.12} fill="#000" fillOpacity={c.shadow === 'strong' ? 0.6 : 0.3} />
            ) : null}
            <Rect x={x0} y={L.top} width={L.cardW} height={L.cardH} rx={L.cardW * 0.12} fill="#161618" fillOpacity={0.92} />
            <StyledText id={`flip${i}`} text={dg} x={x0 + L.cardW / 2} y={L.baseline1} fontId={c.fontId} size={L.s}
              align="center" letterSpacing={c.letterSpacing} color={col} color2={c.color2}
              fill={c.fill === 'duo' ? 'solid' : c.fill} outline={c.outline} shadow="none" glow={c.glow} />
            <Line x1={x0} y1={L.top + L.cardH / 2} x2={x0 + L.cardW} y2={L.top + L.cardH / 2}
              stroke="#000" strokeOpacity={0.67} strokeWidth={Math.max(1, L.s * 0.025)} />
          </G>
        );
      })}
    </>
  );
}

function AnalogClock({ cfg, L, snap }: { cfg: WallpaperConfig; L: ClockLayout; snap: ClockSnapshot }) {
  const c = cfg.clock;
  const D = L.s;
  const R = D / 2;
  const cx = L.left + R;
  const cy = L.top + R;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const pt = (deg: number, r: number) => [cx + Math.sin(rad(deg)) * r, cy - Math.cos(rad(deg)) * r];
  const ns = D * 0.14;
  const nm = fontMetrics(c.fontId);
  const hand = (key: string, deg: number, len: number, width: number, color: string, op = 1) => {
    const [x2, y2] = pt(deg, len);
    return (
      <G key={key}>
        {c.glow > 0 ? (
          <Line x1={cx} y1={cy} x2={x2} y2={y2} stroke={c.color} strokeOpacity={0.25 * c.glow} strokeWidth={width + D * 0.05 * c.glow} strokeLinecap="round" />
        ) : null}
        <Line x1={cx} y1={cy} x2={x2} y2={y2} stroke={color} strokeOpacity={op} strokeWidth={width} strokeLinecap="round" />
      </G>
    );
  };
  const ticks = [];
  for (let i = 0; i < 12; i++) {
    if (i % 3 === 0) continue;
    const [x1, y1] = pt(i * 30, R * 0.8);
    const [x2, y2] = pt(i * 30, R * 0.9);
    ticks.push(<Line key={`t${i}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke={c.color} strokeOpacity={0.55} strokeWidth={D * 0.014} strokeLinecap="round" />);
  }
  return (
    <>
      <Circle cx={cx} cy={cy} r={R} fill={c.color} fillOpacity={0.1} stroke={c.color} strokeOpacity={0.35} strokeWidth={D * 0.006} />
      {ticks}
      {(
        [
          ['12', 0],
          ['3', 90],
          ['6', 180],
          ['9', 270],
        ] as const
      ).map(([label, deg]) => {
        const [px, py] = pt(deg, R * 0.7);
        return (
          <SvgText key={label} x={px} y={py + ((nm.ascent - nm.descent) * ns) / 2} fontSize={ns} textAnchor="middle"
            fill={c.color} fillOpacity={0.85} {...fontProps(c.fontId)}>
            {label}
          </SvgText>
        );
      })}
      {hand('h', ((snap.h24 % 12) + snap.minute / 60) * 30, R * 0.5, D * 0.035, c.color)}
      {hand('m', (snap.minute + snap.second / 60) * 6, R * 0.74, D * 0.022, c.color, 0.9)}
      {c.seconds ? hand('s', snap.second * 6, R * 0.82, D * 0.008, c.color2) : null}
      <Circle cx={cx} cy={cy} r={D * 0.022} fill={c.color} />
    </>
  );
}

/**
 * The clock + date + info as an SVG overlay sized to the preview. Mirror of ClockRenderer.draw().
 * @param alphaMul extra opacity (used for the "in front of the subject" overlap pass)
 */
export function ClockLayer({
  config,
  width,
  height,
  alphaMul = 1,
  idPrefix = 'c',
}: {
  config: WallpaperConfig;
  width: number;
  height: number;
  alphaMul?: number;
  idPrefix?: string;
}) {
  const snap = useClockSnapshot(config);
  const L = computeLayout(config, width, height);
  const c = config.clock;
  const d = config.date;
  if (alphaMul <= 0.003) return null;

  const fx = {
    fontId: c.fontId, size: L.s, align: c.align, letterSpacing: c.letterSpacing,
    color: c.color, color2: c.color2, outline: c.outline, shadow: c.shadow, glow: c.glow,
  };
  let clock: React.ReactNode;
  switch (c.kind) {
    case 'stacked':
      clock = (
        <>
          <StyledText id={`${idPrefix}h`} {...fx} text={snap.hours} x={L.anchorX} y={L.baseline1} fill={c.fill === 'duo' ? 'solid' : c.fill} />
          <StyledText id={`${idPrefix}m`} {...fx} text={snap.minutes} x={L.anchorX} y={L.baseline2}
            color={c.fill === 'duo' ? c.color2 : c.color} fill={c.fill === 'duo' ? 'solid' : c.fill} />
          {c.seconds ? (
            <StyledText id={`${idPrefix}s`} {...fx} text={snap.seconds} x={L.anchorX} y={L.baseline3}
              color={c.fill === 'duo' ? c.color2 : c.color} fill={c.fill === 'duo' ? 'solid' : c.fill} />
          ) : null}
        </>
      );
      break;
    case 'flip':
      clock = <FlipClock cfg={config} L={L} snap={snap} />;
      break;
    case 'analog':
      clock = <AnalogClock cfg={config} L={L} snap={snap} />;
      break;
    default: {
      const secs = c.seconds ? (c.separator.trim() ? c.separator : ' ') + snap.seconds : '';
      clock =
        c.fill === 'duo' ? (
          <DuoLine idPrefix={idPrefix} fx={fx} part1={snap.hours + c.separator} part2={snap.minutes + secs} L={L} color2={c.color2} />
        ) : (
          <StyledText id={`${idPrefix}t`} {...fx} text={snap.hours + c.separator + snap.minutes + secs} x={L.anchorX} y={L.baseline1} fill={c.fill} />
        );
    }
  }

  const dateEl =
    d.show && snap.date ? (
      <G opacity={d.opacity * alphaMul} transform={stretchTransform(d.stretchX ?? 1, d.stretchY ?? 1, L.dateX, datePivotY(config, L))}>
        <StyledText id={`${idPrefix}d`} text={snap.date} x={L.dateX} y={L.dateBaseline} fontId={d.fontId} size={L.dateSize}
          align={L.dateAlign} letterSpacing={d.letterSpacing} color={d.color || c.color} color2={c.color2}
          fill="solid" outline={false} shadow={c.shadow} glow={0} />
      </G>
    ) : null;

  return (
    <Svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      <G transform={`rotate(${c.rotation}, ${L.anchorX}, ${L.pivotY})`}>
        <G opacity={c.opacity * alphaMul} transform={stretchTransform(c.stretchX ?? 1, c.stretchY ?? 1, L.anchorX, clockPivotY(config, L))}>
          {clock}
        </G>
        {d.attached ? dateEl : null}
        {snap.info ? (
          <G opacity={d.opacity * Math.max(c.opacity, 0.6) * alphaMul}>
            <StyledText id={`${idPrefix}i`} text={snap.info} x={L.anchorX} y={L.infoBaseline} fontId={d.fontId} size={L.infoSize}
              align={c.align} letterSpacing={0.02} color={d.color || c.color} color2={c.color2} fill="solid"
              outline={false} shadow={c.shadow} glow={0} />
          </G>
        ) : null}
      </G>
      {!d.attached ? dateEl : null}
    </Svg>
  );
}
