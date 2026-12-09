import { NativeModule, requireNativeModule } from 'expo-modules-core';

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

export type ClockConfig = {
  styleId: string;
  color: string;
  scale: number;
  y: number;
  showDate: boolean;
  use24h: boolean;
};

export type WallpaperConfig = {
  clock: ClockConfig;
  parallax: { enabled: boolean; strength: number };
  dim: number;
};

type Events = { onTilt: (e: TiltEvent) => void };

declare class DepthifyNativeModule extends NativeModule<Events> {
  getModelStatus(): { depth: boolean; segmentation: boolean };
  pickImage(legacy: boolean): Promise<string | null>;
  processImage(uri: string, maxSide: number): Promise<ProcessResult>;
  applyMaskStrokes(projectDir: string, maskPath: string, strokesJson: string): Promise<{ mask: string; foreground: string }>;
  rebuildForeground(projectDir: string, maskPath: string): Promise<string>;
  renderWallpaper(layersJson: string, configJson: string, width: number, height: number, drawClock: boolean): Promise<string>;
  saveToGallery(path: string): Promise<string>;
  setStaticWallpaper(path: string, target: 'home' | 'lock' | 'both'): Promise<boolean>;
  applyLiveWallpaper(layersJson: string, configJson: string): Promise<{ openedPicker: boolean }>;
  isLiveWallpaperActive(): boolean;
  startTilt(): boolean;
  stopTilt(): void;
}

const Native = requireNativeModule<DepthifyNativeModule>('DepthifyNative');

export const fileUri = (path: string) => (path.startsWith('file://') ? path : `file://${path}`);

export const Depthify = {
  getModelStatus: () => Native.getModelStatus(),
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
  applyLiveWallpaper: (layers: Layers, config: WallpaperConfig) =>
    Native.applyLiveWallpaper(JSON.stringify(layers), JSON.stringify(config)),
  isLiveWallpaperActive: () => Native.isLiveWallpaperActive(),
  startTilt: () => Native.startTilt(),
  stopTilt: () => Native.stopTilt(),
  addTiltListener: (cb: (e: TiltEvent) => void) => Native.addListener('onTilt', cb),
};
