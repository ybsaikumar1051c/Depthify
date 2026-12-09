import { Depthify, type FontMetrics } from '../modules/depthify-native';

// Mirror of Fonts.kt. Asset fonts are bundled in the native module's assets/fonts/ (SIL OFL 1.1);
// React Native resolves them by file name, so preview and wallpaper use the very same files.
export type FontDef = { id: string; label: string; family: string; bold?: boolean };

export const FONTS: FontDef[] = [
  { id: 'thin', label: 'Thin', family: 'sans-serif-thin' },
  { id: 'light', label: 'Light', family: 'sans-serif-light' },
  { id: 'regular', label: 'Regular', family: 'sans-serif' },
  { id: 'medium', label: 'Medium', family: 'sans-serif-medium' },
  { id: 'black', label: 'Black', family: 'sans-serif-black' },
  { id: 'condensed', label: 'Condensed', family: 'sans-serif-condensed', bold: true },
  { id: 'serif', label: 'Serif', family: 'serif' },
  { id: 'mono', label: 'Mono', family: 'monospace', bold: true },
  { id: 'anton', label: 'Anton', family: 'Anton-Regular' },
  { id: 'bebas', label: 'Bebas', family: 'BebasNeue-Regular' },
  { id: 'abril', label: 'Abril', family: 'AbrilFatface-Regular' },
  { id: 'dot', label: 'Dot', family: 'DotGothic16-Regular' },
  { id: 'rounded', label: 'Rounded', family: 'VarelaRound-Regular' },
  { id: 'neon', label: 'Neon', family: 'Monoton-Regular' },
  { id: 'pixel', label: 'Pixel', family: 'Silkscreen-Regular' },
  { id: 'script', label: 'Script', family: 'Pacifico-Regular' },
];

export const fontById = (id: string) => FONTS.find((f) => f.id === id) ?? FONTS[2];

/** SVG/RN text props for a font id. */
export const fontProps = (id: string) => {
  const f = fontById(id);
  return { fontFamily: f.family, fontWeight: (f.bold ? 'bold' : 'normal') as 'bold' | 'normal' };
};

let metricsCache: FontMetrics | null = null;
/** Real ascent/descent of each font (per 1px size), measured natively so layout matches the wallpaper. */
export function fontMetrics(id: string) {
  if (!metricsCache) {
    try {
      metricsCache = Depthify.getFontMetrics();
    } catch {
      metricsCache = {};
    }
  }
  return metricsCache[id] ?? { ascent: 0.93, descent: 0.24 };
}
