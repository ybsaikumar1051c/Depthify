import React, { useEffect, useState } from 'react';
import {
  Alert,
  BackHandler,
  Dimensions,
  PixelRatio,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { Depthify, type ProcessResult, type Stroke, type WallpaperConfig } from '../../modules/depthify-native';
import { CLOCK_STYLES, DEFAULT_CONFIG } from '../clockStyles';
import { Button, Chip, Row, Stepper } from '../components/ui';
import { WallpaperPreview, type PreviewMode } from '../components/WallpaperPreview';
import { clockColors, colors, space } from '../theme';

type Tab = 'clock' | 'mask' | 'depth' | 'motion' | 'export';
const TABS: { id: Tab; label: string }[] = [
  { id: 'clock', label: 'Clock' },
  { id: 'mask', label: 'Brush' },
  { id: 'depth', label: 'Depth' },
  { id: 'motion', label: '3D' },
  { id: 'export', label: 'Export' },
];

export function EditorScreen({ project, onClose }: { project: ProcessResult; onClose: () => void }) {
  const [tab, setTab] = useState<Tab>('clock');
  const [config, setConfig] = useState<WallpaperConfig>(DEFAULT_CONFIG);
  const [maskHistory, setMaskHistory] = useState<string[]>([project.mask]);
  const [foreground, setForeground] = useState(project.foreground);
  const [brushMode, setBrushMode] = useState<'brush' | 'erase'>('brush');
  const [brushSize, setBrushSize] = useState(36);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  // Preview sized to the phone's screen aspect ratio.
  const screen = Dimensions.get('screen');
  const previewH = Math.min(screen.height * 0.56, 520);
  const previewW = previewH * (screen.width / screen.height);

  const mode: PreviewMode = tab === 'mask' ? 'mask' : tab === 'depth' ? 'depth' : 'wallpaper';
  const layers = { source: project.source, mid: project.mid, foreground, depth: project.depth };
  const setClock = (patch: Partial<WallpaperConfig['clock']>) =>
    setConfig((c) => ({ ...c, clock: { ...c.clock, ...patch } }));

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    try {
      await fn();
    } catch (e: any) {
      Alert.alert('Something went wrong', String(e?.message ?? e));
    } finally {
      setBusy(null);
    }
  };

  // ---- mask editing ----
  const onStroke = (stroke: Stroke) =>
    run('mask', async () => {
      const current = maskHistory[maskHistory.length - 1];
      const res = await Depthify.applyMaskStrokes(project.projectDir, current, [stroke]);
      setMaskHistory((h) => [...h.slice(-19), res.mask]);
      setForeground(res.foreground);
    });

  const undo = () =>
    run('mask', async () => {
      if (maskHistory.length < 2) return;
      const prev = maskHistory.slice(0, -1);
      setForeground(await Depthify.rebuildForeground(project.projectDir, prev[prev.length - 1]));
      setMaskHistory(prev);
    });

  const resetMask = () =>
    run('mask', async () => {
      setForeground(await Depthify.rebuildForeground(project.projectDir, project.mask));
      setMaskHistory([project.mask]);
    });

  // ---- export ----
  const exportSize = () => ({
    w: PixelRatio.getPixelSizeForLayoutSize(screen.width),
    h: PixelRatio.getPixelSizeForLayoutSize(screen.height),
  });

  const renderPng = (drawClock = true) => {
    const { w, h } = exportSize();
    return Depthify.renderWallpaper(layers, config, w, h, drawClock);
  };

  const saveGallery = () =>
    run('save', async () => {
      await Depthify.saveToGallery(await renderPng(true));
      Alert.alert('Saved', 'Wallpaper saved to Pictures/Depthify.');
    });

  const setStatic = (target: 'home' | 'lock' | 'both') =>
    run('static', async () => {
      await Depthify.setStaticWallpaper(await renderPng(true), target);
      Alert.alert('Done', `Static wallpaper applied (${target}). The clock is frozen at the current time — use Live for a ticking clock.`);
    });

  const setLive = () =>
    run('live', async () => {
      const res = await Depthify.applyLiveWallpaper(layers, config);
      if (!res.openedPicker) Alert.alert('Updated', 'Your Depthify live wallpaper was updated.');
    });

  return (
    <View style={s.root}>
      <View style={s.header}>
        <Pressable onPress={onClose} hitSlop={12}>
          <Text style={s.back}>‹  New photo</Text>
        </Pressable>
        <Text style={s.badge}>
          {project.depthModel === 'fallback' ? 'heuristic depth' : 'MiDaS'} · {project.segmentationModel === 'fallback' ? 'depth mask' : 'U²-Net'}
        </Text>
      </View>

      <View style={s.previewWrap}>
        <WallpaperPreview
          width={previewW}
          height={previewH}
          image={{ width: project.width, height: project.height }}
          layers={layers}
          config={config}
          mode={mode}
          brush={{ mode: brushMode, sizePx: brushSize }}
          onStroke={onStroke}
        />
        {busy === 'mask' ? <Text style={s.working}>Refining mask…</Text> : null}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabsBar} contentContainerStyle={s.tabs}>
        {TABS.map((t) => (
          <Chip key={t.id} label={t.label} active={tab === t.id} onPress={() => setTab(t.id)} />
        ))}
      </ScrollView>

      <ScrollView style={s.panel} contentContainerStyle={{ paddingBottom: space(10) }}>
        {tab === 'clock' && (
          <>
            <Row>
              {CLOCK_STYLES.map((cs) => (
                <Chip key={cs.id} label={cs.label} active={config.clock.styleId === cs.id} onPress={() => setClock({ styleId: cs.id })} />
              ))}
            </Row>
            <Row style={{ marginTop: space(4) }}>
              {clockColors.map((c) => (
                <Pressable
                  key={c}
                  onPress={() => setClock({ color: c })}
                  style={[s.swatch, { backgroundColor: c }, config.clock.color === c && s.swatchOn]}
                />
              ))}
            </Row>
            <View style={{ marginTop: space(3) }}>
              <Stepper label="Size" value={config.clock.scale} min={0.5} max={1.8} step={0.05} onChange={(v) => setClock({ scale: v })} />
              <Stepper label="Position" value={config.clock.y} min={0.02} max={0.7} step={0.02} onChange={(v) => setClock({ y: v })} />
            </View>
            <Toggle label="Show date" value={config.clock.showDate} onChange={(v) => setClock({ showDate: v })} />
            <Toggle label="24-hour" value={config.clock.use24h} onChange={(v) => setClock({ use24h: v })} />
            <Text style={s.help}>The subject is drawn over the clock, so it looks like the clock sits behind them.</Text>
          </>
        )}

        {tab === 'mask' && (
          <>
            <Row>
              <Chip label="Brush (add)" active={brushMode === 'brush'} onPress={() => setBrushMode('brush')} />
              <Chip label="Erase" active={brushMode === 'erase'} onPress={() => setBrushMode('erase')} />
              <Chip label="Undo" onPress={undo} />
              <Chip label="Reset" onPress={resetMask} />
            </Row>
            <View style={{ marginTop: space(3) }}>
              <Stepper label="Brush size" value={brushSize} min={8} max={120} step={4} format={(v) => `${v}px`} onChange={setBrushSize} />
            </View>
            <Text style={s.help}>
              Paint over the preview. Brush adds to the subject (it will cover the clock); Erase removes areas that should
              sit behind the clock.
            </Text>
          </>
        )}

        {tab === 'depth' && (
          <Text style={s.help}>
            This is the AI depth map (white = near, black = far). It is used to build the middle parallax layer and to
            clean up the subject mask. Model: {project.depthModel}.
          </Text>
        )}

        {tab === 'motion' && (
          <>
            <Toggle
              label="3D parallax (gyroscope)"
              value={config.parallax.enabled}
              onChange={(v) => setConfig((c) => ({ ...c, parallax: { ...c.parallax, enabled: v } }))}
            />
            <Stepper
              label="Strength"
              value={config.parallax.strength}
              min={0.2}
              max={2}
              step={0.1}
              onChange={(v) => setConfig((c) => ({ ...c, parallax: { ...c.parallax, strength: v } }))}
            />
            <Stepper label="Dim photo" value={config.dim} min={0} max={0.6} step={0.05} onChange={(v) => setConfig((c) => ({ ...c, dim: v }))} />
            <Text style={s.help}>Tilt your phone to preview. Near layers move more than far ones.</Text>
          </>
        )}

        {tab === 'export' && (
          <View style={{ gap: space(3) }}>
            <Button title="Set as live wallpaper (ticking clock + 3D)" onPress={setLive} loading={busy === 'live'} />
            <Row>
              <Button variant="ghost" title="Home" onPress={() => setStatic('home')} loading={busy === 'static'} style={{ flex: 1 }} />
              <Button variant="ghost" title="Lock" onPress={() => setStatic('lock')} loading={busy === 'static'} style={{ flex: 1 }} />
              <Button variant="ghost" title="Both" onPress={() => setStatic('both')} loading={busy === 'static'} style={{ flex: 1 }} />
            </Row>
            <Button variant="ghost" title="Save PNG to gallery" onPress={saveGallery} loading={busy === 'save'} />
            <Text style={s.help}>
              Live wallpaper renders a real clock behind your subject. Static/gallery exports are rendered at your screen
              resolution ({exportSize().w}×{exportSize().h}).
            </Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={s.toggle}>
      <Text style={s.toggleLabel}>{label}</Text>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.accent, false: colors.surfaceHi }} thumbColor="#fff" />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space(5), paddingVertical: space(3) },
  back: { color: colors.text, fontSize: 15 },
  badge: { color: colors.textFaint, fontSize: 11 },
  previewWrap: { alignItems: 'center' },
  working: { position: 'absolute', bottom: space(3), color: colors.text, backgroundColor: 'rgba(0,0,0,0.7)', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12, fontSize: 12 },
  // flexGrow 0: a horizontal ScrollView otherwise stretches vertically and inflates the chips
  tabsBar: { flexGrow: 0, flexShrink: 0 },
  tabs: { gap: space(2), paddingHorizontal: space(5), paddingVertical: space(4), alignItems: 'center' },
  panel: { flex: 1, paddingHorizontal: space(5) },
  swatch: { width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  swatchOn: { borderWidth: 3, borderColor: colors.accent },
  toggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: space(2) },
  toggleLabel: { color: colors.text, fontSize: 14 },
  help: { color: colors.textDim, fontSize: 13, lineHeight: 19, marginTop: space(3) },
});
