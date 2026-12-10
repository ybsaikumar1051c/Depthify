import type { AnimConfig, ClockConfig, DateConfig, WallpaperConfig } from '../modules/depthify-native';

/**
 * A clock style is a preset: picking one overwrites these clock fields; everything else
 * (position, colour, effects the style doesn't mention) is kept, and can be tweaked afterwards.
 */
export type ClockStyle = { id: string; label: string; preview?: string } & Partial<ClockConfig>;

const base: Partial<ClockConfig> = {
  kind: 'digital',
  fill: 'solid',
  outline: false,
  separator: ':',
  letterSpacing: 0,
  lineSpacing: 0.8,
  glow: 0,
};

export const CLOCK_STYLES: ClockStyle[] = [
  { id: 'digital', label: 'Digital', ...base, fontId: 'light', size: 0.28, letterSpacing: -0.02 },
  { id: 'minimal', label: 'Minimal', ...base, fontId: 'thin', size: 0.24, letterSpacing: 0.06 },
  { id: 'bold', label: 'Bold XL', ...base, fontId: 'anton', size: 0.42 },
  { id: 'tall', label: 'Tall', ...base, fontId: 'bebas', size: 0.66, separator: '', letterSpacing: 0.01 },
  { id: 'glass', label: 'Glass', ...base, fontId: 'bebas', size: 0.6, fill: 'glass', shadow: 'soft' },
  { id: 'vertical', label: 'Vertical', ...base, kind: 'stacked', fontId: 'bebas', size: 0.62, lineSpacing: 0.78 },
  { id: 'heavy', label: 'Heavy stack', ...base, kind: 'stacked', fontId: 'black', size: 0.5, lineSpacing: 0.74, letterSpacing: -0.05 },
  { id: 'neon', label: 'Neon', ...base, fontId: 'neon', size: 0.2, glow: 0.8, color: '#5CE1E6' },
  { id: 'luxury', label: 'Luxury', ...base, fontId: 'abril', size: 0.27, color: '#F5E6C8' },
  { id: 'gradient', label: 'Gradient', ...base, fontId: 'black', size: 0.3, fill: 'gradient', color: '#FFD166', color2: '#FF5470' },
  { id: 'duo', label: 'Two-tone', ...base, fontId: 'bebas', size: 0.6, separator: '', fill: 'duo', color: '#B79CFF', color2: '#9A9A9A' },
  { id: 'outline', label: 'Outline', ...base, fontId: 'black', size: 0.3, outline: true, letterSpacing: -0.02 },
  { id: 'flip', label: 'Flip', ...base, kind: 'flip', fontId: 'condensed', size: 0.22 },
  { id: 'analog', label: 'Analog', ...base, kind: 'analog', fontId: 'light', size: 0.6 },
  { id: 'dot', label: 'Dot-matrix', ...base, fontId: 'dot', size: 0.24 },
  { id: 'pixel', label: 'Pixel', ...base, fontId: 'pixel', size: 0.19 },
  { id: 'rounded', label: 'Rounded', ...base, fontId: 'rounded', size: 0.28 },
  { id: 'script', label: 'Script', ...base, fontId: 'script', size: 0.24 },
  { id: 'serif', label: 'Serif', ...base, fontId: 'serif', size: 0.27 },
];

export const getClockStyle = (id: string) => CLOCK_STYLES.find((s) => s.id === id) ?? CLOCK_STYLES[0];

/** Apply a style preset onto a clock config (keeps position, use24h, overlap, seconds, etc.). */
export function applyStyle(clock: ClockConfig, style: ClockStyle): ClockConfig {
  const { id, label, preview, ...fields } = style;
  return fitClock({ ...clock, ...fields, styleId: id });
}

const NARROW_FONTS = ['bebas', 'anton', 'condensed'];
/** A one-line clock with seconds (09:41:07) is much wider: keep it on screen. */
export function fitClock(clock: ClockConfig): ClockConfig {
  if (clock.kind !== 'digital' || !clock.seconds) return clock;
  const em = NARROW_FONTS.includes(clock.fontId) ? 0.42 : 0.6;
  const chars = 8;
  const max = 0.92 / (chars * (em + Math.max(0, clock.letterSpacing)));
  return clock.size > max ? { ...clock, size: Number(max.toFixed(3)) } : clock;
}

export const DEFAULT_DATE: DateConfig = {
  show: true,
  format: 'short',
  fontId: 'medium',
  size: 0.045,
  color: '',
  letterSpacing: 0,
  opacity: 1,
  attached: true,
  position: 'above',
  gap: 0.012,
  x: 0.5,
  y: 0.1,
  align: 'center',
  stretchX: 1,
  stretchY: 1,
};

export const DEFAULT_CLOCK: ClockConfig = applyStyle(
  {
    styleId: 'digital',
    kind: 'digital',
    fontId: 'light',
    size: 0.28,
    color: '#FFFFFF',
    color2: '#FFFFFF',
    fill: 'solid',
    outline: false,
    letterSpacing: -0.02,
    lineSpacing: 0.8,
    separator: ':',
    x: 0.5,
    y: 0.16,
    align: 'center',
    rotation: 0,
    opacity: 1,
    shadow: 'none',
    glow: 0,
    overlap: 1,
    use24h: true,
    seconds: true,
    stretchX: 1,
    stretchY: 1,
  },
  CLOCK_STYLES[0]
);

export const DEFAULT_ANIM: AnimConfig = {
  enabled: true,
  clock: 'fade',
  date: 'slideUp',
  duration: 900,
  dateDelay: 150,
  random: false,
};

export const DEFAULT_CONFIG: WallpaperConfig = {
  clock: DEFAULT_CLOCK,
  date: DEFAULT_DATE,
  info: { battery: false, alarm: false, dayProgress: false, greeting: false },
  anim: DEFAULT_ANIM,
  image: { scale: 1, x: 0, y: 0 },
  parallax: { enabled: true, strength: 1, touch: true },
  depth: { blur: 0, shadow: 0, zoom: 0.5 },
  dim: 0,
};

/** Fill any fields missing from an older saved config. */
export function normalizeConfig(c: Partial<WallpaperConfig> | undefined): WallpaperConfig {
  return {
    clock: { ...DEFAULT_CLOCK, ...(c?.clock ?? {}) },
    date: { ...DEFAULT_DATE, ...(c?.date ?? {}) },
    info: { ...DEFAULT_CONFIG.info, ...(c?.info ?? {}) },
    anim: { ...DEFAULT_ANIM, ...(c?.anim ?? {}) },
    image: { ...DEFAULT_CONFIG.image, ...(c?.image ?? {}) },
    parallax: { ...DEFAULT_CONFIG.parallax, ...(c?.parallax ?? {}) },
    depth: { ...DEFAULT_CONFIG.depth, ...(c?.depth ?? {}) },
    dim: c?.dim ?? 0,
  };
}

export const DATE_FORMATS: { id: DateConfig['format']; example: string }[] = [
  { id: 'short', example: 'Wed, 9 December' },
  { id: 'long', example: 'Wednesday, December 9' },
  { id: 'full', example: '09 December 2026' },
  { id: 'compact', example: 'WED | DEC 09' },
  { id: 'caps', example: 'WEDNESDAY, DECEMBER 9' },
  { id: 'numeric', example: 'Wednesday, 09/12/2026' },
  { id: 'slash', example: '09/12/2026' },
  { id: 'daymonth', example: '9 December' },
  { id: 'weekday', example: 'Wednesday' },
];

// Same constants as DepthRenderer.kt
export const LAYER_FACTOR = { background: 0.25, mid: 0.55, clock: 0.45, subject: 1 };
export const OVERSCAN = 1.08;
export const MAX_SHIFT = 0.035;
