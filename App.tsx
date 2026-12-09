import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import React, { useCallback, useEffect, useState } from 'react';
import { Platform, StatusBar as RNStatusBar, StyleSheet, Text, View } from 'react-native';
import type { ProcessResult } from './modules/depthify-native';
import { EditorScreen } from './src/screens/EditorScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { colors } from './src/theme';

export default function App() {
  const [project, setProject] = useState<ProcessResult | null>(null);
  const close = useCallback(() => setProject(null), []);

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
      {project ? <EditorScreen project={project} onClose={close} /> : <HomeScreen onProject={setProject} />}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, paddingTop: RNStatusBar.currentHeight ?? 0 },
});
