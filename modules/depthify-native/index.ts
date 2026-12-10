import type React from 'react';
import type { ViewProps } from 'react-native';
import { NativeModule, requireNativeModule, requireNativeViewManager } from 'expo-modules-core';

export type TiltEvent = { x: number; y: number };

export type ProcessResult = {
  projectDir: string;
  width: number;
  height: number;
  source: string;
  depth: string;
  mask: string;
  foreground: string;
  mid: string;
  depthModel: 'midas-small' | 'fallback';
  segmentationModel: 'u2netp' | 'fallback';
  /** Top of the subject and the x-centre of its head, 0..1 image coords (null: no clear subject). */
  subject?: { top: number; centerX: number } | null;
  /** Vivid colours from the photo, for clock colours. */
  palette?: string[];
};

export type Stroke = {
  mode: 'brush' | 'erase';
  /** Brush diameter as a fraction of image width. */
  size: number;
  hardness?: number;
  /** Flat list x0,y0,x1,y1… in 0..1 image coordinates. */
  points: number[];
};

export type Layers = { source: string; mid?: string; foreground?: string };

export type Align = 'left' | 'center' | 'right';
export type ClockKind = 'digital' | 'stacked' | 'flip' | 'analog';
export type Fill = 'solid' | 'gradient' | 'glass' | 'duo';
export type Shadow = 'none' | 'soft' | 'strong';
export type DateFormat = 'short' | 'long' | 'full' | 'compact' | 'numeric' | 'slash' | 'daymonth' | 'weekday' | 'caps';

/** Mirror of ClockConfig in WallpaperConfig.kt. Sizes = fraction of screen width; x/y = fractions of the screen. */
export type ClockConfig = {
  styleId: string;
  kind: ClockKind;
  fontId: string;
  size: number;
  color: string;
  color2: string;
  fill: Fill;
  outline: boolean;
  letterSpacing: number;
  lineSpacing: number;
  separator: string;
  x: number;
  y: number;
  align: Align;
  rotation: number;
  opacity: number;
  shadow: Shadow;
  glow: number;
  /** 1 = subject fully covers the clock, 0 = clock fully in front. */
  overlap: number;
  use24h: boolean;
  seconds: boolean;
  /** Stretch 0.5..3 (1 = normal): wider / taller without changing the layout. */
  stretchX: number;
  stretchY: number;
};

export type DateConfig = {
  show: boolean;
  format: DateFormat;
  fontId: string;
  size: number;
  /** '' = same as clock colour */
  color: string;
  letterSpacing: number;
  opacity: number;
  attached: boolean;
  position: 'above' | 'below';
  gap: number;
  x: number;
  y: number;
  align: Align;
  stretchX: number;
  stretchY: number;
};

/** Wake-up animation (played when the screen turns on). Mirror of AnimConfig in WallpaperConfig.kt. */
export type AnimConfig = {
  enabled: boolean;
  clock: string;
  date: string;
  /** ms */
  duration: number;
  /** ms the date starts after the clock */
  dateDelay: number;
  random: boolean;
};

export type InfoConfig = { battery: boolean; alarm: boolean; dayProgress: boolean; greeting: boolean };

export type WallpaperConfig = {
  clock: ClockConfig;
  date: DateConfig;
  info: InfoConfig;
  anim: AnimConfig;
  /** Photo zoom (1 = fill screen) and pan offset (fractions of the screen). */
  image: { scale: number; x: number; y: number };
  parallax: { enabled: boolean; strength: number; touch: boolean };
  /** blur = background blur, shadow = subject shadow, zoom = 3D zoom on wake (all 0..1) */
  depth: { blur: number; shadow: number; zoom: number };
  dim: number;
};

export type ClockSnapshot = {
  hours: string;
  minutes: string;
  seconds: string;
  h24: number;
  minute: number;
  second: number;
  date: string;
  info: string;
};

/** Offline analysis of a processed photo (WallpaperAnalyzer.kt). Fractions are 0..1 of the image. */
export type WallpaperAnalysis = {
  brightness: number;
  saturation: number;
  colorfulness: number;
  dominant: { color: string; share: number }[];
  /** dominant hue in degrees */
  hue: number;
  greenShare: number;
  blueShare: number;
  warmShare: number;
  detail: number;
  subject: {
    present: boolean;
    coverage: number;
    top: number;
    bottom: number;
    centerX: number;
    width: number;
    height: number;
    /** centre x / width of the subject's head (its top ~18%) */
    headX?: number;
    headWidth?: number;
  };
  /** bright or blue share of the top third */
  skyShare?: number;
  depth: { range: number; mean: number; available: boolean };
  /**
   * Best band for the clock: its top y, height, how much of it the subject covers, and the
   * brightness / tone spread / average colour of the background that stays visible there.
   */
  clockArea: { y: number; height: number; brightness: number; occlusion: number; spread?: number; color?: string };
};

export type FontMetrics = Record<string, { ascent: number; descent: number }>;

export type SavedProject = { projectDir: string; source: string; modified: number };

type Events = { onTilt: (e: TiltEvent) => void };

declare class DepthifyNativeModule extends NativeModule<Events> {
  getModelStatus(): { depth: boolean; segmentation: boolean };
  getFontMetrics(): FontMetrics;
  measureText(fontId: string, size: number, letterSpacing: number, text: string): number;
  clockSnapshot(configJson: string): ClockSnapshot;
  listProjects(): SavedProject[];
  loadProjectState(projectDir: string): string | null;
  saveProjectState(projectDir: string, json: string): Promise<boolean>;
  deleteProject(projectDir: string): Promise<boolean>;
  readStore(name: string): string | null;
  writeStore(name: string, json: string): Promise<boolean>;
  pickImage(legacy: boolean): Promise<string | null>;
  processImage(uri: string, maxSide: number): Promise<ProcessResult>;
  applyMaskStrokes(projectDir: string, maskPath: string, strokesJson: string): Promise<{ mask: string; foreground: string }>;
  rebuildForeground(projectDir: string, maskPath: string): Promise<string>;
  renderWallpaper(layersJson: string, configJson: string, width: number, height: number, drawClock: boolean): Promise<string>;
  saveToGallery(path: string): Promise<string>;
  setStaticWallpaper(path: string, target: 'home' | 'lock' | 'both'): Promise<boolean>;
  applyLiveWallpaper(layersJson: string, configJson: string, forcePicker: boolean): Promise<{ openedPicker: boolean }>;
  syncLive(layersJson: string, configJson: string): Promise<boolean>;
  analyzeWallpaper(sourcePath: string, depthPath: string, maskPath: string): Promise<WallpaperAnalysis>;
  renderAodImage(foregroundPath: string): Promise<string>;
  getRotation(): string | null;
  setRotation(projectsJson: string, intervalMinutes: number): Promise<boolean>;
  isLiveWallpaperActive(): boolean;
  startTilt(): boolean;
  stopTilt(): void;
}

const Native = requireNativeModule<DepthifyNativeModule>('DepthifyNative');

/** Native preview drawn by the wallpaper's own renderer (exact wake animations). */
export const DepthPreview: React.ComponentType<
  ViewProps & { layersJson: string; configJson: string; playToken: number }
> = requireNativeViewManager('DepthifyNative');

export const fileUri = (path: string) => (path.startsWith('file://') ? path : `file://${path}`);

export const Depthify = {
  getModelStatus: () => Native.getModelStatus(),
  getFontMetrics: () => Native.getFontMetrics(),
  measureText: (fontId: string, size: number, letterSpacing: number, text: string) =>
    Native.measureText(fontId, size, letterSpacing, text),
  clockSnapshot: (config: WallpaperConfig) => Native.clockSnapshot(JSON.stringify(config)),
  listProjects: () => Native.listProjects(),
  loadProjectState: (projectDir: string) => Native.loadProjectState(projectDir),
  saveProjectState: (projectDir: string, state: unknown) => Native.saveProjectState(projectDir, JSON.stringify(state)),
  deleteProject: (projectDir: string) => Native.deleteProject(projectDir),
  readStore: <T,>(name: string, fallback: T): T => {
    try {
      const s = Native.readStore(name);
      return s ? (JSON.parse(s) as T) : fallback;
    } catch {
      return fallback;
    }
  },
  writeStore: (name: string, value: unknown) => Native.writeStore(name, JSON.stringify(value)),
  /** System photo picker (legacy=false) or classic file chooser. Resolves a content:// URI, or null if cancelled. */
  pickImage: (legacy = false) => Native.pickImage(legacy),
  processImage: (uri: string, maxSide = 1600) => Native.processImage(uri, maxSide),
  applyMaskStrokes: (projectDir: string, maskPath: string, strokes: Stroke[]) =>
    Native.applyMaskStrokes(projectDir, maskPath, JSON.stringify(strokes)),
  rebuildForeground: (projectDir: string, maskPath: string) => Native.rebuildForeground(projectDir, maskPath),
  renderWallpaper: (layers: Layers, config: WallpaperConfig, width: number, height: number, drawClock = true) =>
    Native.renderWallpaper(JSON.stringify(layers), JSON.stringify(config), Math.round(width), Math.round(height), drawClock),
  saveToGallery: (path: string) => Native.saveToGallery(path),
  setStaticWallpaper: (path: string, target: 'home' | 'lock' | 'both') => Native.setStaticWallpaper(path, target),
  /** forcePicker: open the system screen even if Depthify is already live (e.g. to add the home screen). */
  analyzeWallpaper: (p: { source: string; depth?: string; mask?: string }) =>
    Native.analyzeWallpaper(p.source, p.depth ?? '', p.mask ?? ''),
  /** If this wallpaper is the live one, push its current settings to the lock screen. */
  syncLive: (layers: Layers, config: WallpaperConfig) => Native.syncLive(JSON.stringify(layers), JSON.stringify(config)),
  applyLiveWallpaper: (layers: Layers, config: WallpaperConfig, forcePicker = false) =>
    Native.applyLiveWallpaper(JSON.stringify(layers), JSON.stringify(config), forcePicker),
  renderAodImage: (foregroundPath: string) => Native.renderAodImage(foregroundPath),
  getRotation: (): { projects: string[]; interval: number } | null => {
    try {
      const s = Native.getRotation();
      return s ? JSON.parse(s) : null;
    } catch {
      return null;
    }
  },
  /** interval in minutes; 0 = every time the screen locks; negative = off */
  setRotation: (projectDirs: string[], intervalMinutes: number) =>
    Native.setRotation(JSON.stringify(projectDirs), intervalMinutes),
  isLiveWallpaperActive: () => Native.isLiveWallpaperActive(),
  startTilt: () => Native.startTilt(),
  stopTilt: () => Native.stopTilt(),
  addTiltListener: (cb: (e: TiltEvent) => void) => Native.addListener('onTilt', cb),
};
