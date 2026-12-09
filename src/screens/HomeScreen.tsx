import * as ImagePicker from 'expo-image-picker';
import React, { useMemo, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';
import { Depthify, type ProcessResult } from '../../modules/depthify-native';
import { Button } from '../components/ui';
import { colors, space } from '../theme';

export function HomeScreen({ onProject }: { onProject: (p: ProcessResult) => void }) {
  const [busy, setBusy] = useState(false);
  const models = useMemo(() => Depthify.getModelStatus(), []);

  /** legacy = Android's classic file chooser (works with any gallery/file app) instead of the system photo picker. */
  const pick = async (legacy = false) => {
    let stage = 'Opening photo picker';
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1, legacy });
      console.log('[Depthify] picker', res.canceled ? 'canceled' : `${res.assets?.length ?? 0} asset(s)`);
      if (res.canceled) return;
      const uri = res.assets?.[0]?.uri;
      if (!uri) {
        Alert.alert('No photo received', 'The picker returned no image. Try "Browse files instead".');
        return;
      }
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
    <View style={s.root}>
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
    </View>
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
  root: { flex: 1, backgroundColor: colors.bg, padding: space(6), justifyContent: 'center' },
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
  link: { color: colors.textDim, textAlign: 'center', marginTop: space(4), fontSize: 13, padding: space(2) },
});
