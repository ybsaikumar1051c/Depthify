import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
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
import {
  DepthPreview,
  Depthify,
  type AnimConfig,
  type Align,
  type ClockConfig,
  type DateConfig,
  type ProcessResult,
  type Stroke,
  type WallpaperAnalysis,
  type WallpaperConfig,
} from '../../modules/depthify-native';
import { applySuggestion, suggest, type Suggestion, type SuggestionPart } from '../aiSuggest';
import { clockBox, computeLayout, photoRect } from '../clockLayout';
import { ANIMATIONS } from '../animations';
import { applyStyle, fitClock, CLOCK_STYLES, DATE_FORMATS, DEFAULT_CONFIG, type ClockStyle } from '../clockStyles';
import { FONTS, fontProps } from '../fonts';
import { Slider } from '../components/Slider';
import { Button, Chip, Row } from '../components/ui';
import { WallpaperPreview, type PreviewMode } from '../components/WallpaperPreview';
import { clockColors, colors, space } from '../theme';

type Tab = 'ai' | 'photo' | 'clock' | 'date' | 'effects' | 'wake' | 'info' | 'mask' | 'depth' | 'motion' | 'export';
const TABS: { id: Tab; label: string }[] = [
  { id: 'ai', label: 'AI ✨' },
  { id: 'photo', label: 'Photo' },
  { id: 'clock', label: 'Clock' },
  { id: 'date', label: 'Date' },
  { id: 'effects', label: 'Effects' },
  { id: 'wake', label: 'Wake animation' },
  { id: 'info', label: 'Info' },
  { id: 'mask', label: 'Brush' },
  { id: 'depth', label: 'Depth' },
  { id: 'motion', label: '3D' },
  { id: 'export', label: 'Export' },
];

type Preset = { id: string; name: string; clock: ClockConfig; date: DateConfig; info: WallpaperConfig['info'] };

/** Saved next to the project's layers so a wallpaper can be reopened and edited later. */
export type ProjectState = { v: 1; result: ProcessResult; mask: string; foreground: string; config: WallpaperConfig };

const pct = (v: number) => `${Math.round(v * 100)}%`;

export function EditorScreen({
  project,
  initial,
  onClose,
}: {
  project: ProcessResult;
  initial?: { config: WallpaperConfig; mask: string; foreground: string };
  onClose: () => void;
}) {
  const screen = Dimensions.get('screen');
  const previewH = Math.min(screen.height * 0.5, 500);
  const previewW = previewH * (screen.width / screen.height);
  const image = { width: project.width, height: project.height };

  const [tab, setTab] = useState<Tab>(initial ? 'clock' : 'ai');
  const [config, setConfig] = useState<WallpaperConfig>(
    () => initial?.config ?? autoPlace(DEFAULT_CONFIG, project, image, previewW, previewH)
  );
  const [maskHistory, setMaskHistory] = useState<string[]>([initial?.mask ?? project.mask]);
  const [foreground, setForeground] = useState(initial?.foreground ?? project.foreground);
  const [brushMode, setBrushMode] = useState<'brush' | 'erase'>('brush');
  const [brushSize, setBrushSize] = useState(36);
  const [busy, setBusy] = useState<string | null>(null);
  const [playToken, setPlayToken] = useState(0);
  const [liveActive, setLiveActive] = useState(() => Depthify.isLiveWallpaperActive());
  const [presets, setPresets] = useState<Preset[]>(() => Depthify.readStore<Preset[]>('presets', []));

  // ---- AI: analyse the photo (offline) and suggest a look, placement, effects and animations ----
  const [analysis, setAnalysis] = useState<WallpaperAnalysis | null>(null);
  const [aiError, setAiError] = useState(false);
  const [aiVariant, setAiVariant] = useState(0);
  const suggestion: Suggestion | null = useMemo(() => (analysis ? suggest(analysis, aiVariant) : null), [analysis, aiVariant]);
  const autoApplied = useRef(false);
  useEffect(() => {
    let alive = true;
    Depthify.analyzeWallpaper({ source: project.source, depth: project.depth, mask: initial?.mask ?? project.mask })
      .then((a) => alive && setAnalysis(a))
      .catch(() => alive && setAiError(true));
    return () => {
      alive = false;
    };
  }, [project]);
  // A brand-new wallpaper starts from the AI's suggestions.
  useEffect(() => {
    if (!suggestion || initial || autoApplied.current) return;
    autoApplied.current = true;
    setConfig((cfg) => applySuggestion(cfg, suggestion, ['look', 'place', 'effects', 'animation'], image, previewW, previewH));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestion]);
  const applyAi = (parts: SuggestionPart[]) => {
    if (!suggestion) return;
    setConfig((cfg) => applySuggestion(cfg, suggestion, parts, image, previewW, previewH));
    if (parts.includes('animation')) setPlayToken((n) => n + 1);
  };
  /** Next ranked idea (look + animation), applied straight away and played. */
  const anotherIdea = () => {
    if (!analysis) return;
    const v = aiVariant + 1;
    setAiVariant(v);
    const sg = suggest(analysis, v);
    setConfig((cfg) => applySuggestion(cfg, sg, ['look', 'effects', 'animation'], image, previewW, previewH));
    setPlayToken((n) => n + 1);
  };

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => st === 'active' && setLiveActive(Depthify.isLiveWallpaperActive()));
    return () => sub.remove();
  }, []);

  // Autosave (debounced) so every wallpaper can be reopened from the home screen.
  const mask = maskHistory[maskHistory.length - 1];
  const saveTimer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      const state: ProjectState = { v: 1, result: project, mask, foreground, config };
      Depthify.saveProjectState(project.projectDir, state).catch(() => {});
      // the lock screen follows every change when this is the live wallpaper
      Depthify.syncLive({ source: project.source, mid: project.mid, foreground }, config).catch(() => {});
    }, 600);
    return () => clearTimeout(saveTimer.current);
  }, [config, mask, foreground, project]);

  const mode: PreviewMode = tab === 'mask' ? 'mask' : tab === 'depth' ? 'depth' : 'wallpaper';
  const editable = tab === 'ai' || tab === 'photo' || tab === 'clock' || tab === 'date' || tab === 'effects' || tab === 'info';
  const layers = { source: project.source, mid: project.mid, foreground, depth: project.depth };
  const setClock = (patch: Partial<ClockConfig>) => setConfig((c) => ({ ...c, clock: { ...c.clock, ...patch } }));
  const setDate = (patch: Partial<DateConfig>) => setConfig((c) => ({ ...c, date: { ...c.date, ...patch } }));
  const setAnim = (patch: Partial<AnimConfig>, play = true) => {
    setConfig((c) => ({ ...c, anim: { ...c.anim, ...patch } }));
    if (play) setPlayToken((n) => n + 1);
  };
  const setInfo = (patch: Partial<WallpaperConfig['info']>) => setConfig((c) => ({ ...c, info: { ...c.info, ...patch } }));
  const palette = useMemo(() => {
    const all = [...clockColors, ...(project.palette ?? [])].map((c) => c.toUpperCase());
    return all.filter((c, i) => all.indexOf(c) === i);
  }, [project.palette]);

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
      const res = await Depthify.applyMaskStrokes(project.projectDir, mask, [stroke]);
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

  // ---- presets ----
  const savePresets = (list: Preset[]) => {
    setPresets(list);
    Depthify.writeStore('presets', list).catch(() => {});
  };
  const addPreset = () => {
    const name = `${CLOCK_STYLES.find((x) => x.id === config.clock.styleId)?.label ?? 'Custom'} ${presets.length + 1}`;
    savePresets([...presets, { id: String(Date.now()), name, clock: config.clock, date: config.date, info: config.info }]);
  };
  const usePreset = (p: Preset) =>
    // keep this photo's placement; take the look
    setConfig((c) => ({
      ...c,
      clock: { ...c.clock, ...p.clock, x: c.clock.x, y: c.clock.y },
      date: { ...c.date, ...p.date, x: c.date.x, y: c.date.y },
      info: p.info,
    }));
  const deletePreset = (p: Preset) =>
    Alert.alert('Delete preset?', p.name, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => savePresets(presets.filter((x) => x.id !== p.id)) },
    ]);

  // ---- export ----
  const exportSize = () => ({
    w: PixelRatio.getPixelSizeForLayoutSize(screen.width),
    h: PixelRatio.getPixelSizeForLayoutSize(screen.height),
  });
  const renderPng = (drawClock: boolean) => {
    const { w, h } = exportSize();
    return Depthify.renderWallpaper(layers, config, w, h, drawClock);
  };
  const saveGallery = () =>
    run('save', async () => {
      await Depthify.saveToGallery(await renderPng(true));
      Alert.alert('Saved', 'Wallpaper saved to Pictures/Depthify.');
    });
  const setStatic = (target: 'home' | 'lock' | 'both') =>
    Alert.alert(
      'Still image, no clock',
      'A still image cannot show the time, so it is applied WITHOUT the clock' +
        (target !== 'home' ? ' and replaces the live Depthify wallpaper on the lock screen.' : '.') +
        '\n\nFor a ticking clock use "Set as live wallpaper" instead.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Apply still image',
          onPress: () =>
            run('static', async () => {
              await Depthify.setStaticWallpaper(await renderPng(false), target);
              setLiveActive(Depthify.isLiveWallpaperActive());
            }),
        },
      ]
    );
  const sameOnAod = () =>
    Alert.alert(
      'Lock screen + AOD',
      "Your lock screen becomes this scene as a picture, so Samsung can show it on the Always On Display too. " +
        "Both use Samsung's clock, which always shows the right time. The Depthify clock, wake animation and 3D motion " +
        "stay on your home screen (if Depthify is live there).\n\nThen check: Settings → Lock screen and AOD → " +
        "Always On Display → Show lock screen wallpaper = On.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Apply',
          onPress: () =>
            run('aodsync', async () => {
              await Depthify.setStaticWallpaper(await renderPng(false), 'lock');
              setLiveActive(Depthify.isLiveWallpaperActive());
              Alert.alert('Done', 'Lock screen and AOD now use this wallpaper with the real-time clock.');
            }),
        },
      ]
    );
  const saveAod = () =>
    run('aod', async () => {
      await Depthify.saveToGallery(await Depthify.renderAodImage(foreground));
      Alert.alert('Saved', 'AOD image saved to Pictures/Depthify. Pick it in Always On Display → Clock style → Image.');
    });
  const setLive = () =>
    run('live', async () => {
      const res = await Depthify.applyLiveWallpaper(layers, config);
      if (!res.openedPicker) Alert.alert('Updated', 'Your Depthify live wallpaper was updated.');
      else
        Alert.alert(
          'Almost done',
          'On the next screen tap "Set wallpaper" and choose "Home and lock screens" so the clock also ticks on the lock screen.'
        );
    });

  const c = config.clock;
  const d = config.date;

  return (
    <View style={s.root}>
      <View style={s.header}>
        <Pressable onPress={onClose} hitSlop={12}>
          <Text style={s.back}>‹  Wallpapers</Text>
        </Pressable>
        <Text style={s.badge}>
          {project.depthModel === 'fallback' ? 'heuristic depth' : 'MiDaS'} · {project.segmentationModel === 'fallback' ? 'depth mask' : 'U²-Net'}
        </Text>
      </View>

      <View style={s.previewWrap}>
        {tab === 'wake' ? (
          <View style={[s.nativePreview, { width: previewW, height: previewH }]}>
            <DepthPreview
              style={StyleSheet.absoluteFill}
              layersJson={JSON.stringify({ source: project.source, mid: project.mid, foreground })}
              configJson={JSON.stringify(config)}
              playToken={playToken}
            />
          </View>
        ) : (
        <WallpaperPreview
          width={previewW}
          height={previewH}
          image={image}
          layers={layers}
          config={config}
          mode={mode}
          brush={{ mode: brushMode, sizePx: brushSize }}
          onStroke={onStroke}
          onConfigChange={editable ? setConfig : undefined}
          gestureTarget={tab === 'photo' ? 'photo' : 'clock'}
          stretchTarget={tab === 'clock' ? 'clock' : tab === 'date' ? 'date' : undefined}
          preventDateOverlap
        />
        )}
        {busy === 'mask' ? <Text style={s.working}>Refining mask…</Text> : null}
        {editable ? (
          <Text style={s.gestureHint}>
            {tab === 'photo'
              ? 'Drag to move the photo · pinch to zoom in or out'
              : tab === 'clock' || tab === 'date'
                ? 'Drag the dots to stretch · drag to move · pinch to resize · twist to rotate'
                : 'Drag to move · pinch to resize · twist to rotate'}
          </Text>
        ) : null}
        {tab === 'wake' ? <Text style={s.gestureHint}>Clock and date animations, as they play when you press the power button</Text> : null}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabsBar} contentContainerStyle={s.tabs}>
        {TABS.map((t) => (
          <Chip key={t.id} label={t.label} active={tab === t.id} onPress={() => setTab(t.id)} />
        ))}
      </ScrollView>

      <ScrollView style={s.panel} contentContainerStyle={{ paddingBottom: space(12) }} keyboardShouldPersistTaps="handled">
        {tab === 'ai' && (
          <>
            {!analysis && !aiError ? <Text style={s.help}>Analysing your photo on the phone…</Text> : null}
            {aiError ? <Text style={s.help}>Couldn't analyse this photo.</Text> : null}
            {analysis && suggestion ? (
              <>
                <Label text="What the AI found" />
                <AiRow k="Scene" v={`${suggestion.sceneLabel} · ${Math.round(suggestion.confidence * 100)}% sure`} />
                <AiRow k="Main subject" v={analysis.subject.present ? `Yes · ${Math.round(analysis.subject.coverage * 100)}% of the photo` : 'None found'} />
                <AiRow k="Depth" v={!analysis.depth.available ? 'Not available' : analysis.depth.range > 0.35 ? 'Strong (clear layers)' : 'Shallow'} />
                <AiRow k="Brightness" v={analysis.brightness < 0.3 ? 'Dark' : analysis.brightness > 0.65 ? 'Bright' : 'Medium'} />
                <AiRow k="Clock area" v={analysis.clockArea.brightness > 0.6 ? 'Bright' : analysis.clockArea.brightness > 0.45 ? 'Medium' : 'Dark'} />
                <View style={s.aiColors}>
                  {analysis.dominant.map((d) => (
                    <View key={d.color} style={[s.aiColor, { backgroundColor: d.color, flex: Math.max(0.15, d.share) }]} />
                  ))}
                </View>

                <Label text={aiVariant ? `Suggestions · idea ${(aiVariant % 4) + 1} of 4` : 'Suggestions'} />
                <AiCard title="Clock look" why={suggestion.reasons.look} onApply={() => applyAi(['look'])} swatch={suggestion.color} />
                <AiCard title="Placement" why={suggestion.reasons.place} onApply={() => applyAi(['place'])} />
                <AiCard title="3D effects" why={suggestion.reasons.effects} onApply={() => applyAi(['effects'])} />
                <AiCard title="Animation" why={`${suggestion.reasons.animation} (${animLabel(suggestion.clockAnim)} + ${animLabel(suggestion.dateAnim)})`}
                  onApply={() => applyAi(['animation'])} />
                <Button title="✨  Apply all suggestions" onPress={() => applyAi(['look', 'place', 'effects', 'animation'])} />
                <View style={{ height: space(2) }} />
                <Button title="🔀  Another idea (look + animation)" variant="ghost" onPress={anotherIdea} />
                <Text style={s.help}>
                  {initial ? '' : 'Already applied to this new wallpaper. '}Everything runs offline on your phone (MiDaS depth + U²-Net
                  subject + colour analysis). You can still change anything in the other tabs.
                </Text>
              </>
            ) : null}
          </>
        )}

        {tab === 'photo' && (
          <>
            <Slider label="Zoom" value={config.image.scale} min={0.4} max={5} format={(v) => `${v.toFixed(2)}×`}
              onChange={(v) => setConfig((x) => ({ ...x, image: { ...x.image, scale: v } }))} />
            <Slider label="Left / right" value={config.image.x} min={-1} max={1} format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => setConfig((x) => ({ ...x, image: { ...x.image, x: v } }))} />
            <Slider label="Up / down" value={config.image.y} min={-1} max={1} format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => setConfig((x) => ({ ...x, image: { ...x.image, y: v } }))} />
            <Row style={{ marginTop: space(3) }}>
              <Button variant="ghost" title="Reset photo" style={{ flex: 1 }}
                onPress={() => setConfig((x) => ({ ...x, image: { scale: 1, x: 0, y: 0 } }))} />
              <Button variant="ghost" title="Auto-place clock" style={{ flex: 1 }}
                onPress={() => setConfig((cfg) => autoPlace(cfg, project, image, previewW, previewH))} />
            </Row>
            <Text style={s.help}>
              The subject cut-out moves and zooms with the photo, so the depth effect stays aligned. Zooming out below 1×
              leaves black (AMOLED) borders.
            </Text>
          </>
        )}

        {tab === 'clock' && (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
              {CLOCK_STYLES.map((cs) => (
                <StyleCard key={cs.id} style={cs} active={c.styleId === cs.id} color={c.color}
                  onPress={() => setConfig((cfg) => ({ ...cfg, clock: applyStyle(cfg.clock, cs) }))} />
              ))}
            </ScrollView>

            {presets.length > 0 ? (
              <>
                <Label text="My presets (long-press to delete)" />
                <Row>
                  {presets.map((p) => (
                    <Pressable key={p.id} onPress={() => usePreset(p)} onLongPress={() => deletePreset(p)} style={s.presetChip}>
                      <Text style={s.presetText}>{p.name}</Text>
                    </Pressable>
                  ))}
                </Row>
              </>
            ) : null}

            <Label text="Colour" />
            <Swatches colors={palette} value={c.color} onChange={(v) => setClock({ color: v })} />
            {c.fill === 'gradient' || c.fill === 'duo' ? (
              <>
                <Label text={c.fill === 'duo' ? 'Minutes colour' : 'Gradient end'} />
                <Swatches colors={palette} value={c.color2} onChange={(v) => setClock({ color2: v })} />
              </>
            ) : null}
            {project.palette?.length ? <Text style={s.small}>The last colours come from your photo.</Text> : null}

            <Slider label="Size" value={c.size} min={0.08} max={1.1} format={pct} onChange={(v) => setClock({ size: v })} />
            <Slider label="Stretch width" value={c.stretchX ?? 1} min={0.5} max={3} format={pct} onChange={(v) => setClock({ stretchX: v })} />
            <Slider label="Stretch height" value={c.stretchY ?? 1} min={0.5} max={3} format={pct} onChange={(v) => setClock({ stretchY: v })} />
            {(c.stretchX ?? 1) !== 1 || (c.stretchY ?? 1) !== 1 ? (
              <Chip label="Reset stretch" onPress={() => setClock({ stretchX: 1, stretchY: 1 })} />
            ) : null}

            {c.kind !== 'analog' ? (
              <>
                <Label text="Font" />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
                  {FONTS.map((f) => (
                    <Pressable key={f.id} onPress={() => setClock({ fontId: f.id })}
                      style={[s.fontCard, c.fontId === f.id && s.cardOn]}>
                      <Text style={[s.fontSample, fontProps(f.id)]}>12</Text>
                      <Text style={s.fontLabel}>{f.label}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
                <Label text="Fill" />
                <Row>
                  {(['solid', 'gradient', 'glass', 'duo'] as const).map((f) => (
                    <Chip key={f} label={cap(f === 'duo' ? 'two-tone' : f)} active={c.fill === f} onPress={() => setClock({ fill: f })} />
                  ))}
                  <Chip label="Outline" active={c.outline} onPress={() => setClock({ outline: !c.outline })} />
                </Row>
                {c.kind === 'digital' ? (
                  <>
                    <Label text="Separator" />
                    <Row>
                      {[':', '', '.', ' ', '·'].map((sep) => (
                        <Chip key={sep || 'none'} label={sep === '' ? 'None' : sep === ' ' ? 'Space' : sep}
                          active={c.separator === sep} onPress={() => setClock({ separator: sep })} />
                      ))}
                    </Row>
                  </>
                ) : null}
                <Slider label="Spacing" value={c.letterSpacing} min={-0.12} max={0.3} format={(v) => v.toFixed(2)}
                  onChange={(v) => setClock({ letterSpacing: v })} />
                {c.kind === 'stacked' ? (
                  <Slider label="Line gap" value={c.lineSpacing} min={0.5} max={1.3} format={(v) => v.toFixed(2)}
                    onChange={(v) => setClock({ lineSpacing: v })} />
                ) : null}
              </>
            ) : null}
            <Toggle label={c.kind === 'analog' ? 'Seconds hand' : 'Show seconds'} value={c.seconds}
              onChange={(v) => setConfig((x) => ({ ...x, clock: fitClock({ ...x.clock, seconds: v }) }))} />

            <Label text="Alignment" />
            <AlignChips value={c.align} onChange={(a) => setClock({ align: a, x: a === 'left' ? 0.08 : a === 'right' ? 0.92 : 0.5 })} />
            <Slider label="Rotation" value={c.rotation} min={-180} max={180} step={1} format={(v) => `${Math.round(v)}°`}
              onChange={(v) => setClock({ rotation: v })} />
            <Slider label="Opacity" value={c.opacity} min={0.1} max={1} format={pct} onChange={(v) => setClock({ opacity: v })} />
            {c.kind !== 'analog' ? <Toggle label="24-hour" value={c.use24h} onChange={(v) => setClock({ use24h: v })} /> : null}

            <Row style={{ marginTop: space(3) }}>
              <Button variant="ghost" title="Auto-place" style={{ flex: 1 }}
                onPress={() => setConfig((cfg) => autoPlace(cfg, project, image, previewW, previewH))} />
              <Button variant="ghost" title="Save preset" style={{ flex: 1 }} onPress={addPreset} />
            </Row>
            <Text style={s.help}>Auto-place puts the clock just behind the top of your subject. Everything is saved with this wallpaper.</Text>
          </>
        )}

        {tab === 'date' && (
          <>
            <Toggle label="Show date" value={d.show} onChange={(v) => setDate({ show: v })} />
            {d.show ? (
              <>
                <Label text="Format" />
                <Row>
                  {DATE_FORMATS.map((f) => (
                    <Chip key={f.id} label={f.example} active={d.format === f.id} onPress={() => setDate({ format: f.id })} />
                  ))}
                </Row>
                <Label text="Font" />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
                  {FONTS.map((f) => (
                    <Pressable key={f.id} onPress={() => setDate({ fontId: f.id })} style={[s.fontCard, d.fontId === f.id && s.cardOn]}>
                      <Text style={[s.fontSample, { fontSize: 18 }, fontProps(f.id)]}>Wed</Text>
                      <Text style={s.fontLabel}>{f.label}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
                <Label text="Colour" />
                <Row>
                  <Chip label="Same as clock" active={d.color === ''} onPress={() => setDate({ color: '' })} />
                </Row>
                <Swatches colors={palette} value={d.color} onChange={(v) => setDate({ color: v })} />
                <Slider label="Size" value={d.size} min={0.02} max={0.12} format={pct} onChange={(v) => setDate({ size: v })} />
                <Slider label="Stretch width" value={d.stretchX ?? 1} min={0.5} max={3} format={pct} onChange={(v) => setDate({ stretchX: v })} />
                <Slider label="Stretch height" value={d.stretchY ?? 1} min={0.5} max={3} format={pct} onChange={(v) => setDate({ stretchY: v })} />
                {(d.stretchX ?? 1) !== 1 || (d.stretchY ?? 1) !== 1 ? (
                  <Chip label="Reset stretch" onPress={() => setDate({ stretchX: 1, stretchY: 1 })} />
                ) : null}
                <Slider label="Spacing" value={d.letterSpacing} min={-0.05} max={0.5} format={(v) => v.toFixed(2)}
                  onChange={(v) => setDate({ letterSpacing: v })} />
                <Slider label="Opacity" value={d.opacity} min={0.1} max={1} format={pct} onChange={(v) => setDate({ opacity: v })} />

                <Toggle label="Attached to the clock" value={d.attached}
                  onChange={(v) => {
                    if (v) return setDate({ attached: true });
                    // detach where it currently is, so nothing jumps
                    const L = computeLayout(config, previewW, previewH);
                    setDate({ attached: false, align: c.align, x: c.x, y: (L.dateBaseline - L.dateAsc) / previewH });
                  }} />
                {d.attached ? (
                  <>
                    <Row>
                      <Chip label="Above clock" active={d.position === 'above'} onPress={() => setDate({ position: 'above' })} />
                      <Chip label="Below clock" active={d.position === 'below'} onPress={() => setDate({ position: 'below' })} />
                    </Row>
                    <Slider label="Gap" value={d.gap} min={-0.05} max={0.15} format={(v) => v.toFixed(3)} onChange={(v) => setDate({ gap: v })} />
                  </>
                ) : (
                  <>
                    <Label text="Alignment" />
                    <AlignChips value={d.align} onChange={(a) => setDate({ align: a })} />
                    <Text style={s.help}>Drag the date on the preview to place it anywhere. It won't be dropped on top of the clock.</Text>
                  </>
                )}
              </>
            ) : null}
          </>
        )}

        {tab === 'effects' && (
          <>
            <Label text="Depth effect" />
            <Slider label="Behind subject" value={c.overlap} min={0} max={1} format={pct} onChange={(v) => setClock({ overlap: v })} />
            <Text style={s.small}>100% = the subject fully covers the clock. Lower it to let the clock show through.</Text>
            <Label text="Shadow" />
            <Row>
              {(['none', 'soft', 'strong'] as const).map((sh) => (
                <Chip key={sh} label={cap(sh)} active={c.shadow === sh} onPress={() => setClock({ shadow: sh })} />
              ))}
            </Row>
            <Slider label="Glow" value={c.glow} min={0} max={1} format={pct} onChange={(v) => setClock({ glow: v })} />
            <Slider label="Dim photo" value={config.dim} min={0} max={0.6} format={pct} onChange={(v) => setConfig((x) => ({ ...x, dim: v }))} />
          </>
        )}

        {tab === 'wake' && (
          <>
            <Button title="▶  Play animation" onPress={() => setPlayToken((n) => n + 1)} />
            <Toggle label="Animate when the screen turns on" value={config.anim.enabled} onChange={(v) => setAnim({ enabled: v }, false)} />
            {!config.anim.enabled ? (
              <Text style={s.small}>Off: the lock screen shows the clock without an animation. Pick an animation below to turn it on.</Text>
            ) : null}
            <Toggle label="Random animation every time" value={config.anim.random} onChange={(v) => setAnim(v ? { random: v, enabled: true } : { random: v })} />
            {!config.anim.random ? (
              <>
                <Label text="Clock animation" />
                <Row>
                  {ANIMATIONS.map((a) => (
                    <Chip key={a.id} label={a.label} active={config.anim.clock === a.id} onPress={() => setAnim({ clock: a.id, enabled: true })} />
                  ))}
                </Row>
                <Label text="Date animation" />
                <Row>
                  {ANIMATIONS.filter((a) => a.id !== 'depth').map((a) => (
                    <Chip key={a.id} label={a.label} active={config.anim.date === a.id} onPress={() => setAnim({ date: a.id, enabled: true })} />
                  ))}
                </Row>
              </>
            ) : null}
            <Slider label="Duration" value={config.anim.duration} min={300} max={3000} step={50}
              format={(v) => `${(v / 1000).toFixed(2)}s`} onChange={(v) => setAnim({ duration: v }, false)} />
            <Slider label="Date delay" value={config.anim.dateDelay} min={0} max={1500} step={50}
              format={(v) => `${(v / 1000).toFixed(2)}s`} onChange={(v) => setAnim({ dateDelay: v }, false)} />
            <Text style={s.help}>
              Plays every time you press the power button and the lock screen appears. The clock keeps the real time
              while it animates. Works with the live wallpaper (Export → Set as live wallpaper).
            </Text>
          </>
        )}

        {tab === 'info' && (
          <>
            <Toggle label="Greeting (Good morning…)" value={config.info.greeting} onChange={(v) => setInfo({ greeting: v })} />
            <Toggle label="Battery" value={config.info.battery} onChange={(v) => setInfo({ battery: v })} />
            <Toggle label="Next alarm" value={config.info.alarm} onChange={(v) => setInfo({ alarm: v })} />
            <Toggle label="Day progress" value={config.info.dayProgress} onChange={(v) => setInfo({ dayProgress: v })} />
            <Text style={s.help}>
              Shown in a small line under the clock, in the date's font and colour. All of it is read on the phone —
              no internet needed.
            </Text>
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
            <Slider label="Brush size" value={brushSize} min={8} max={120} step={2} format={(v) => `${Math.round(v)}px`} onChange={setBrushSize} />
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
            <Toggle label="3D parallax (gyroscope)" value={config.parallax.enabled}
              onChange={(v) => setConfig((x) => ({ ...x, parallax: { ...x.parallax, enabled: v } }))} />
            {config.parallax.enabled ? (
              <>
                <Slider label="Strength" value={config.parallax.strength} min={0.2} max={2} format={(v) => `${v.toFixed(1)}×`}
                  onChange={(v) => setConfig((x) => ({ ...x, parallax: { ...x.parallax, strength: v } }))} />
                <Toggle label="Touch parallax (drag & home-page swipes)" value={config.parallax.touch}
                  onChange={(v) => setConfig((x) => ({ ...x, parallax: { ...x.parallax, touch: v } }))} />
              </>
            ) : null}
            <Label text="Depth" />
            <Slider label="Background blur" value={config.depth.blur} min={0} max={1} format={pct}
              onChange={(v) => setConfig((x) => ({ ...x, depth: { ...x.depth, blur: v } }))} />
            <Slider label="Subject shadow" value={config.depth.shadow} min={0} max={1} format={pct}
              onChange={(v) => setConfig((x) => ({ ...x, depth: { ...x.depth, shadow: v } }))} />
            <Slider label="3D zoom on wake" value={config.depth.zoom} min={0} max={1} format={pct}
              onChange={(v) => setConfig((x) => ({ ...x, depth: { ...x.depth, zoom: v } }))} />
            <Text style={s.help}>
              Tilt your phone to preview: near layers move more than far ones. Blur keeps your subject sharp like a portrait
              photo; the shadow falls on the clock behind you. See the 3D zoom in the Wake animation tab (▶ Play).
              Touch parallax works on the home screen (the lock screen keeps touches for itself).
            </Text>
          </>
        )}

        {tab === 'export' && (
          <View style={{ gap: space(3) }}>
            <View style={s.liveStatus}>
              <View style={[s.liveDot, { backgroundColor: liveActive ? colors.ok : colors.danger }]} />
              <Text style={s.liveText}>
                {liveActive ? 'Depthify live wallpaper is active' : 'Live wallpaper is not active, so the clock cannot tick'}
              </Text>
            </View>
            <Button title={liveActive ? 'Update live wallpaper' : 'Set as live wallpaper (ticking clock + 3D)'} onPress={setLive} loading={busy === 'live'} />
            <Text style={s.small}>
              Only the live wallpaper has a real clock: it ticks every second, follows time and time-zone changes, and plays
              the wake animation. In the system screen choose "Home and lock screens".
            </Text>
            {liveActive ? (
              <Button variant="ghost" title="Choose screens again (home / lock / both)"
                onPress={() => run('live', async () => { await Depthify.applyLiveWallpaper(layers, config, true); })} />
            ) : null}
            <Label text="Always On Display" />
            <Button variant="ghost" title="Same wallpaper on lock screen + AOD" onPress={sameOnAod} loading={busy === 'aodsync'} />
            <Text style={s.small}>
              Android only lets the phone maker draw on the AOD, never an app. Samsung's AOD can show your lock-screen
              wallpaper ("Show lock screen wallpaper") with its own always-correct clock, but only when the lock screen is a
              picture. This puts this exact scene on the lock screen as a picture, so lock screen and AOD match, with Samsung's
              real-time clock. Your home screen keeps the live Depthify wallpaper.
            </Text>
            <Button variant="ghost" title="Save AOD image (your cut-out on black)" onPress={saveAod} loading={busy === 'aod'} />
            <Text style={s.small}>
              Or keep Depthify live on the lock screen and use this image in Always On Display → Clock style → Image. Tapping
              the AOD opens the lock screen and plays your wake animation.
            </Text>
            <Label text="Still image (no clock)" />
            <Row>
              <Button variant="ghost" title="Home" onPress={() => setStatic('home')} loading={busy === 'static'} style={{ flex: 1 }} />
              <Button variant="ghost" title="Lock" onPress={() => setStatic('lock')} loading={busy === 'static'} style={{ flex: 1 }} />
              <Button variant="ghost" title="Both" onPress={() => setStatic('both')} loading={busy === 'static'} style={{ flex: 1 }} />
            </Row>
            <Button variant="ghost" title="Save PNG to gallery" onPress={saveGallery} loading={busy === 'save'} />
            <Text style={s.small}>Images are rendered at your screen resolution ({exportSize().w}×{exportSize().h}).</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

/** Put the clock just behind the top of the subject's head (mapped through the same cover-fit as the renderer). */
function autoPlace(
  cfg: WallpaperConfig,
  project: ProcessResult,
  image: { width: number; height: number },
  w: number,
  h: number
): WallpaperConfig {
  const subj = project.subject;
  if (!subj) return cfg;
  const P = photoRect(cfg, image, w, h);
  const headY = (P.top + subj.top * P.dh) / h;
  const headX = (P.left + subj.centerX * P.dw) / w;

  const L = computeLayout(cfg, w, h);
  const box = clockBox(cfg, L, w);
  const clockH = (box.bottom - box.top) / h;
  // The clock's lower third tucks behind the head; keep room for a date above it.
  let y = headY - clockH * 0.66;
  const minY = cfg.date.show && cfg.date.attached && cfg.date.position === 'above' ? 0.09 : 0.05;
  y = Math.max(minY, Math.min(0.7, y));
  const x = cfg.clock.align === 'center' ? Math.min(0.7, Math.max(0.3, headX)) : cfg.clock.x;
  return { ...cfg, clock: { ...cfg.clock, x: Math.abs(x - 0.5) < 0.06 ? 0.5 : x, y } };
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const animLabel = (id: string) => ANIMATIONS.find((a) => a.id === id)?.label ?? id;

function AiRow({ k, v }: { k: string; v: string }) {
  return (
    <View style={s.aiRow}>
      <Text style={s.aiKey}>{k}</Text>
      <Text style={s.aiVal}>{v}</Text>
    </View>
  );
}

function AiCard({ title, why, onApply, swatch }: { title: string; why: string; onApply: () => void; swatch?: string }) {
  return (
    <View style={s.aiCard}>
      <View style={{ flex: 1 }}>
        <Text style={s.aiTitle}>{title}</Text>
        <Text style={s.aiWhy}>{why}</Text>
      </View>
      {swatch ? <View style={[s.swatch, { backgroundColor: swatch, marginRight: space(2) }]} /> : null}
      <Chip label="Apply" onPress={onApply} />
    </View>
  );
}

function Label({ text }: { text: string }) {
  return <Text style={s.label}>{text}</Text>;
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={s.toggle}>
      <Text style={s.toggleLabel}>{label}</Text>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.accent, false: colors.surfaceHi }} thumbColor="#fff" />
    </View>
  );
}

function Swatches({ colors: list, value, onChange }: { colors: string[]; value: string; onChange: (c: string) => void }) {
  return (
    <Row>
      {list.map((col) => (
        <Pressable key={col} onPress={() => onChange(col)}
          style={[s.swatch, { backgroundColor: col }, value.toUpperCase() === col && s.swatchOn]} />
      ))}
    </Row>
  );
}

function AlignChips({ value, onChange }: { value: Align; onChange: (a: Align) => void }) {
  return (
    <Row>
      {(['left', 'center', 'right'] as const).map((a) => (
        <Chip key={a} label={cap(a)} active={value === a} onPress={() => onChange(a)} />
      ))}
    </Row>
  );
}

/** A style preset previewed in its own font. */
function StyleCard({ style, active, color, onPress }: { style: ClockStyle; active: boolean; color: string; onPress: () => void }) {
  const tint = style.color ?? color;
  const font = fontProps(style.fontId ?? 'light');
  let sample: React.ReactNode;
  if (style.kind === 'analog') {
    sample = (
      <View style={s.analogFace}>
        <View style={[s.hand, { height: 12, transform: [{ rotate: '-60deg' }, { translateY: -6 }] }]} />
        <View style={[s.hand, { height: 16, transform: [{ rotate: '90deg' }, { translateY: -8 }] }]} />
      </View>
    );
  } else if (style.kind === 'flip') {
    sample = (
      <View style={{ flexDirection: 'row', gap: 3 }}>
        {['12', '45'].map((t) => (
          <View key={t} style={s.flipCard}>
            <Text style={[s.flipText, font, { color: tint }]}>{t}</Text>
          </View>
        ))}
      </View>
    );
  } else if (style.kind === 'stacked') {
    sample = (
      <Text style={[s.cardSample, font, { color: tint, fontSize: 17, lineHeight: 17, textAlign: 'center' }]}>
        {'12\n45'}
      </Text>
    );
  } else {
    const sep = style.separator ?? ':';
    sample = (
      <Text
        style={[
          s.cardSample,
          font,
          { color: tint },
          style.outline && { color: 'transparent', textShadowColor: tint, textShadowRadius: 1 },
          style.glow ? { textShadowColor: tint, textShadowRadius: 8 } : null,
          style.fill === 'glass' && { opacity: 0.65 },
        ]}
        numberOfLines={1}
      >
        {style.fill === 'duo' ? (
          <>
            12<Text style={{ color: style.color2 ?? tint }}>{sep}45</Text>
          </>
        ) : style.fill === 'gradient' ? (
          <>
            12{sep}<Text style={{ color: style.color2 ?? tint }}>45</Text>
          </>
        ) : (
          `12${sep}45`
        )}
      </Text>
    );
  }
  return (
    <Pressable onPress={onPress} style={[s.styleCard, active && s.cardOn]}>
      <View style={s.cardSampleWrap}>{sample}</View>
      <Text style={s.cardLabel}>{style.label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  aiRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  aiKey: { color: colors.textDim, fontSize: 14 },
  aiVal: { color: colors.text, fontSize: 14, fontWeight: '600' },
  aiColors: { flexDirection: 'row', height: 22, borderRadius: 11, overflow: 'hidden', marginTop: space(2) },
  aiColor: { height: 22 },
  aiCard: {
    flexDirection: 'row', alignItems: 'center', padding: space(3), marginBottom: space(2),
    borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceHi,
  },
  aiTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  aiWhy: { color: colors.textDim, fontSize: 13, marginTop: 2, marginRight: space(2) },
  root: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: space(5), paddingVertical: space(3) },
  back: { color: colors.text, fontSize: 15 },
  badge: { color: colors.textFaint, fontSize: 11 },
  previewWrap: { alignItems: 'center' },
  working: { position: 'absolute', bottom: space(3), color: colors.text, backgroundColor: 'rgba(0,0,0,0.7)', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12, fontSize: 12 },
  gestureHint: { color: colors.textFaint, fontSize: 11, marginTop: space(1.5) },
  // flexGrow 0: a horizontal ScrollView otherwise stretches vertically and inflates the chips
  tabsBar: { flexGrow: 0, flexShrink: 0 },
  tabs: { gap: space(2), paddingHorizontal: space(5), paddingVertical: space(3), alignItems: 'center' },
  panel: { flex: 1, paddingHorizontal: space(5) },
  label: { color: colors.textFaint, fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', marginTop: space(4), marginBottom: space(2) },
  swatch: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderColor: colors.border },
  swatchOn: { borderWidth: 3, borderColor: colors.accent },
  toggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: space(2) },
  toggleLabel: { color: colors.text, fontSize: 14 },
  help: { color: colors.textDim, fontSize: 13, lineHeight: 19, marginTop: space(3) },
  small: { color: colors.textFaint, fontSize: 12, lineHeight: 17, marginTop: space(1.5) },
  styleCard: { width: 92, height: 84, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'space-between', paddingVertical: space(2) },
  cardOn: { borderColor: colors.accent, backgroundColor: colors.accentSoft },
  cardSampleWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  cardSample: { fontSize: 24, includeFontPadding: false },
  cardLabel: { color: colors.textDim, fontSize: 11 },
  analogFace: { width: 40, height: 40, borderRadius: 20, borderWidth: 1.5, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  hand: { position: 'absolute', width: 2, backgroundColor: '#fff', borderRadius: 1 },
  flipCard: { backgroundColor: '#161618', borderRadius: 5, paddingHorizontal: 4, paddingVertical: 2 },
  flipText: { fontSize: 18, includeFontPadding: false },
  fontCard: { width: 64, height: 64, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  fontSample: { color: colors.text, fontSize: 24, includeFontPadding: false },
  fontLabel: { color: colors.textFaint, fontSize: 10, marginTop: 2 },
  nativePreview: { overflow: 'hidden', borderRadius: 28, borderWidth: 1, borderColor: colors.border, backgroundColor: '#000' },
  liveStatus: { flexDirection: 'row', alignItems: 'center', gap: space(2), paddingVertical: space(2) },
  liveDot: { width: 10, height: 10, borderRadius: 5 },
  liveText: { color: colors.text, fontSize: 13, flex: 1 },
  presetChip: { paddingHorizontal: space(4), paddingVertical: space(2), borderRadius: 999, backgroundColor: colors.surfaceHi, borderWidth: 1, borderColor: colors.border },
  presetText: { color: colors.text, fontSize: 13 },
});
