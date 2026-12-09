import { useEffect, useRef } from 'react';
import { Animated } from 'react-native';
import { Depthify } from '../../modules/depthify-native';

/** Gyroscope tilt from the Kotlin TiltSensor as Animated values (-1..1), no React re-renders per frame. */
export function useTilt(enabled: boolean) {
  const x = useRef(new Animated.Value(0)).current;
  const y = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!enabled) {
      Animated.parallel([
        Animated.spring(x, { toValue: 0, useNativeDriver: true }),
        Animated.spring(y, { toValue: 0, useNativeDriver: true }),
      ]).start();
      return;
    }
    const sub = Depthify.addTiltListener((e) => {
      x.setValue(e.x);
      y.setValue(e.y);
    });
    Depthify.startTilt();
    return () => {
      sub.remove();
      Depthify.stopTilt();
    };
  }, [enabled, x, y]);

  return { x, y };
}
