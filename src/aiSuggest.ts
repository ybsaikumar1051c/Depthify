import type { WallpaperAnalysis, WallpaperConfig } from '../modules/depthify-native';
import { photoRect } from './clockLayout';
import { applyStyle, getClockStyle } from './clockStyles';

/**
 * AI suggestions: turns the offline analysis (depth map, subject mask, colours) into a recommended
 * clock look, placement, 3D effects and wake animations, each with a short reason the app shows.
 *
 * Scenes are scored (not a fixed if-chain), the clock colour is picked by real contrast (WCAG) against
 * the background that stays visible behind the clock, and each scene has ranked ideas so
 * "Another idea" can walk through good alternatives (variant 0 = best).
 */

export type Scene = 'portrait' | 'nature' | 'night' | 'bright' | 'abstract' | 'colorful' | 'calm';

export type SuggestionPart = 'look' | 'place' | 'effects' | 'animation';

export type Suggestion = {
  scene: Scene;
  sceneLabel: string;
  /** 0..1, how sure the scene guess is */
  confidence: number;
  variant: number;
  styleId: string;
  color: string;
  color2: string;
  glow: number;
  shadow: 'none' | 'soft' | 'strong';
  clockAnim: string;
  dateAnim: string;
  duration: number;
  dateDelay: number;
  parallax: number;
  blur: number;
  zoom: number;
  subjectShadow: number;
  /** clock top as a fraction of the photo (null: keep) */
  clockY: number | null;
  clockX: number | null;
  reasons: Record<SuggestionPart, string>;
};

const SCENE_LABEL: Record<Scene, string> = {
  portrait: 'Portrait / main subject',
  nature: 'Nature / landscape',
  night: 'Night / dark',
  bright: 'Bright',
  abstract: 'Abstract / flat',
  colorful: 'Colourful',
  calm: 'Calm',
};

const HUE_NAME = (h: number) =>
  h < 20 || h >= 340 ? 'red' : h < 45 ? 'orange' : h < 70 ? 'yellow' : h < 170 ? 'green' : h < 200 ? 'cyan' : h < 255 ? 'blue' : h < 290 ? 'purple' : 'pink';

// ---------------- colour helpers ----------------

/** A colour of a hue with saturation s and value v (HSV) as #RRGGBB. */
function tint(hue: number, s = 0.45, v = 1): string {
  const f = (n: number) => {
    const k = (n + hue / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  const to = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0');
  return `#${to(f(5))}${to(f(3))}${to(f(1))}`.toUpperCase();
}

function rgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1], 16) : 0x808080;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** WCAG relative luminance. */
function lum(hex: string): number {
  const c = rgb(hex).map((v) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function contrast(a: string, b: string): number {
  const la = lum(a);
  const lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function hueOf(hex: string): { h: number; s: number } {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const d = mx - mn;
  let h = 0;
  if (d > 0) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: mx === 0 ? 0 : d / mx };
}

// ---------------- scene ----------------

export function sceneScores(a: WallpaperAnalysis): Record<Scene, number> {
  const s = a.subject;
  const sky = a.skyShare ?? 0;
  const deep = a.depth.available ? a.depth.range : 0.4;
  return {
    portrait: s.present && s.coverage > 0.05 && s.coverage < 0.85 ? 0.75 + Math.min(0.35, s.coverage) : 0,
    nature: (a.greenShare + a.blueShare) * 1.3 + sky * 0.5 + Math.min(0.2, a.detail * 2) - (s.present ? 0.25 : 0),
    night: Math.max(0, 0.32 - a.brightness) * 3.2,
    bright: Math.max(0, a.brightness - 0.6) * 3,
    colorful: Math.max(0, a.colorfulness - 0.15) * 1.8,
    abstract: Math.max(0, 0.3 - deep) * 1.4 + Math.max(0, 0.06 - a.detail) * 6,
    calm: 0.3,
  };
}

export function detectScene(a: WallpaperAnalysis): { scene: Scene; confidence: number } {
  const sc = sceneScores(a);
  const ranked = (Object.keys(sc) as Scene[]).sort((x, y) => sc[y] - sc[x]);
  const top = sc[ranked[0]];
  const second = sc[ranked[1]];
  return { scene: ranked[0], confidence: Math.max(0.3, Math.min(0.98, 0.5 + (top - second))) };
}

// ---------------- ranked ideas per scene ----------------

type AnimIdea = { clock: string; date: string; duration: number; dateDelay: number; why: string };

const STYLES: Record<Scene, string[]> = {
  portrait: ['tall', 'glass', 'vertical', 'duo'],
  nature: ['minimal', 'serif', 'rounded', 'luxury'],
  night: ['neon', 'digital', 'outline', 'dot'],
  bright: ['bold', 'heavy', 'outline', 'rounded'],
  abstract: ['glass', 'gradient', 'duo', 'pixel'],
  colorful: ['gradient', 'duo', 'rounded', 'bold'],
  calm: ['digital', 'luxury', 'serif', 'minimal'],
};

function animIdeas(scene: Scene, a: WallpaperAnalysis, blueish: boolean): AnimIdea[] {
  const deep = a.depth.available && a.depth.range > 0.35;
  const water = a.blueShare > 0.3 && (a.skyShare ?? 0) < 0.5;
  switch (scene) {
    case 'portrait':
      return [
        { clock: 'depth', date: 'fade', duration: deep ? 1300 : 1100, dateDelay: 200, why: 'Subject found → clock rises from behind the subject' },
        { clock: 'cinematic', date: 'slideUp', duration: 1400, dateDelay: 260, why: 'Portrait → slow cinematic reveal' },
        { clock: 'blur', date: 'fade', duration: 1000, dateDelay: 160, why: 'Portrait → focus-pull blur reveal' },
        { clock: 'rotate3d', date: 'fade', duration: 1100, dateDelay: 200, why: 'Clear layers → 3D turn behind the subject' },
      ];
    case 'nature':
      return [
        water
          ? { clock: 'ripple', date: 'fade', duration: 1300, dateDelay: 240, why: 'Water / blue tones → ripple reveal' }
          : { clock: 'blur', date: 'slideUp', duration: 1200, dateDelay: 220, why: 'Nature photo → soft blur reveal' },
        { clock: 'fade', date: 'slideUp', duration: 1200, dateDelay: 240, why: 'Nature → gentle fade, nothing loud' },
        { clock: 'cinematic', date: 'fade', duration: 1500, dateDelay: 300, why: 'Wide landscape → cinematic bars' },
        { clock: 'liquid', date: 'fade', duration: 1300, dateDelay: 240, why: 'Organic shapes → liquid reveal' },
      ];
    case 'night':
      return blueish
        ? [
            { clock: 'neon', date: 'fade', duration: 1100, dateDelay: 200, why: 'Dark blue wallpaper → neon glow turning on' },
            { clock: 'glitch', date: 'fade', duration: 900, dateDelay: 140, why: 'Night city tones → glitch' },
            { clock: 'matrix', date: 'typewriter', duration: 1200, dateDelay: 200, why: 'Dark tech look → matrix rain' },
            { clock: 'sweep', date: 'fade', duration: 1000, dateDelay: 180, why: 'Dark photo → light sweep across the clock' },
          ]
        : [
            { clock: 'fade', date: 'fade', duration: 1200, dateDelay: 240, why: 'Night photo → calm slow fade' },
            { clock: 'sweep', date: 'fade', duration: 1100, dateDelay: 200, why: 'Dark photo → light sweep across the clock' },
            { clock: 'cinematic', date: 'fade', duration: 1400, dateDelay: 280, why: 'Night → cinematic reveal' },
            { clock: 'shutter', date: 'fade', duration: 900, dateDelay: 160, why: 'Dark scene → camera shutter' },
          ];
    case 'bright':
      return [
        { clock: 'slideUp', date: 'fade', duration: 800, dateDelay: 150, why: 'Bright photo → bold clock sliding in' },
        { clock: 'bounce', date: 'slideUp', duration: 900, dateDelay: 160, why: 'Bright and lively → bounce' },
        { clock: 'zoom', date: 'fade', duration: 800, dateDelay: 140, why: 'Bright → quick zoom in' },
        { clock: 'flip', date: 'fade', duration: 900, dateDelay: 160, why: 'Clean bright photo → flip' },
      ];
    case 'abstract':
      return [
        { clock: 'particle', date: 'fade', duration: 1300, dateDelay: 250, why: 'Abstract wallpaper → floating particles' },
        { clock: 'liquid', date: 'fade', duration: 1300, dateDelay: 240, why: 'Smooth shapes → liquid reveal' },
        { clock: 'rotate3d', date: 'fade', duration: 1100, dateDelay: 200, why: 'Flat design → 3D rotate for depth' },
        { clock: 'glitch', date: 'typewriter', duration: 900, dateDelay: 150, why: 'Graphic look → glitch' },
      ];
    case 'colorful':
      return [
        { clock: 'sweep', date: 'slideUp', duration: 1100, dateDelay: 200, why: 'Colourful photo → light sweep' },
        { clock: 'elastic', date: 'slideUp', duration: 1000, dateDelay: 180, why: 'Playful colours → elastic pop' },
        { clock: 'flip', date: 'fade', duration: 900, dateDelay: 160, why: 'Vivid → flip' },
        { clock: 'particle', date: 'fade', duration: 1300, dateDelay: 240, why: 'Colourful → particles' },
      ];
    default:
      return [
        { clock: 'fade', date: 'slideUp', duration: 1000, dateDelay: 200, why: 'Calm photo → simple fade' },
        { clock: 'zoom', date: 'fade', duration: 900, dateDelay: 160, why: 'Calm → soft zoom' },
        { clock: 'typewriter', date: 'fade', duration: 1200, dateDelay: 200, why: 'Quiet scene → typewriter' },
        { clock: 'slideDown', date: 'fade', duration: 900, dateDelay: 160, why: 'Calm → slide down' },
      ];
  }
}

// ---------------- colour choice ----------------

function pickColor(a: WallpaperAnalysis, variant: number) {
  const bg = a.clockArea.color ?? tint(0, 0, a.clockArea.brightness);
  const spread = a.clockArea.spread ?? 0.1;
  const lightBg = lum(bg) > 0.3;
  // accent hue: the strongest saturated colour of the photo, else the dominant hue
  const acc = a.dominant.map((d) => ({ ...hueOf(d.color), share: d.share })).filter((d) => d.s > 0.25).sort((x, y) => y.share - x.share)[0];
  const hue = acc ? acc.h : a.hue;
  const hasHue = !!acc || a.colorfulness > 0.12;
  const v = variant % 3;
  const candidates: { c: string; why: string; pref: number }[] = lightBg
    ? [
        { c: '#111111', why: 'black', pref: 0 },
        ...(hasHue ? [{ c: tint(hue, 0.65, 0.22), why: `deep ${HUE_NAME(hue)}`, pref: v === 1 ? 2 : 0.5 }] : []),
        ...(hasHue ? [{ c: tint((hue + 180) % 360, 0.6, 0.25), why: `contrasting ${HUE_NAME((hue + 180) % 360)}`, pref: v === 2 ? 2 : 0 }] : []),
      ]
    : [
        { c: '#FFFFFF', why: 'white', pref: 0 },
        ...(hasHue ? [{ c: tint(hue, 0.14), why: `soft ${HUE_NAME(hue)}-white`, pref: v === 0 ? 0.6 : 0.3 }] : []),
        ...(hasHue ? [{ c: tint(hue, 0.4), why: `light ${HUE_NAME(hue)}`, pref: v === 1 ? 2 : 0 }] : []),
        ...(hasHue ? [{ c: tint((hue + 180) % 360, 0.35), why: `contrasting ${HUE_NAME((hue + 180) % 360)}`, pref: v === 2 ? 2 : 0 }] : []),
      ];
  // must stay readable: contrast >= 4.5 (or >= 3 with a shadow); prefer the variant's flavour
  const scored = candidates
    .map((k) => ({ ...k, cr: contrast(k.c, bg) }))
    .filter((k, i) => i === 0 || k.cr >= 3)
    .map((k) => ({ ...k, score: Math.min(k.cr, 7) / 7 + k.pref * (k.cr >= 4.5 ? 0.5 : 0.25) }))
    .sort((x, y) => y.score - x.score);
  const best = scored[0];
  let shadow: Suggestion['shadow'] = 'none';
  if (best.cr < 3 || spread > 0.24) shadow = 'strong';
  else if (best.cr < 4.5 || spread > 0.14 || a.detail > 0.12) shadow = 'soft';
  if (lightBg && shadow === 'strong') shadow = 'soft'; // a dark shadow under a dark clock only smudges it
  const why = `${lightBg ? 'Light' : 'Dark'} area behind the clock → ${best.why} clock (contrast ${best.cr.toFixed(1)}:1)${
    shadow !== 'none' ? ` + ${shadow} shadow${spread > 0.14 ? ' for the busy background' : ''}` : ''
  }`;
  return { color: best.c, hue, shadow, why, lightBg };
}

// ---------------- suggestion ----------------

export function suggest(a: WallpaperAnalysis, variant = 0): Suggestion {
  const { scene, confidence } = detectScene(a);
  const blueish = a.blueShare > 0.25 || (a.colorfulness > 0.2 && ['blue', 'cyan'].includes(HUE_NAME(a.hue)));
  const col = pickColor(a, variant);

  const styles = STYLES[scene];
  let styleId = scene === 'night' && !blueish && variant === 0 ? 'digital' : styles[variant % styles.length];
  if (col.lightBg && styleId === 'neon') styleId = 'outline'; // neon needs a dark background
  const ideas = animIdeas(scene, a, blueish);
  const anim = { ...ideas[variant % ideas.length] };
  // the animation follows the look
  if (styleId === 'pixel' || styleId === 'dot') Object.assign(anim, { clock: 'matrix', date: 'typewriter', why: `${anim.why}; pixel font → matrix` });
  if (styleId === 'neon' && anim.clock !== 'neon' && variant === 0) Object.assign(anim, { clock: 'neon', why: `${anim.why}; neon font → glow on` });

  // ---- glow ----
  let glow = 0;
  let color2 = col.color;
  if (!col.lightBg && (styleId === 'neon' || (blueish && a.clockArea.brightness < 0.5))) {
    glow = styleId === 'neon' ? 0.8 : 0.45;
    color2 = tint(col.hue, 0.55);
  } else if (scene === 'night' && !col.lightBg) {
    glow = 0.3;
  }
  if (styleId === 'gradient' || styleId === 'duo') color2 = col.lightBg ? tint((col.hue + 40) % 360, 0.7, 0.35) : tint((col.hue + 40) % 360, 0.55);

  // ---- depth effects ----
  const range = a.depth.available ? a.depth.range : 0.3;
  const layered = range > 0.35;
  const parallax = Math.round((scene === 'nature' ? 0.7 + range * 0.4 : 0.8 + range * 0.8) * 10) / 10;
  const zoom = Math.round(Math.min(0.8, 0.25 + range * 0.8) * 100) / 100;
  const blur = scene === 'portrait' && layered ? Math.round(Math.min(0.35, 0.12 + range * 0.3) * 100) / 100 : 0;
  const subjectShadow = scene === 'portrait' ? (col.lightBg ? 0.25 : 0.4) : 0;
  const effectsWhy = [
    layered ? `Strong depth (${Math.round(range * 100)}%) → more parallax and 3D zoom` : 'Shallow depth → gentle 3D',
    blur ? 'soft background so the subject pops' : null,
    subjectShadow ? 'subject casts a shadow on the clock' : null,
  ].filter(Boolean).join(' · ');

  const occ = a.clockArea.occlusion;
  const placeWhy = a.subject.present
    ? `Centred on the subject's head, which covers ${Math.round(occ * 100)}% of the clock (depth effect), over a calm${(a.depth.available ? ', far' : '')} background`
    : 'Calmest, most even area in the upper part of the photo';

  return {
    scene,
    sceneLabel: SCENE_LABEL[scene],
    confidence,
    variant,
    styleId,
    color: col.color,
    color2,
    glow,
    shadow: col.shadow,
    clockAnim: anim.clock,
    dateAnim: anim.date,
    duration: anim.duration,
    dateDelay: anim.dateDelay,
    parallax,
    blur,
    zoom,
    subjectShadow,
    clockY: a.clockArea.y,
    clockX: a.subject.present ? (a.subject.headX ?? a.subject.centerX) : null,
    reasons: {
      look: `${col.why}${glow ? ' · glow' : ''} · style “${getClockStyle(styleId).label}”`,
      place: placeWhy,
      effects: effectsWhy,
      animation: `${anim.why} · ${(anim.duration / 1000).toFixed(1)} s`,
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
      clock: { ...clock, color: sg.color, color2: sg.color2, glow: Math.max(sg.styleId === 'neon' ? clock.glow : 0, sg.glow), shadow: sg.shadow, overlap: 1 },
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
      x = Math.abs(sx - 0.5) < 0.06 ? 0.5 : Math.min(0.7, Math.max(0.3, sx));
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
    next = {
      ...next,
      anim: { ...next.anim, enabled: true, random: false, clock: sg.clockAnim, date: sg.dateAnim, duration: sg.duration, dateDelay: sg.dateDelay },
    };
  }
  return next;
}
