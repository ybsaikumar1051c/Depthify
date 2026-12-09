import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import React, { useCallback, useEffect, useState } from 'react';
import { Platform, StatusBar as RNStatusBar, StyleSheet, Text, View } from 'react-native';
import { EditorScreen, type ProjectState } from './src/screens/EditorScreen';
import type { ProcessResult, WallpaperConfig } from './modules/depthify-native';
import { HomeScreen } from './src/screens/HomeScreen';
import { colors } from './src/theme';

export default function App() {
  const [open, setOpen] = useState<{
    project: ProcessResult;
    initial?: { config: WallpaperConfig; mask: string; foreground: string };
  } | null>(null);
  const close = useCallback(() => setOpen(null), []);
  const openSaved = useCallback(
    (st: ProjectState) =>
      setOpen({ project: st.result, initial: { config: st.config, mask: st.mask, foreground: st.foreground } }),
    []
  );

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.bg).catch(() => {});
  }, []);

  if (Platform.OS !== 'android') {
    return (
      <View style={[s.root, { alignItems: 'center', justifyContent: 'center' }]}>
        <Text style={{ color: colors.text }}>Depthify is Android-only.</Text>
      </View>
    );
  }

  return (
    <View style={s.root}>
      <StatusBar style="light" backgroundColor={colors.bg} />
      {open ? (
        <EditorScreen key={open.project.projectDir} project={open.project} initial={open.initial} onClose={close} />
      ) : (
        <HomeScreen onProject={(project) => setOpen({ project })} onOpenSaved={openSaved} />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, paddingTop: RNStatusBar.currentHeight ?? 0 },
});
