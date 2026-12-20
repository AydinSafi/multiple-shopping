import React, { useEffect } from 'react';
import { Stack, router } from 'expo-router';
import * as Linking from 'expo-linking';
import { ShareIntentModule, useShareIntent } from 'expo-share-intent';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CartsProvider, useCarts } from '@/context/CartsContext';
import { refreshRemoteAdapterConfig } from '@/stores/remoteConfig';
import { extractSharedProductInput } from '@/utils/shareIntent';
import { colors } from '@/theme/colors';

function ShareAndDeepLinkBridge() {
  const { setPendingSharedUrl } = useCarts();
  const incomingUrl = Linking.useLinkingURL();
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent({
    disabled: !ShareIntentModule,
    resetOnBackground: true,
  });

  // Non-blocking background refresh of remote store selector rules (cached 6h)
  useEffect(() => {
    void refreshRemoteAdapterConfig();
  }, []);

  // Handle OS Share Sheet (Paylaş -> Sepetlerim) without touching any WebView
  useEffect(() => {
    if (!hasShareIntent) return;
    const sharedInput = extractSharedProductInput({
      text: shareIntent.text,
      webUrl: shareIntent.webUrl,
    });
    if (sharedInput) {
      setPendingSharedUrl(sharedInput);
      router.navigate('/(tabs)');
    }
    resetShareIntent();
  }, [hasShareIntent, shareIntent.text, shareIntent.webUrl, resetShareIntent, setPendingSharedUrl]);

  // Handle multipleshopping://add?url=... or ?text=... deep links
  useEffect(() => {
    if (!incomingUrl) return;
    try {
      const parsed = Linking.parse(incomingUrl);
      const rawParam =
        typeof parsed.queryParams?.url === 'string'
          ? parsed.queryParams.url
          : typeof parsed.queryParams?.text === 'string'
            ? parsed.queryParams.text
            : null;
      if (rawParam && (parsed.path === 'add' || parsed.hostname === 'add')) {
        const extracted = extractSharedProductInput({ text: rawParam }) ?? rawParam;
        setPendingSharedUrl(extracted);
        router.navigate('/(tabs)');
      }
    } catch {
      // Ignore malformed deep links
    }
  }, [incomingUrl, setPendingSharedUrl]);

  return null;
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <CartsProvider>
        <StatusBar style="dark" />
        <ShareAndDeepLinkBridge />
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: colors.surface },
            headerTintColor: colors.text,
            headerTitleStyle: { fontWeight: '700' },
            headerShadowVisible: false,
            contentStyle: { backgroundColor: colors.background },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen
            name="cart/[id]"
            options={{
              title: 'Sepet Detayı',
              headerBackTitle: 'Geri',
            }}
          />
          <Stack.Screen
            name="sync/[id]"
            options={{
              title: 'Sepete Aktarılıyor',
              headerBackTitle: 'Kapat',
            }}
          />
        </Stack>
      </CartsProvider>
    </SafeAreaProvider>
  );
}
