import React, { useMemo, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Depthify, fileUri, type ProcessResult, type SavedProject } from '../../modules/depthify-native';
import { normalizeConfig } from '../clockStyles';
import { Button, Chip, Row } from '../components/ui';
import type { ProjectState } from './EditorScreen';
import { colors, space } from '../theme';

export function HomeScreen({
  onProject,
  onOpenSaved,
}: {
  onProject: (p: ProcessResult) => void;
  onOpenSaved: (s: ProjectState) => void;
}) {
  const [busy, setBusy] = useState(false);
  const models = useMemo(() => Depthify.getModelStatus(), []);
  const [saved, setSaved] = useState<SavedProject[]>(() => {
    try {
      return Depthify.listProjects();
    } catch {
      return [];
    }
  });

  // Auto-change wallpaper: cycles through all saved wallpapers (the live wallpaper does the switching).
  const ROTATION = [
    { label: 'Off', minutes: -1 },
    { label: 'Every lock', minutes: 0 },
    { label: 'Hourly', minutes: 60 },
    { label: 'Daily', minutes: 1440 },
  ];
  const [rotation, setRotationState] = useState(() => Depthify.getRotation()?.interval ?? -1);
  const chooseRotation = async (minutes: number) => {
    const ok = await Depthify.setRotation(saved.map((p) => p.projectDir), minutes).catch(() => false);
    setRotationState(ok ? minutes : -1);
    if (ok && !Depthify.isLiveWallpaperActive()) {
      Alert.alert('One more step', 'Open any wallpaper → Export → Set as live wallpaper. Auto-change works with the live wallpaper.');
    }
  };

  const openSaved = (p: SavedProject) => {
    try {
      const raw = Depthify.loadProjectState(p.projectDir);
      if (!raw) throw new Error('This wallpaper has no saved state.');
      const st = JSON.parse(raw) as ProjectState;
      onOpenSaved({ ...st, config: normalizeConfig(st.config) });
    } catch (e: any) {
      Alert.alert('Could not open', String(e?.message ?? e));
    }
  };

  const remove = (p: SavedProject) =>
    Alert.alert('Delete this wallpaper?', 'Its layers and settings are removed from the app. A live wallpaper already in use keeps its own copy.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await Depthify.deleteProject(p.projectDir).catch(() => {});
          const rest = saved.filter((x) => x.projectDir !== p.projectDir);
          setSaved(rest);
          if (rotation >= 0) {
            const ok = await Depthify.setRotation(rest.map((x) => x.projectDir), rotation).catch(() => false);
            if (!ok) setRotationState(-1);
          }
        },
      },
    ]);

  /** legacy = Android's classic file chooser (works with any gallery/file app) instead of the system photo picker. */
  const pick = async (legacy = false) => {
    let stage = 'Opening photo picker';
    try {
      const uri = await Depthify.pickImage(legacy);
      console.log('[Depthify] picker', uri ? 'got image' : 'canceled');
      if (!uri) return;
      stage = 'Processing photo';
      setBusy(true);
      // Runs MiDaS (depth) + U2-Netp (subject) on-device. No network involved.
      const project = await Depthify.processImage(uri, 1600);
      console.log('[Depthify] processed', project.depthModel, project.segmentationModel, project.width, project.height);
      onProject(project);
    } catch (e: any) {
      console.error('[Depthify] ' + stage + ' failed', e);
      Alert.alert(`${stage} failed`, String(e?.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={s.root}>
      <View style={s.hero}>
        <Text style={s.logo}>Depthify</Text>
        <Text style={s.tag}>AI depth wallpapers. Clock behind your subject. Real 3D parallax.</Text>
      </View>

      <View style={s.card}>
        <Text style={s.cardTitle}>On-device AI</Text>
        <ModelRow label="Depth (MiDaS small)" ok={models.depth} />
        <ModelRow label="Subject (U²-Net portable)" ok={models.segmentation} />
        <Text style={s.note}>Runs 100% offline · no account · no uploads</Text>
      </View>

      <Button title={busy ? 'Analysing depth…' : 'Choose a photo'} onPress={() => pick(false)} loading={busy} style={{ marginTop: space(8) }} />
      {busy ? (
        <Text style={s.hint}>Usually 1–4 seconds on a modern phone</Text>
      ) : (
        <Text style={s.link} onPress={() => pick(true)}>
          Browse files instead
        </Text>
      )}

      {saved.length > 0 && !busy ? (
        <View style={{ marginTop: space(8) }}>
          <Text style={s.cardTitle}>Your wallpapers</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(3) }}>
            {saved.map((p) => (
              <Pressable key={p.projectDir} onPress={() => openSaved(p)} onLongPress={() => remove(p)}>
                <Image source={{ uri: `${fileUri(p.source)}?t=${p.modified}` }} style={s.thumb} />
              </Pressable>
            ))}
          </ScrollView>
          <Text style={s.note}>Tap to edit · long-press to delete</Text>
          {saved.length >= 2 ? (
            <>
              <Text style={[s.cardTitle, { marginTop: space(5) }]}>Auto-change wallpaper</Text>
              <Row>
                {ROTATION.map((r) => (
                  <Chip key={r.label} label={r.label} active={rotation === r.minutes} onPress={() => chooseRotation(r.minutes)} />
                ))}
              </Row>
              <Text style={s.note}>Cycles through all your saved wallpapers while the screen is off.</Text>
            </>
          ) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}

function ModelRow({ label, ok }: { label: string; ok: boolean }) {
  return (
    <View style={s.modelRow}>
      <View style={[s.dot, { backgroundColor: ok ? colors.ok : colors.textFaint }]} />
      <Text style={s.modelLabel}>{label}</Text>
      <Text style={[s.modelState, { color: ok ? colors.ok : colors.textDim }]}>{ok ? 'bundled' : 'fallback'}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flexGrow: 1, padding: space(6), justifyContent: 'center' },
  hero: { marginBottom: space(10) },
  logo: { color: colors.text, fontSize: 52, fontFamily: 'sans-serif-thin', letterSpacing: -1.5 },
  tag: { color: colors.textDim, fontSize: 15, marginTop: space(2), lineHeight: 22 },
  card: { backgroundColor: colors.surface, borderRadius: 20, borderWidth: 1, borderColor: colors.border, padding: space(5) },
  cardTitle: { color: colors.text, fontSize: 15, fontWeight: '600', marginBottom: space(3) },
  modelRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: space(1.5) },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: space(3) },
  modelLabel: { color: colors.text, flex: 1, fontSize: 14 },
  modelState: { fontSize: 12 },
  note: { color: colors.textFaint, fontSize: 12, marginTop: space(3) },
  hint: { color: colors.textFaint, textAlign: 'center', marginTop: space(3), fontSize: 12 },
  thumb: { width: 78, height: 140, borderRadius: 14, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  link: { color: colors.textDim, textAlign: 'center', marginTop: space(4), fontSize: 13, padding: space(2) },
});
