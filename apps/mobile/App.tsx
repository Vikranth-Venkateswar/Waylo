import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { Outfit_500Medium, Outfit_600SemiBold, Outfit_700Bold, Outfit_800ExtraBold } from '@expo-google-fonts/outfit';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastHost } from './src/components';
import { RootNavigator } from './src/navigation/RootNavigator';
import { initPush } from './src/services/push';
import { queryClient } from './src/services/queryClient';
import { useLiveSession } from './src/services/realtime/liveSession';
import { SplashOverlay } from './src/screens/auth/SplashOverlay';
import { useAuthStore } from './src/stores/authStore';
import { ThemeProvider, useTheme } from './src/theme';

SplashScreen.preventAutoHideAsync().catch(() => undefined);
initPush(); // live mode + Firebase builds only; before the first render so a launch tap is caught


function Shell() {
  const t = useTheme();
  const [splashDone, setSplashDone] = useState(false);
  useLiveSession(); // live mode: realtime connection for the signed-in session (no-op in demo mode)
  return (
    <View style={{ flex: 1, backgroundColor: t.colors.bg }}>
      <StatusBar style={t.dark ? 'light' : 'dark'} />
      <RootNavigator />
      <ToastHost />
      {!splashDone ? <SplashOverlay onDone={() => setSplashDone(true)} /> : null}
    </View>
  );
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Outfit_500Medium,
    Outfit_600SemiBold,
    Outfit_700Bold,
    Outfit_800ExtraBold,
  });
  const hydrated = useAuthStore((s) => s.hydrated);
  // Live mode also waits for the stored session to be checked, so a signed-in
  // user never sees the sign-in screen flash at launch.
  const sessionChecked = useAuthStore((s) => s.sessionChecked);
  const ready = (fontsLoaded || !!fontError) && hydrated && sessionChecked;

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  if (!ready) return null;

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <Shell />
        </ThemeProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
