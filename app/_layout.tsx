import React, { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { Stack, router } from 'expo-router';
import * as Linking from 'expo-linking';
import { NavigationBar } from 'expo-navigation-bar';
import * as Notifications from 'expo-notifications';
import { ShareIntentModule, useShareIntent } from 'expo-share-intent';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { CartsProvider, useCarts } from '@/context/CartsContext';
import { syncPriceDropTaskRegistration } from '@/notifications/backgroundPriceMonitor';
import { refreshRemoteAdapterConfig } from '@/stores/remoteConfig';
import { decodeSharedCartInput } from '@/utils/cartShareCodec';
import { extractSharedProductInput } from '@/utils/shareIntent';
import { ThemeProvider, useTheme } from '@/theme/ThemeContext';
import { ErrorBoundary } from '@/components/ErrorBoundary';

function ShareAndDeepLinkBridge() {
  const { setPendingSharedUrl, setPendingSharedCart, settings, loading } = useCarts();
  const incomingUrl = Linking.useLinkingURL();
  const lastHandledNotificationIdRef = useRef<string | null>(null);
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent({
    disabled: !ShareIntentModule,
    resetOnBackground: true,
  });

  // Non-blocking background refresh of remote store selector rules (cached 6h)
  useEffect(() => {
    void refreshRemoteAdapterConfig();
  }, []);

  // Sync background price-drop monitor registration whenever persisted settings load or change
  useEffect(() => {
    if (loading) return;
    void syncPriceDropTaskRegistration(settings);
  }, [loading, settings]);

  // Navigate to target cart when user taps a local price/stock notification
  useEffect(() => {
    if (Platform.OS === 'web') return;

    const handleNotificationResponse = (
      response: Notifications.NotificationResponse | null | undefined
    ) => {
      if (!response) return;
      const notificationId = response.notification?.request?.identifier ?? null;
      if (notificationId && lastHandledNotificationIdRef.current === notificationId) {
        return;
      }
      const data = response.notification?.request?.content?.data as
        | { cartId?: unknown }
        | undefined;
      if (typeof data?.cartId === 'string' && data.cartId.trim().length > 0) {
        if (notificationId) {
          lastHandledNotificationIdRef.current = notificationId;
        }
        router.push(`/cart/${data.cartId}`);
      }
    };

    let subscription: { remove: () => void } | null = null;
    try {
      subscription = Notifications.addNotificationResponseReceivedListener(
        handleNotificationResponse
      );
      void Notifications.getLastNotificationResponseAsync()
        .then(handleNotificationResponse)
        .catch(() => undefined);
    } catch {
      // Ignore if native notifications module is unavailable
    }

    return () => {
      try {
        subscription?.remove();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  // Handle OS Share Sheet (Paylaş -> Sepetlerim) without touching any WebView
  useEffect(() => {
    if (!hasShareIntent) return;

    const decodedCart =
      decodeSharedCartInput(shareIntent.text ?? '') ??
      decodeSharedCartInput(shareIntent.webUrl ?? '');
    if (decodedCart) {
      setPendingSharedCart(decodedCart);
      router.navigate('/(tabs)');
      resetShareIntent();
      return;
    }

    const sharedInput = extractSharedProductInput({
      text: shareIntent.text,
      webUrl: shareIntent.webUrl,
    });
    if (sharedInput) {
      setPendingSharedUrl(sharedInput);
      router.navigate('/(tabs)');
    }
    resetShareIntent();
  }, [
    hasShareIntent,
    shareIntent.text,
    shareIntent.webUrl,
    resetShareIntent,
    setPendingSharedCart,
    setPendingSharedUrl,
  ]);

  // Handle multipleshopping://import?c=... and multipleshopping://add?url=... deep links
  useEffect(() => {
    if (!incomingUrl) return;
    try {
      const parsed = Linking.parse(incomingUrl);
      if (parsed.path === 'import' || parsed.hostname === 'import') {
        const rawCode = Array.isArray(parsed.queryParams?.c)
          ? parsed.queryParams?.c[0]
          : typeof parsed.queryParams?.c === 'string'
            ? parsed.queryParams.c
            : null;
        const decodedCart = decodeSharedCartInput(rawCode ?? incomingUrl);
        if (decodedCart) {
          setPendingSharedCart(decodedCart);
          router.navigate('/(tabs)');
          return;
        }
      }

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
  }, [incomingUrl, setPendingSharedCart, setPendingSharedUrl]);

  return null;
}

function ThemedRootNavigator() {
  const { colors, isDark } = useTheme();

  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {Platform.OS === 'android' ? <NavigationBar style={isDark ? 'light' : 'dark'} /> : null}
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
    </>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <CartsProvider>
        <ThemeProvider>
          <ErrorBoundary>
            <ThemedRootNavigator />
          </ErrorBoundary>
        </ThemeProvider>
      </CartsProvider>
    </SafeAreaProvider>
  );
}
