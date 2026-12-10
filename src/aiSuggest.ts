import type { WallpaperAnalysis, WallpaperConfig } from '../modules/depthify-native';
import { photoRect } from './clockLayout';
import { applyStyle, getClockStyle } from './clockStyles';

/**
 * AI suggestions: turns the offline analysis (depth map, subject mask, colours) into a recommended
 * clock look, placement, 3D effects and wake animations, each with a short reason the app shows.
 */

export type Scene = 'portrait' | 'nature' | 'night' | 'bright' | 'abstract' | 'colorful' | 'calm';

export type SuggestionPart = 'look' | 'place' | 'effects' | 'animation';

export type Suggestion = {
  scene: Scene;
  sceneLabel: string;
  styleId: string;
  color: string;
  color2: string;
  glow: number;
  shadow: 'none' | 'soft' | 'strong';
  clockAnim: string;
  dateAnim: string;
  parallax: number;
  blur: number;
  zoom: number;
  subjectShadow: number;
  /** clock top as a fraction of the screen (null: keep) */
  clockY: number | null;
  clockX: number | null;
  reasons: Record<SuggestionPart, string>;
};

const SCENE_LABEL: Record<Scene, string> = {
  portrait: 'Portrait / main subject',
  nature: 'Nature',
  night: 'Night / dark',
  bright: 'Bright',
  abstract: 'Abstract / flat',
  colorful: 'Colourful',
  calm: 'Calm',
};

const HUE_NAME = (h: number) =>
  h < 20 || h >= 340 ? 'red' : h < 45 ? 'orange' : h < 70 ? 'yellow' : h < 170 ? 'green' : h < 200 ? 'cyan' : h < 255 ? 'blue' : h < 290 ? 'purple' : 'pink';

/** A light, readable tint of a hue (for glows / accents). */
function tint(hue: number, s = 0.45, v = 1): string {
  const f = (n: number) => {
    const k = (n + hue / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  const to = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0');
  return `#${to(f(5))}${to(f(3))}${to(f(1))}`.toUpperCase();
}

export function detectScene(a: WallpaperAnalysis): Scene {
  const s = a.subject;
  if (s.present && s.coverage > 0.06 && s.coverage < 0.8) return 'portrait';
  if (a.greenShare + a.blueShare > 0.35 && a.detail > 0.05) return 'nature';
  if (a.brightness < 0.22) return 'night';
  if (a.brightness > 0.68) return 'bright';
  if (a.colorfulness > 0.35) return 'colorful';
  if (a.depth.range < 0.25 && a.detail < 0.06) return 'abstract';
  return 'calm';
}

export function suggest(a: WallpaperAnalysis): Suggestion {
  const scene = detectScene(a);
  const hue = HUE_NAME(a.hue);
  const blueish = a.blueShare > 0.25 || (a.colorfulness > 0.2 && (hue === 'blue' || hue === 'cyan'));
  const areaL = a.clockArea.brightness;

  // ---- colour: contrast with what is behind the clock ----
  let color = '#FFFFFF';
  let colorWhy = 'Dark area behind the clock → white clock';
  let shadow: Suggestion['shadow'] = 'none';
  if (areaL > 0.62) {
    color = '#111111';
    colorWhy = 'Bright area behind the clock → black clock';
  } else if (areaL > 0.45) {
    shadow = 'soft';
    colorWhy = 'Mid-bright area behind the clock → white clock with a soft shadow';
  } else if (scene === 'night' && a.colorfulness > 0.12) {
    color = tint(a.hue, 0.25);
    colorWhy = `Dark ${hue} wallpaper → a light ${hue} clock`;
  }
  if (a.detail > 0.12 && shadow === 'none' && color !== '#111111') shadow = 'soft';

  // ---- glow: blue / night scenes ----
  let glow = 0;
  let color2 = color;
  if (blueish && areaL < 0.5) {
    glow = 0.45;
    color2 = tint(a.hue, 0.55);
  } else if (scene === 'night') {
    glow = 0.3;
  }

  // ---- style + animations per scene ----
  const per: Record<Scene, { style: string; clock: string; date: string; why: string }> = {
    portrait: { style: 'tall', clock: 'depth', date: 'fade', why: 'Main subject found → clock behind the subject, revealed in depth' },
    nature: { style: 'minimal', clock: 'blur', date: 'slideUp', why: 'Nature photo → soft blur reveal and subtle parallax' },
    night: { style: blueish ? 'neon' : 'digital', clock: blueish ? 'neon' : 'fade', date: 'fade', why: blueish ? 'Dark blue wallpaper → blue neon glow' : 'Night photo → calm fade' },
    bright: { style: 'bold', clock: 'slideUp', date: 'fade', why: 'Bright photo → bold clock sliding in' },
    abstract: { style: 'glass', clock: 'particle', date: 'fade', why: 'Abstract wallpaper → floating particles' },
    colorful: { style: 'gradient', clock: 'sweep', date: 'slideUp', why: 'Colourful photo → light sweep' },
    calm: { style: 'digital', clock: 'fade', date: 'slideUp', why: 'Calm photo → simple fade' },
  };
  const p = per[scene];
  if (blueish && scene !== 'portrait' && scene !== 'night') {
    p.clock = 'neon';
    p.why = `${p.why}; blue tones → blue glow`;
  }

  // ---- depth effects ----
  const layered = a.depth.available && a.depth.range > 0.35;
  const parallax = scene === 'nature' ? 0.8 : layered ? 1.2 : 1;
  const zoom = layered ? 0.6 : 0.3;
  const blur = scene === 'portrait' && layered ? 0.25 : 0;
  const subjectShadow = scene === 'portrait' ? 0.35 : 0;
  const effectsWhy = [
    layered ? 'Strong depth → more parallax and 3D zoom' : 'Shallow depth → gentle 3D',
    scene === 'nature' ? 'subtle parallax for nature' : null,
    blur ? 'soft background so the subject pops' : null,
    subjectShadow ? 'subject casts a shadow on the clock' : null,
  ].filter(Boolean).join(' · ');

  const occ = a.clockArea.occlusion;
  const placeWhy = a.subject.present
    ? `Calm spot where the subject covers ${Math.round(occ * 100)}% of the clock (behind the head)`
    : 'Calmest area in the upper part of the photo';

  return {
    scene,
    sceneLabel: SCENE_LABEL[scene],
    styleId: p.style,
    color,
    color2: color2 === color && p.style === 'gradient' ? tint(a.hue, 0.55) : color2,
    glow,
    shadow,
    clockAnim: p.clock,
    dateAnim: p.date,
    parallax,
    blur,
    zoom,
    subjectShadow,
    clockY: a.clockArea.y,
    clockX: a.subject.present ? a.subject.centerX : null,
    reasons: {
      look: `${colorWhy}${glow ? ' · glow' : ''} · style “${getClockStyle(p.style).label}”`,
      place: placeWhy,
      effects: effectsWhy,
      animation: p.why,
    },
  };
}

/** Apply some or all parts of a suggestion to a config. Placement needs the preview geometry. */
export function applySuggestion(
  cfg: WallpaperConfig,
  sg: Suggestion,
  parts: SuggestionPart[],
  image: { width: number; height: number },
  w: number,
  h: number
): WallpaperConfig {
  let next = cfg;
  if (parts.includes('look')) {
    const clock = applyStyle(next.clock, getClockStyle(sg.styleId));
    next = {
      ...next,
      clock: { ...clock, color: sg.color, color2: sg.color2, glow: Math.max(clock.glow, sg.glow), shadow: sg.shadow, overlap: 1 },
      date: { ...next.date, color: '' },
    };
  }
  if (parts.includes('place') && sg.clockY !== null) {
    // image fraction -> screen fraction through the photo framing
    const P = photoRect(next, image, w, h);
    let y = (P.top + sg.clockY * P.dh) / h;
    const above = next.date.show && next.date.attached && next.date.position === 'above';
    y = Math.max(above ? 0.09 : 0.05, Math.min(0.68, y));
    let x = next.clock.x;
    if (sg.clockX !== null && next.clock.align === 'center') {
      const sx = (P.left + sg.clockX * P.dw) / w;
      x = Math.abs(sx - 0.5) < 0.08 ? 0.5 : Math.min(0.7, Math.max(0.3, sx));
    }
    next = { ...next, clock: { ...next.clock, x, y } };
  }
  if (parts.includes('effects')) {
    next = {
      ...next,
      parallax: { ...next.parallax, enabled: true, strength: sg.parallax },
      depth: { ...next.depth, blur: sg.blur, zoom: sg.zoom, shadow: sg.subjectShadow },
    };
  }
  if (parts.includes('animation')) {
    next = { ...next, anim: { ...next.anim, enabled: true, random: false, clock: sg.clockAnim, date: sg.dateAnim } };
  }
  return next;
}
