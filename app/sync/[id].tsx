import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { useCarts } from '@/context/CartsContext';
import { getStoreAdapter, openNativeStoreCart } from '@/stores/registry';
import { MOBILE_BROWSER_USER_AGENT } from '@/stores/webviewConfig';
import type { CartItem } from '@/types/cart';
import type { WebViewBridgeMessage } from '@/stores/types';
import {
  createInitialSyncState,
  getSyncSummary,
  syncReducer,
  type SyncItemStatus,
} from '@/sync/syncStateMachine';
import { radius, type ThemeColors } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeContext';

const STEPS = [
  { key: 'auth', label: 'Giriş' },
  { key: 'clear', label: 'Temizle' },
  { key: 'add', label: 'Doldur' },
  { key: 'done', label: 'Aç' },
] as const;

const MAX_LOG_ENTRIES = 60;

function formatLogTime(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function getActiveStepIndex(phase: string): number {
  switch (phase) {
    case 'idle':
    case 'checking_auth':
    case 'awaiting_user_login':
      return 0;
    case 'clearing_cart':
      return 1;
    case 'adding_items':
    case 'awaiting_user_action':
      return 2;
    case 'verifying_cart':
    case 'completed':
      return 3;
    default:
      return 0;
  }
}

function getStatusIcon(
  status: SyncItemStatus,
  colors: ThemeColors
): {
  name: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
} {
  switch (status) {
    case 'added':
      return { name: 'checkmark-circle', color: colors.success };
    case 'adding':
      return { name: 'ellipse', color: colors.accent };
    case 'skipped':
      return { name: 'play-skip-forward-circle', color: colors.warning };
    case 'failed':
      return { name: 'close-circle', color: colors.danger };
    default:
      return { name: 'ellipse-outline', color: colors.textMuted };
  }
}

export default function SyncCartScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { id, itemIds } = useLocalSearchParams<{ id: string; itemIds?: string }>();
  const { carts, settings, markCartSynced, backfillItemMetadata } = useCarts();

  const cart = useMemo(() => carts.find((c) => c.id === id) ?? null, [carts, id]);
  const itemsToSync = useMemo(() => {
    if (!cart) return [];
    const rawIds = typeof itemIds === 'string' ? itemIds.trim() : '';
    if (!rawIds) return cart.items;
    const requested = new Set(
      rawIds
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
    );
    if (requested.size === 0) return cart.items;
    const filtered = cart.items.filter((item) => requested.has(item.id));
    return filtered.length > 0 ? filtered : cart.items;
  }, [cart, itemIds]);
  const [state, dispatch] = useReducer(syncReducer, undefined, createInitialSyncState);
  const [showWebView, setShowWebView] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [copiedLogs, setCopiedLogs] = useState(false);
  const [syncLogs, setSyncLogs] = useState<string[]>([]);
  const [currentUrl, setCurrentUrl] = useState('');
  const [openingApp, setOpeningApp] = useState(false);

  const appendLog = useCallback((message: string) => {
    const line = `[${formatLogTime()}] ${message}`;
    setSyncLogs((prev) => {
      const next = [...prev, line];
      return next.length > MAX_LOG_ENTRIES ? next.slice(next.length - MAX_LOG_ENTRIES) : next;
    });
  }, []);

  const webViewRef = useRef<WebView<object>>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const loadEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const currentUrlRef = useRef<string>('');
  const startedRef = useRef(false);
  const syncedMarkedRef = useRef(false);
  const lastExecutedSeqRef = useRef<number>(-1);
  const lastNavigatedSeqRef = useRef<number>(-1);
  const domFallbackSeqRef = useRef<number>(-1);
  const fastAddInFlightSeqRef = useRef<number>(-1);
  const domAddStartedSeqRef = useRef<number>(-1);
  const usedFastAddRef = useRef<boolean>(false);

  const clearLoadEndTimer = useCallback(() => {
    if (loadEndTimerRef.current) {
      clearTimeout(loadEndTimerRef.current);
      loadEndTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearLoadEndTimer();
    };
  }, [clearLoadEndTimer]);

  useEffect(() => {
    clearLoadEndTimer();
  }, [state.phase, state.actionSeq, clearLoadEndTimer]);

  const adapter = cart ? getStoreAdapter(cart.store) : null;
  const initialSource = useMemo(
    () => (adapter ? { uri: adapter.meta.cartUrl } : undefined),
    [adapter?.meta.cartUrl]
  );

  useEffect(() => {
    if (!cart || startedRef.current) return;
    startedRef.current = true;
    appendLog(`START store=${cart.store} mode=${settings.syncMode} items=${itemsToSync.length}`);
    dispatch({
      type: 'START_SYNC',
      items: itemsToSync,
      mode: settings.syncMode,
    });
  }, [cart, itemsToSync, settings.syncMode, appendLog]);

  useEffect(() => {
    if (state.actionSeq === 0 && state.phase === 'idle') return;
    appendLog(
      `PHASE=${state.phase} seq=${state.actionSeq} idx=${state.currentItemIndex}/${state.items.length}`
    );
  }, [state.phase, state.actionSeq, state.currentItemIndex, state.items.length, appendLog]);

  const navigateWebView = (url: string) => {
    webViewRef.current?.injectJavaScript(`window.location.href = ${JSON.stringify(url)}; true;`);
  };

  // Drive navigation transitions when actionSeq changes
  useEffect(() => {
    if (!adapter || state.actionSeq === 0) return;
    if (lastNavigatedSeqRef.current === state.actionSeq) return;

    if (state.phase === 'clearing_cart') {
      lastNavigatedSeqRef.current = state.actionSeq;
      if (adapter.isCartPageUrl(currentUrl)) {
        lastExecutedSeqRef.current = state.actionSeq;
        const timer = setTimeout(() => {
          webViewRef.current?.injectJavaScript(adapter.buildClearCartStepScript());
        }, 550);
        return () => clearTimeout(timer);
      }
      navigateWebView(adapter.meta.cartUrl);
    } else if (state.phase === 'adding_items') {
      const currentItem = state.items[state.currentItemIndex];
      if (!currentItem) return;
      lastNavigatedSeqRef.current = state.actionSeq;

      const canFastAdd =
        Boolean(adapter.buildFastAddToCartScript) &&
        state.currentQuantityProgress === 0 &&
        domFallbackSeqRef.current !== state.actionSeq &&
        Boolean(currentUrl) &&
        /^https?:\/\//i.test(currentUrl) &&
        !adapter.isLoginOrAuthUrl(currentUrl);

      if (canFastAdd && adapter.buildFastAddToCartScript) {
        lastExecutedSeqRef.current = state.actionSeq;
        fastAddInFlightSeqRef.current = state.actionSeq;
        usedFastAddRef.current = true;
        appendLog(`FAST_ADD item=${currentItem.productId ?? currentItem.id} qty=${currentItem.quantity}`);
        const fastScript = adapter.buildFastAddToCartScript(currentItem);
        const timer = setTimeout(() => {
          webViewRef.current?.injectJavaScript(fastScript);
        }, 50);
        return () => clearTimeout(timer);
      }

      const sameProductLoaded =
        state.currentQuantityProgress > 0 ||
        (Boolean(currentItem.productId) &&
          currentUrl.toLowerCase().includes(currentItem.productId!.toLowerCase()));

      if (sameProductLoaded) {
        lastExecutedSeqRef.current = state.actionSeq;
        domAddStartedSeqRef.current = state.actionSeq;
        const timer = setTimeout(() => {
          webViewRef.current?.injectJavaScript(adapter.buildAddToCartScript(currentItem));
        }, 650);
        return () => clearTimeout(timer);
      }
      navigateWebView(currentItem.productUrl);
    } else if (state.phase === 'awaiting_user_login') {
      lastNavigatedSeqRef.current = state.actionSeq;
      if (!adapter.isLoginOrAuthUrl(currentUrlRef.current)) {
        navigateWebView(adapter.meta.loginUrl);
      }
    } else if (state.phase === 'verifying_cart') {
      lastNavigatedSeqRef.current = state.actionSeq;
      if (adapter.isCartPageUrl(currentUrl) && !usedFastAddRef.current) {
        dispatch({ type: 'VERIFICATION_LOADED' });
      } else {
        usedFastAddRef.current = false;
        navigateWebView(adapter.meta.cartUrl);
      }
    } else if (state.phase === 'checking_auth' && state.actionSeq > 1 && currentUrl) {
      // Triggered on USER_RESUMED from login pause
      lastNavigatedSeqRef.current = state.actionSeq;
      lastExecutedSeqRef.current = state.actionSeq;
      const timer = setTimeout(() => {
        webViewRef.current?.injectJavaScript(adapter.buildCheckAuthScript());
      }, 400);
      return () => clearTimeout(timer);
    }
  }, [adapter, state.phase, state.actionSeq, state.currentItemIndex, state.currentQuantityProgress, currentUrl]);

  const handleOpenStoreApp = async () => {
    if (!cart || openingApp) return;
    setOpeningApp(true);
    try {
      const result = await openNativeStoreCart(cart.store);
      if (!result.opened) {
        Alert.alert(
          'Uygulama Açılamadı',
          `${adapter?.meta.displayName} uygulaması bu cihazda açılamadı. Yukarıdaki tarayıcıdan devam edebilirsiniz.`
        );
      }
    } finally {
      setOpeningApp(false);
    }
  };

  useEffect(() => {
    if (state.phase !== 'completed' || !cart || syncedMarkedRef.current) return;
    syncedMarkedRef.current = true;
    markCartSynced(cart.id);
    if (settings.autoOpenStoreApp) {
      const timer = setTimeout(() => {
        handleOpenStoreApp();
      }, 700);
      return () => clearTimeout(timer);
    }
  }, [state.phase, cart, markCartSynced, settings.autoOpenStoreApp]);

  const isLoadedUrlForItem = (url: string, item: CartItem): boolean => {
    if (!adapter || adapter.isCartPageUrl(url)) return false;
    if (item.productId) {
      return url.toLowerCase().includes(item.productId.toLowerCase());
    }
    return adapter.isProductPageUrl(url);
  };

  const runCurrentPhaseScript = (url: string) => {
    if (!adapter) return;
    const latest = stateRef.current;
    if (
      latest.phase === 'awaiting_user_login' ||
      latest.phase === 'awaiting_user_action' ||
      latest.phase === 'completed' ||
      latest.phase === 'error'
    ) {
      return;
    }

    if (latest.phase === 'checking_auth') {
      webViewRef.current?.injectJavaScript(adapter.buildCheckAuthScript());
      return;
    }

    if (!url || !/^https?:\/\//i.test(url)) return;

    if (adapter.isLoginOrAuthUrl(url)) {
      dispatch({
        type: 'AUTH_RESULT',
        loggedIn: false,
        message: 'Mağaza giriş ekranına yönlendirdi. Lütfen giriş yapıp "Devam Et"e basın.',
      });
    } else if (latest.phase === 'clearing_cart' && adapter.isCartPageUrl(url)) {
      webViewRef.current?.injectJavaScript(adapter.buildClearCartStepScript());
    } else if (latest.phase === 'adding_items' && !adapter.isCartPageUrl(url)) {
      const currentItem = latest.items[latest.currentItemIndex];
      if (!currentItem || !isLoadedUrlForItem(url, currentItem)) return;
      // Never inject a second DOM add_to_cart script for the same actionSeq
      if (domAddStartedSeqRef.current === latest.actionSeq) return;
      domAddStartedSeqRef.current = latest.actionSeq;
      webViewRef.current?.injectJavaScript(adapter.buildAddToCartScript(currentItem));
    } else if (latest.phase === 'verifying_cart' && adapter.isCartPageUrl(url)) {
      dispatch({ type: 'VERIFICATION_LOADED' });
    }
  };

  // Watchdog retry in case Trendyol/Hepsiburada recommendation skeletons delay onLoadEnd
  useEffect(() => {
    if (!adapter || state.actionSeq === 0) return;
    if (
      state.phase !== 'checking_auth' &&
      state.phase !== 'clearing_cart' &&
      state.phase !== 'adding_items' &&
      state.phase !== 'verifying_cart'
    ) {
      return;
    }

    const delays =
      state.phase === 'checking_auth'
        ? [1200, 3000, 6000, 10000]
        : state.phase === 'adding_items'
          ? [4500, 9000, 14000]
          : [3500, 7000, 10500, 14500];
    const timers = delays.map((ms) =>
      setTimeout(() => {
        // Don't interrupt an active fast API add unless it stalled > 4.5s
        if (
          state.phase === 'adding_items' &&
          fastAddInFlightSeqRef.current === state.actionSeq &&
          domFallbackSeqRef.current !== state.actionSeq
        ) {
          const currentItem = state.items[state.currentItemIndex];
          if (currentItem) {
            appendLog(`WATCHDOG ${ms}ms fast_add stalled -> DOM`);
            domFallbackSeqRef.current = state.actionSeq;
            fastAddInFlightSeqRef.current = -1;
            lastExecutedSeqRef.current = -1;
            navigateWebView(currentItem.productUrl);
          }
          return;
        }
        appendLog(`WATCHDOG ${ms}ms phase=${state.phase} url=${currentUrlRef.current || '-'}`);
        runCurrentPhaseScript(currentUrlRef.current);
      }, ms)
    );

    return () => {
      timers.forEach((t) => clearTimeout(t));
    };
  }, [adapter, state.phase, state.actionSeq, appendLog]);

  const handleLoadEnd = (loadedUrl: string) => {
    currentUrlRef.current = loadedUrl;
    setCurrentUrl(loadedUrl);
    appendLog(`LOAD_END ${loadedUrl}`);
    if (!adapter) return;
    const latest = stateRef.current;
    if (
      latest.phase === 'awaiting_user_login' ||
      latest.phase === 'awaiting_user_action' ||
      latest.phase === 'completed' ||
      latest.phase === 'error'
    ) {
      return;
    }

    if (lastExecutedSeqRef.current === latest.actionSeq) return;
    if (!loadedUrl || !/^https?:\/\//i.test(loadedUrl)) return;

    const scheduleRun = (delayMs: number) => {
      clearLoadEndTimer();
      const scheduledSeq = latest.actionSeq;
      loadEndTimerRef.current = setTimeout(() => {
        loadEndTimerRef.current = null;
        if (stateRef.current.actionSeq !== scheduledSeq) return;
        runCurrentPhaseScript(loadedUrl);
      }, delayMs);
    };

    if (latest.phase === 'checking_auth') {
      lastExecutedSeqRef.current = latest.actionSeq;
      scheduleRun(650);
    } else if (adapter.isLoginOrAuthUrl(loadedUrl)) {
      lastExecutedSeqRef.current = latest.actionSeq;
      runCurrentPhaseScript(loadedUrl);
    } else if (latest.phase === 'clearing_cart' && adapter.isCartPageUrl(loadedUrl)) {
      lastExecutedSeqRef.current = latest.actionSeq;
      scheduleRun(850);
    } else if (latest.phase === 'adding_items' && !adapter.isCartPageUrl(loadedUrl)) {
      const currentItem = latest.items[latest.currentItemIndex];
      if (!currentItem || !isLoadedUrlForItem(loadedUrl, currentItem)) return;
      lastExecutedSeqRef.current = latest.actionSeq;
      scheduleRun(950);
    } else if (latest.phase === 'verifying_cart' && adapter.isCartPageUrl(loadedUrl)) {
      lastExecutedSeqRef.current = latest.actionSeq;
      scheduleRun(600);
    }
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    let msg: WebViewBridgeMessage;
    try {
      msg = JSON.parse(event.nativeEvent.data) as WebViewBridgeMessage;
    } catch {
      return;
    }

    switch (msg.type) {
      case 'auth_status':
        appendLog(
          `MSG auth_status loggedIn=${msg.loggedIn} challenge=${Boolean(msg.challengeDetected)}`
        );
        dispatch({
          type: 'AUTH_RESULT',
          loggedIn: msg.loggedIn,
          challengeDetected: msg.challengeDetected,
        });
        break;
      case 'clear_cart_step':
        appendLog(
          `MSG clear_cart_step rem=${msg.remainingCount} clicked=${msg.clickedRemove} done=${msg.done}`
        );
        dispatch({
          type: 'CLEAR_STEP_RESULT',
          remainingCount: msg.remainingCount,
          clickedRemove: msg.clickedRemove,
          done: msg.done,
        });
        break;
      case 'add_to_cart_result':
        fastAddInFlightSeqRef.current = -1;
        appendLog(
          `MSG add_to_cart ok=${msg.success} allQty=${Boolean(msg.addedAllQuantity)} variant=${Boolean(msg.needsVariantSelection)} challenge=${Boolean(msg.challengeDetected)}${msg.message ? ` msg=${msg.message}` : ''}`
        );
        if (msg.success && msg.enrichedItem && cart) {
          const activeItem = stateRef.current.items[stateRef.current.currentItemIndex];
          if (activeItem && (!activeItem.imageUrl || !activeItem.priceValue)) {
            void backfillItemMetadata(cart.id, activeItem.id, msg.enrichedItem);
          }
        }
        dispatch({
          type: 'ADD_ITEM_RESULT',
          success: msg.success,
          needsVariantSelection: msg.needsVariantSelection,
          challengeDetected: msg.challengeDetected,
          addedAllQuantity: msg.addedAllQuantity,
          message: msg.message,
        });
        break;
      case 'fast_add_fallback': {
        // Ignore duplicate/stale fallback messages for an already-handled seq
        if (fastAddInFlightSeqRef.current !== state.actionSeq) break;
        fastAddInFlightSeqRef.current = -1;
        const currentItem = state.items[state.currentItemIndex];
        appendLog(`FAST_ADD_FALLBACK reason=${msg.reason ?? 'unknown'} -> DOM`);
        if (state.phase === 'adding_items' && currentItem) {
          domFallbackSeqRef.current = state.actionSeq;
          lastExecutedSeqRef.current = -1;
          navigateWebView(currentItem.productUrl);
        }
        break;
      }
      case 'error':
        appendLog(`MSG error ${msg.message}`);
        if (state.phase === 'adding_items') {
          dispatch({
            type: 'ADD_ITEM_RESULT',
            success: false,
            message: msg.message,
          });
        } else if (state.phase === 'clearing_cart') {
          const isChallengeMsg =
            /doğrulama|dogrulama|captcha|güvenlik|guvenlik|challenge|cloudflare/i.test(
              msg.message ?? ''
            );
          if (isChallengeMsg) {
            dispatch({
              type: 'AUTH_RESULT',
              loggedIn: false,
              challengeDetected: true,
              message: msg.message,
            });
          } else {
            dispatch({
              type: 'CLEAR_STEP_RESULT',
              remainingCount: 0,
              clickedRemove: false,
              done: true,
            });
          }
        } else {
          dispatch({ type: 'SYNC_ERROR', message: msg.message });
        }
        break;
    }
  };

  const handleCopyLogs = async () => {
    const header = [
      `Sepetlerim Sync Log (${Platform.OS})`,
      `Store: ${cart?.store ?? '-'} | Mode: ${settings.syncMode} | Phase: ${state.phase}`,
      `URL: ${currentUrlRef.current || '-'}`,
      `Status: ${state.statusMessage}`,
      '---',
    ].join('\n');
    const payload = `${header}\n${syncLogs.join('\n')}`;
    await Clipboard.setStringAsync(payload);
    setCopiedLogs(true);
    setTimeout(() => setCopiedLogs(false), 1800);
  };

  if (!cart || !adapter) {
    return (
      <View style={styles.missing}>
        <Text style={styles.missingTitle}>Aktarılacak sepet bulunamadı</Text>
        <Pressable style={styles.primaryBtn} onPress={() => router.back()}>
          <Text style={styles.primaryBtnText}>Geri Dön</Text>
        </Pressable>
      </View>
    );
  }

  const activeStep = getActiveStepIndex(state.phase);
  const summary = getSyncSummary(state);
  const isPaused =
    state.phase === 'awaiting_user_login' || state.phase === 'awaiting_user_action';
  const isWorking =
    state.phase === 'checking_auth' ||
    state.phase === 'clearing_cart' ||
    state.phase === 'adding_items' ||
    state.phase === 'verifying_cart';
  const webViewVisible = isPaused || showWebView;

  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{
          title: `${adapter.meta.displayName} Aktarımı`,
        }}
      />

      {/* Stepper */}
      <View style={styles.stepperCard}>
        <View style={styles.stepperRow}>
          <View style={styles.stepperTrack} pointerEvents="none">
            <View
              style={[
                styles.stepperTrackFill,
                {
                  width:
                    state.phase === 'completed'
                      ? '100%'
                      : `${(Math.min(activeStep, STEPS.length - 1) / (STEPS.length - 1)) * 100}%`,
                },
              ]}
            />
          </View>
          {STEPS.map((step, index) => {
            const done = state.phase === 'completed' || index < activeStep;
            const current = index === activeStep && state.phase !== 'completed';
            return (
              <View key={step.key} style={styles.stepItem}>
                <View
                  style={[
                    styles.stepDot,
                    done && { backgroundColor: colors.success, borderColor: colors.success },
                    current && {
                      backgroundColor: colors.primary,
                      borderColor: colors.primary,
                    },
                  ]}
                >
                  {done ? (
                    <Ionicons name="checkmark" size={12} color={colors.primaryText} />
                  ) : (
                    <Text style={[styles.stepNum, current && { color: colors.primaryText }]}>
                      {index + 1}
                    </Text>
                  )}
                </View>
                <Text
                  style={[
                    styles.stepLabel,
                    (done || current) && { color: colors.text, fontWeight: '600' },
                  ]}
                >
                  {step.label}
                </Text>
              </View>
            );
          })}
        </View>

        <View style={styles.statusRow}>
          {isWorking ? (
            <ActivityIndicator size="small" color={adapter.meta.brandColor} />
          ) : state.phase === 'completed' ? (
            <Ionicons name="checkmark-circle" size={18} color={colors.success} />
          ) : (
            <Ionicons name="alert-circle" size={18} color={colors.warning} />
          )}
          <Text style={styles.statusText} numberOfLines={2}>
            {state.statusMessage}
          </Text>
          {!isPaused ? (
            <Pressable onPress={() => setShowWebView((v) => !v)} hitSlop={8}>
              <Text style={styles.toggleText}>{showWebView ? 'Liste' : 'Sayfa'}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Pause / Action Banner */}
      {isPaused ? (
        <View style={styles.pauseBanner}>
          <Text style={styles.pauseTitle}>
            {state.phase === 'awaiting_user_login' ? 'Giriş Yapmanız Gerekiyor' : 'İşleminiz Bekleniyor'}
          </Text>
          <Text style={styles.pauseSub}>{state.statusMessage}</Text>
          <View style={styles.pauseActions}>
            {state.phase === 'awaiting_user_action' &&
            state.resumeTargetPhase === 'adding_items' ? (
              <Pressable
                style={[styles.pauseBtn, styles.pauseBtnGhost]}
                onPress={() => dispatch({ type: 'SKIP_CURRENT_ITEM' })}
              >
                <Text style={styles.pauseBtnGhostText}>Bu Ürünü Atla</Text>
              </Pressable>
            ) : null}
            <Pressable
              style={[styles.pauseBtn, { backgroundColor: adapter.meta.brandColor }]}
              onPress={() => dispatch({ type: 'USER_RESUMED' })}
            >
              <Text style={styles.pauseBtnPrimaryText}>Devam Et</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {/* Completed Summary Card */}
      {state.phase === 'completed' ? (
        <View style={styles.completedCard}>
          <View style={styles.completedHeader}>
            <Ionicons name="checkmark-circle" size={24} color={colors.success} />
            <View style={{ flex: 1 }}>
              <Text style={styles.completedTitle}>Sepet hazır</Text>
              <Text style={styles.completedSub}>
                {summary.added} eklendi
                {summary.skipped > 0 ? ` • ${summary.skipped} atlandı` : ''}
                {summary.failed > 0 ? ` • ${summary.failed} eklenemedi` : ''}
              </Text>
            </View>
          </View>
          <Pressable
            style={styles.openAppBtn}
            onPress={handleOpenStoreApp}
            disabled={openingApp}
          >
            <Text style={styles.openAppBtnText}>
              {adapter.meta.displayName} Uygulamasında Aç
            </Text>
            <Ionicons name="open-outline" size={17} color={colors.primaryText} />
          </Pressable>
        </View>
      ) : null}

      {state.phase === 'error' ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{state.errorMessage ?? 'Bir hata oluştu.'}</Text>
          <Pressable
            style={[styles.pauseBtn, styles.pauseBtnGhost]}
            onPress={() => {
              clearLoadEndTimer();
              lastExecutedSeqRef.current = -1;
              lastNavigatedSeqRef.current = -1;
              domFallbackSeqRef.current = -1;
              fastAddInFlightSeqRef.current = -1;
              domAddStartedSeqRef.current = -1;
              usedFastAddRef.current = false;
              syncedMarkedRef.current = false;
              navigateWebView(adapter.meta.cartUrl);
              dispatch({ type: 'START_SYNC', items: itemsToSync, mode: settings.syncMode });
            }}
          >
            <Text style={styles.pauseBtnGhostText}>Tekrar Dene</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Native-first live progress list (hidden when WebView needs user interaction) */}
      {!webViewVisible ? (
        <ScrollView
          style={styles.nativeList}
          contentContainerStyle={[
            styles.nativeListContent,
            { paddingBottom: Math.max(insets.bottom, 16) + 12 },
          ]}
          showsVerticalScrollIndicator={false}
        >
          {state.items.map((item) => {
            const status = state.itemStatuses[item.id] ?? 'pending';
            const itemMsg = state.itemMessages[item.id];
            const icon = getStatusIcon(status, colors);
            return (
              <View
                key={item.id}
                style={[
                  styles.itemCard,
                  status === 'adding' && { borderColor: adapter.meta.brandColor },
                  status === 'failed' && { borderColor: colors.danger + '55' },
                ]}
              >
                {item.imageUrl ? (
                  <Image
                    source={{ uri: item.imageUrl }}
                    style={styles.itemThumb}
                    cachePolicy="memory-disk"
                    contentFit="cover"
                  />
                ) : (
                  <View style={[styles.itemThumb, styles.itemThumbPlaceholder]}>
                    <Ionicons name="bag-outline" size={18} color={colors.textMuted} />
                  </View>
                )}
                <View style={styles.itemBody}>
                  <Text style={styles.itemTitle} numberOfLines={2}>
                    {item.title}
                  </Text>
                  <Text style={styles.itemMeta}>
                    {item.quantity > 1 ? `${item.quantity} adet` : '1 adet'}
                    {item.variantLabel ? ` • ${item.variantLabel}` : ''}
                    {item.priceText ? ` • ${item.priceText}` : ''}
                  </Text>
                  {itemMsg && (status === 'failed' || status === 'skipped') ? (
                    <Text style={styles.detailSubError} numberOfLines={2}>
                      {itemMsg}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.itemStatusIcon}>
                  {status === 'adding' ? (
                    <ActivityIndicator size="small" color={adapter.meta.brandColor} />
                  ) : (
                    <Ionicons name={icon.name} size={22} color={icon.color} />
                  )}
                </View>
              </View>
            );
          })}

          <View style={styles.logBar}>
            <Pressable style={styles.logChip} onPress={() => setShowLogs((v) => !v)}>
              <Ionicons name="terminal-outline" size={13} color={colors.textSecondary} />
              <Text style={styles.logChipText}>
                {showLogs ? 'Logu Gizle' : `Log (${syncLogs.length})`}
              </Text>
            </Pressable>
            <Pressable style={styles.logChipPrimary} onPress={handleCopyLogs}>
              <Ionicons
                name={copiedLogs ? 'checkmark' : 'copy-outline'}
                size={13}
                color={copiedLogs ? colors.success : colors.primary}
              />
              <Text
                style={[
                  styles.logChipPrimaryText,
                  copiedLogs && { color: colors.success },
                ]}
              >
                {copiedLogs ? 'Kopyalandı' : 'Logu Kopyala'}
              </Text>
            </Pressable>
          </View>

          {showLogs ? (
            <ScrollView style={styles.logBox} nestedScrollEnabled>
              <Text style={styles.logText} selectable>
                {syncLogs.length > 0 ? syncLogs.join('\n') : 'Henüz log kaydı yok.'}
              </Text>
            </ScrollView>
          ) : null}
        </ScrollView>
      ) : null}

      {/* Embedded Store WebView: hidden 1x1 during fast API sync, automatically visible for login/CAPTCHA/variant */}
      <View
        pointerEvents={webViewVisible ? 'auto' : 'none'}
        style={webViewVisible ? styles.webviewVisible : styles.webviewHidden}
      >
        <WebView<object>
          ref={webViewRef}
          source={initialSource}
          style={styles.webview}
          userAgent={MOBILE_BROWSER_USER_AGENT}
          injectedJavaScript={adapter.buildCleanUiScript()}
          javaScriptEnabled
          domStorageEnabled
          cacheEnabled
          cacheMode="LOAD_DEFAULT"
          mixedContentMode="compatibility"
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          onMessage={handleMessage}
          onNavigationStateChange={(nav) => {
            if (nav.url) currentUrlRef.current = nav.url;
          }}
          onLoadEnd={(e) => {
            webViewRef.current?.injectJavaScript(adapter.buildCleanUiScript());
            handleLoadEnd(e.nativeEvent.url);
          }}
        />
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  stepperCard: {
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    gap: 10,
  },
  stepperRow: {
    position: 'relative',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  stepperTrack: {
    position: 'absolute',
    top: 11,
    left: '12.5%',
    right: '12.5%',
    height: 1.5,
    backgroundColor: colors.border,
  },
  stepperTrackFill: {
    height: 1.5,
    backgroundColor: colors.success,
  },
  stepItem: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
    zIndex: 1,
  },
  stepDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNum: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textMuted,
    fontVariant: ['tabular-nums'],
  },
  stepLabel: {
    fontSize: 11,
    color: colors.textMuted,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.background,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: radius.sm,
  },
  statusText: {
    flex: 1,
    fontSize: 12,
    color: colors.text,
    fontWeight: '600',
  },
  toggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  logBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  logChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  logChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  logChipPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
  },
  logChipPrimaryText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.primary,
  },
  logBox: {
    maxHeight: 110,
    backgroundColor: '#0F172A',
    borderRadius: radius.sm,
    padding: 8,
  },
  logText: {
    fontSize: 10,
    lineHeight: 14,
    color: '#E2E8F0',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  detailSubError: {
    fontSize: 10,
    color: colors.danger,
    fontWeight: '600',
  },
  pauseBanner: {
    backgroundColor: colors.warningSoft,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.warning + '44',
    gap: 6,
  },
  pauseTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.warning,
  },
  pauseSub: {
    fontSize: 12,
    color: colors.text,
    lineHeight: 17,
  },
  pauseActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  pauseBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  pauseBtnPrimaryText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  pauseBtnGhost: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pauseBtnGhostText: {
    color: colors.primary,
    fontWeight: '700',
    fontSize: 13,
  },
  completedCard: {
    backgroundColor: colors.successSoft,
    padding: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    gap: 10,
  },
  completedHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  completedTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.success,
  },
  completedSub: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  openAppBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  openAppBtnText: {
    color: colors.primaryText,
    fontSize: 14,
    fontWeight: '600',
  },
  errorBanner: {
    backgroundColor: colors.dangerSoft,
    padding: 12,
    gap: 8,
  },
  errorText: {
    fontSize: 12,
    color: colors.danger,
    fontWeight: '600',
  },
  nativeList: {
    flex: 1,
  },
  nativeListContent: {
    padding: 14,
    gap: 10,
  },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
  },
  itemThumb: {
    width: 46,
    height: 46,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceMuted,
  },
  itemThumbPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemBody: {
    flex: 1,
    gap: 2,
  },
  itemTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  itemMeta: {
    fontSize: 11,
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  itemStatusIcon: {
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  webviewVisible: {
    flex: 1,
  },
  webviewHidden: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
    bottom: 0,
    right: 0,
    overflow: 'hidden',
  },
  webview: {
    flex: 1,
  },
  missing: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
  },
  missingTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  primaryBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  primaryBtnText: {
    color: colors.primaryText,
    fontWeight: '700',
  },
});
