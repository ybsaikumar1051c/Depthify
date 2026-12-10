import type { Align, WallpaperConfig } from '../modules/depthify-native';
import { OVERSCAN } from './clockStyles';
import { fontMetrics } from './fonts';

/**
 * Exact mirror of ClockLayout in ClockRenderer.kt. Keep the maths identical:
 * this is what makes the in-app preview land on the same pixels as the wallpaper.
 */
export type ClockLayout = {
  s: number;
  asc: number;
  desc: number;
  anchorX: number;
  top: number;
  bottom: number;
  baseline1: number;
  baseline2: number;
  baseline3: number;
  left: number;
  blockW: number;
  cardW: number;
  cardH: number;
  cardGap: number;
  pivotY: number;
  dateSize: number;
  dateAsc: number;
  dateDesc: number;
  dateX: number;
  dateBaseline: number;
  dateAlign: Align;
  infoSize: number;
  infoBaseline: number;
};

export function computeLayout(cfg: WallpaperConfig, w: number, h: number): ClockLayout {
  const c = cfg.clock;
  const d = cfg.date;
  const s = c.size * w;
  const m = fontMetrics(c.fontId);
  const asc = m.ascent * s;
  const desc = m.descent * s;
  const anchorX = c.x * w;
  const top = c.y * h;
  const cardW = s * 1.22;
  const cardH = s * 1.18;
  const cardGap = s * 0.1;
  let bottom = 0;
  let baseline1 = 0;
  let baseline2 = 0;
  let baseline3 = 0;
  let blockW = 0;

  switch (c.kind) {
    case 'stacked':
      baseline1 = top + asc;
      baseline2 = baseline1 + (asc + desc) * c.lineSpacing;
      baseline3 = baseline2 + (asc + desc) * c.lineSpacing;
      bottom = (c.seconds ? baseline3 : baseline2) + desc;
      break;
    case 'flip':
      blockW = cardW * (c.seconds ? 3 : 2) + cardGap * (c.seconds ? 2 : 1);
      bottom = top + cardH;
      baseline1 = top + cardH / 2 + (asc - desc) / 2;
      break;
    case 'analog':
      blockW = s;
      bottom = top + s;
      break;
    default:
      baseline1 = top + asc;
      bottom = baseline1 + desc;
  }
  const left = c.align === 'left' ? anchorX : c.align === 'right' ? anchorX - blockW : anchorX - blockW / 2;
  const pivotY = (top + bottom) / 2;

  const dateSize = d.size * w;
  const dm = fontMetrics(d.fontId);
  const dateAsc = dm.ascent * dateSize;
  const dateDesc = dm.descent * dateSize;
  let dateX: number;
  let dateAlign: Align;
  let dateBaseline: number;
  if (d.attached) {
    dateX = anchorX;
    dateAlign = c.align;
    dateBaseline = d.position === 'below' ? bottom + d.gap * w + dateAsc : top - d.gap * w - dateDesc;
  } else {
    dateX = d.x * w;
    dateAlign = d.align;
    dateBaseline = d.y * h + dateAsc;
  }

  const infoSize = 0.034 * w;
  const belowDate = d.show && d.attached && d.position === 'below';
  const infoTop = Math.max(bottom, belowDate ? dateBaseline + dateDesc : bottom) + 0.02 * w;
  const infoBaseline = infoTop + dm.ascent * infoSize;

  return {
    s, asc, desc, anchorX, top, bottom, baseline1, baseline2, baseline3, left, blockW, cardW, cardH, cardGap, pivotY,
    dateSize, dateAsc, dateDesc, dateX, dateBaseline, dateAlign, infoSize, infoBaseline,
  };
}

/** Rough bounding box of the clock block in px (for hit-testing drags and no-overlap snapping). */
export function clockBox(cfg: WallpaperConfig, L: ClockLayout, w: number) {
  const width = L.blockW || Math.min(w, L.s * (cfg.clock.seconds && cfg.clock.kind === 'digital' ? 3.8 : 2.6));
  const left = cfg.clock.align === 'left' ? L.anchorX : cfg.clock.align === 'right' ? L.anchorX - width : L.anchorX - width / 2;
  return { left, right: left + width, top: L.top, bottom: L.bottom };
}

export function dateBox(cfg: WallpaperConfig, L: ClockLayout, w: number) {
  const width = Math.min(w, L.dateSize * 12);
  const left = L.dateAlign === 'left' ? L.dateX : L.dateAlign === 'right' ? L.dateX - width : L.dateX - width / 2;
  return { left, right: left + width, top: L.dateBaseline - L.dateAsc, bottom: L.dateBaseline + L.dateDesc };
}

/** Where the photo lands on a w×h screen: cover-fit, overscan for parallax, then the user's zoom / pan. Mirror of DepthRenderer.kt. */
export function photoRect(cfg: WallpaperConfig, image: { width: number; height: number }, w: number, h: number) {
  const over = cfg.parallax.enabled ? OVERSCAN : 1;
  const scale = Math.max(w / image.width, h / image.height) * over * cfg.image.scale;
  const dw = image.width * scale;
  const dh = image.height * scale;
  return { left: (w - dw) / 2 + cfg.image.x * w, top: (h - dh) / 2 + cfg.image.y * h, dw, dh };
}

/** Stretch pivots (mirror of ClockRenderer.clockPivotY / datePivotY): the side facing the attached date. */
export function clockPivotY(cfg: WallpaperConfig, L: ClockLayout): number {
  const d = cfg.date;
  return d.show && d.attached ? (d.position === 'below' ? L.bottom : L.top) : (L.top + L.bottom) / 2;
}

export function datePivotY(cfg: WallpaperConfig, L: ClockLayout): number {
  const d = cfg.date;
  const top = L.dateBaseline - L.dateAsc;
  const bottom = L.dateBaseline + L.dateDesc;
  return d.attached ? (d.position === 'below' ? top : bottom) : (top + bottom) / 2;
}

/** SVG transform for a stretch around (px, py). */
export const stretchTransform = (sx: number, sy: number, px: number, py: number) =>
  sx === 1 && sy === 1 ? undefined : `translate(${px}, ${py}) scale(${sx}, ${sy}) translate(${-px}, ${-py})`;
