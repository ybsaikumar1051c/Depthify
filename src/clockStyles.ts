import type { WallpaperConfig } from '../modules/depthify-native';

// Mirror of ClockStyles in WallpaperConfig.kt – keep ids/families/sizes identical.
export type ClockStyle = {
  id: string;
  label: string;
  family: string;
  bold: boolean;
  /** font size as a fraction of screen width */
  size: number;
  stacked?: boolean;
  outline?: boolean;
  letterSpacing?: number;
};

export const CLOCK_STYLES: ClockStyle[] = [
  { id: 'classic', label: 'Classic', family: 'sans-serif-thin', bold: false, size: 0.3, letterSpacing: -0.02 },
  { id: 'bold', label: 'Bold', family: 'sans-serif-black', bold: false, size: 0.28, letterSpacing: -0.04 },
  { id: 'stacked', label: 'Stacked', family: 'sans-serif-condensed', bold: true, size: 0.4, stacked: true, letterSpacing: -0.03 },
  { id: 'serif', label: 'Serif', family: 'serif', bold: false, size: 0.27 },
  { id: 'mono', label: 'Mono', family: 'monospace', bold: true, size: 0.22 },
  { id: 'outline', label: 'Outline', family: 'sans-serif-black', bold: false, size: 0.3, outline: true, letterSpacing: -0.02 },
];

export const getClockStyle = (id: string) => CLOCK_STYLES.find((s) => s.id === id) ?? CLOCK_STYLES[0];

export const DEFAULT_CONFIG: WallpaperConfig = {
  clock: { styleId: 'classic', color: '#FFFFFF', scale: 1, y: 0.16, showDate: true, use24h: true },
  parallax: { enabled: true, strength: 1 },
  dim: 0,
};

// Same constants as DepthRenderer.kt
export const LAYER_FACTOR = { background: 0.25, mid: 0.55, clock: 0.45, subject: 1 };
export const OVERSCAN = 1.08;
export const MAX_SHIFT = 0.035;
