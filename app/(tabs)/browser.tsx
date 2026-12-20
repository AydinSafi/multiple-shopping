import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { CartSwitcherModal } from '@/components/CartSwitcherModal';
import { ImportCartModal } from '@/components/ImportCartModal';
import { PickCartModal } from '@/components/PickCartModal';
import { StoreIcon } from '@/components/StoreIcon';
import { useCarts } from '@/context/CartsContext';
import { getStoreAdapter, openNativeStoreCart, STORE_LIST } from '@/stores/registry';
import { MOBILE_BROWSER_USER_AGENT } from '@/stores/webviewConfig';
import type { ExtractedCartItem, WebViewBridgeMessage } from '@/stores/types';
import type { StoreId } from '@/types/cart';
import { colors, radius } from '@/theme/colors';

function isStoreHomeUrl(store: StoreId, rawUrl: string): boolean {
  if (!rawUrl) return true;
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    const path = parsed.pathname.replace(/\/+$/, '') || '/';
    if (store === 'trendyol') {
      return host.includes('trendyol.com') && (path === '/' || path === '/anasayfa');
    }
    return host.includes('hepsiburada.com') && (path === '/' || path === '/anasayfa');
  } catch {
    return false;
  }
}

interface TabNavState {
  url: string;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
  progress: number;
}

const STORE_SOURCES: Record<StoreId, { uri: string }> = {
  trendyol: { uri: getStoreAdapter('trendyol').meta.homeUrl },
  hepsiburada: { uri: getStoreAdapter('hepsiburada').meta.homeUrl },
};

function createInitialTabStates(): Record<StoreId, TabNavState> {
  return {
    trendyol: {
      url: getStoreAdapter('trendyol').meta.homeUrl,
      canGoBack: false,
      canGoForward: false,
      loading: false,
      progress: 0,
    },
    hepsiburada: {
      url: getStoreAdapter('hepsiburada').meta.homeUrl,
      canGoBack: false,
      canGoForward: false,
      loading: false,
      progress: 0,
    },
  };
}

export default function BrowserScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ store?: string }>();
  const initialStore: StoreId = params.store === 'hepsiburada' ? 'hepsiburada' : 'trendyol';

  const { carts } = useCarts();
  const webViewRefs = useRef<Record<StoreId, WebView<object> | null>>({
    trendyol: null,
    hepsiburada: null,
  });

  const [activeStore, setActiveStore] = useState<StoreId>(initialStore);
  const [mountedStores, setMountedStores] = useState<Record<StoreId, boolean>>({
    trendyol: initialStore === 'trendyol',
    hepsiburada: initialStore === 'hepsiburada',
  });
  const [tabStates, setTabStates] = useState<Record<StoreId, TabNavState>>(createInitialTabStates);
  const [extractingStore, setExtractingStore] = useState<StoreId | null>(null);
  const [pendingExtractCartStore, setPendingExtractCartStore] = useState<StoreId | null>(null);

  const [importedStore, setImportedStore] = useState<StoreId>('trendyol');
  const [importedItems, setImportedItems] = useState<ExtractedCartItem[]>([]);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showCartSwitcher, setShowCartSwitcher] = useState(false);
  const [pendingProduct, setPendingProduct] = useState<{
    store: StoreId;
    item: ExtractedCartItem;
  } | null>(null);

  const selectStore = (storeId: StoreId) => {
    setActiveStore(storeId);
    setMountedStores((prev) => (prev[storeId] ? prev : { ...prev, [storeId]: true }));
  };

  // Switch active tab smoothly when navigated with ?store=hepsiburada|trendyol
  useEffect(() => {
    if (params.store === 'trendyol' || params.store === 'hepsiburada') {
      selectStore(params.store);
    }
  }, [params.store]);

  const cartCounts = useMemo(() => {
    let trendyol = 0;
    let hepsiburada = 0;
    for (const c of carts) {
      if (c.store === 'trendyol') trendyol += 1;
      else if (c.store === 'hepsiburada') hepsiburada += 1;
    }
    return { trendyol, hepsiburada };
  }, [carts]);

  const adapter = getStoreAdapter(activeStore);
  const activeTab = tabStates[activeStore];
  const isProductPage = adapter.isProductPageUrl(activeTab.url);
  const isCartPage = adapter.isCartPageUrl(activeTab.url);
  const isExtracting = extractingStore === activeStore;

  const updateTabState = (storeId: StoreId, patch: Partial<TabNavState>) => {
    setTabStates((prev) => {
      const current = prev[storeId];
      let changed = false;
      for (const key of Object.keys(patch) as (keyof TabNavState)[]) {
        if (current[key] !== patch[key]) {
          changed = true;
          break;
        }
      }
      if (!changed) return prev;
      return {
        ...prev,
        [storeId]: {
          ...current,
          ...patch,
        },
      };
    });
  };

  const navigateTo = (storeId: StoreId, url: string) => {
    webViewRefs.current[storeId]?.injectJavaScript(
      `window.location.href = ${JSON.stringify(url)}; true;`
    );
  };

  const handleCaptureCart = () => {
    const storeId = activeStore;
    const storeAdapter = getStoreAdapter(storeId);
    if (!storeAdapter.isCartPageUrl(tabStates[storeId].url)) {
      setPendingExtractCartStore(storeId);
      setExtractingStore(storeId);
      navigateTo(storeId, storeAdapter.meta.cartUrl);
      return;
    }
    setExtractingStore(storeId);
    webViewRefs.current[storeId]?.injectJavaScript(storeAdapter.buildReadCartScript());
  };

  const handleCaptureProduct = () => {
    const storeId = activeStore;
    const storeAdapter = getStoreAdapter(storeId);
    setExtractingStore(storeId);
    webViewRefs.current[storeId]?.injectJavaScript(storeAdapter.buildReadProductScript());
  };

  const handleMessage = (storeId: StoreId, event: WebViewMessageEvent) => {
    let msg: WebViewBridgeMessage;
    try {
      msg = JSON.parse(event.nativeEvent.data) as WebViewBridgeMessage;
    } catch {
      return;
    }

    if (msg.type === 'cart_items') {
      setExtractingStore((prev) => (prev === storeId ? null : prev));
      setPendingExtractCartStore((prev) => (prev === storeId ? null : prev));
      if (msg.items.length === 0) {
        Alert.alert(
          'Ürün Bulunamadı',
          'Sepet sayfasında ürün algılanamadı. Giriş yaptığınızdan ve sepetin tamamen yüklendiğinden emin olup tekrar deneyin.'
        );
        return;
      }
      setImportedStore(storeId);
      setImportedItems(
        msg.items.map((it) => ({
          ...it,
          imageUrl: typeof it.imageUrl === 'string' ? it.imageUrl : null,
        }))
      );
      setShowImportModal(true);
    } else if (msg.type === 'product_info') {
      setExtractingStore((prev) => (prev === storeId ? null : prev));
      if (!msg.item) {
        Alert.alert('Okunamadı', 'Ürün bilgisi sayfadan okunamadı.');
        return;
      }
      setPendingProduct({
        store: storeId,
        item: {
          ...msg.item,
          imageUrl: typeof msg.item.imageUrl === 'string' ? msg.item.imageUrl : null,
        },
      });
    } else if (msg.type === 'error') {
      setExtractingStore((prev) => (prev === storeId ? null : prev));
      setPendingExtractCartStore((prev) => (prev === storeId ? null : prev));
      Alert.alert('Bilgi', msg.message);
    }
  };

  const handleOpenNativeApp = async () => {
    setShowCartSwitcher(false);
    const result = await openNativeStoreCart(activeStore);
    if (!result.opened) {
      Alert.alert(
        'Uygulama Açılamadı',
        `${adapter.meta.displayName} uygulaması bu cihazda açılamadı.`
      );
    }
  };

  const activeNavRef = useRef({ activeStore, canGoBack: activeTab.canGoBack, url: activeTab.url });
  activeNavRef.current = { activeStore, canGoBack: activeTab.canGoBack, url: activeTab.url };

  // Android Back button: navigate back inside WebView unless we're on the store's home page
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        const { activeStore: currentStore, canGoBack, url } = activeNavRef.current;
        if (canGoBack && !isStoreHomeUrl(currentStore, url)) {
          webViewRefs.current[currentStore]?.goBack();
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [])
  );

  return (
    <View style={styles.container}>
      {/* Single ultra-slim top bar: store icons on left, 3 minimal nav icons on right */}
      <View style={[styles.topBar, { paddingTop: Math.max(insets.top, 8) + 4 }]}>
        <View style={styles.storeSwitcher}>
          {STORE_LIST.map((item) => {
            const active = activeStore === item.id;
            const count = cartCounts[item.id];
            return (
              <Pressable
                key={item.id}
                style={[
                  styles.storeIconBtn,
                  active
                    ? { borderColor: item.brandColor, backgroundColor: item.brandBg }
                    : styles.storeIconBtnInactive,
                ]}
                onPress={() => selectStore(item.id)}
                accessibilityLabel={item.displayName}
              >
                <StoreIcon store={item.id} size={26} />
                {count > 0 ? (
                  <View style={styles.countBadge}>
                    <Text style={styles.countBadgeText}>{count}</Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>

        <View style={styles.navControls}>
          <Pressable
            style={[styles.iconBtn, !activeTab.canGoBack && styles.iconDisabled]}
            disabled={!activeTab.canGoBack}
            onPress={() => webViewRefs.current[activeStore]?.goBack()}
            accessibilityLabel="Geri"
          >
            <Ionicons name="chevron-back" size={20} color={colors.text} />
          </Pressable>
          <Pressable
            style={styles.iconBtn}
            onPress={() => webViewRefs.current[activeStore]?.reload()}
            accessibilityLabel="Yenile"
          >
            <Ionicons name="refresh" size={18} color={colors.text} />
          </Pressable>
          <Pressable
            style={[styles.cartIconBtn, { backgroundColor: adapter.meta.brandBg }]}
            onPress={() => navigateTo(activeStore, adapter.meta.cartUrl)}
            accessibilityLabel="Sepetim"
          >
            <Ionicons name="cart-outline" size={19} color={adapter.meta.brandColor} />
          </Pressable>
        </View>
      </View>

      <View style={styles.progressTrack}>
        {activeTab.loading && activeTab.progress < 1 ? (
          <View
            style={[
              styles.progressFill,
              {
                backgroundColor: adapter.meta.brandColor,
                width: `${Math.max(8, Math.round(activeTab.progress * 100))}%`,
              },
            ]}
          />
        ) : null}
      </View>

      {/* Lazy-mounted persistent WebViews: each store loads on first visit and stays alive */}
      <View style={styles.webViewStack}>
        {STORE_LIST.map((storeMeta) => {
          const storeId = storeMeta.id;
          if (!mountedStores[storeId]) return null;
          const storeAdapter = getStoreAdapter(storeId);
          const isActive = activeStore === storeId;

          return (
            <View
              key={storeId}
              pointerEvents={isActive ? 'auto' : 'none'}
              style={[
                styles.webViewLayer,
                isActive ? styles.webViewLayerActive : styles.webViewLayerHidden,
              ]}
            >
              <WebView<object>
                ref={(ref) => {
                  webViewRefs.current[storeId] = ref;
                }}
                source={STORE_SOURCES[storeId]}
                style={styles.webview}
                userAgent={MOBILE_BROWSER_USER_AGENT}
                injectedJavaScript={storeAdapter.buildCleanUiScript()}
                javaScriptEnabled
                domStorageEnabled
                cacheEnabled
                cacheMode="LOAD_DEFAULT"
                mixedContentMode="compatibility"
                sharedCookiesEnabled
                thirdPartyCookiesEnabled
                setSupportMultipleWindows={false}
                allowsInlineMediaPlayback
                overScrollMode="never"
                allowsBackForwardNavigationGestures
                onMessage={(event) => handleMessage(storeId, event)}
                onNavigationStateChange={(nav) => {
                  updateTabState(storeId, {
                    url: nav.url,
                    canGoBack: nav.canGoBack,
                    canGoForward: nav.canGoForward,
                  });
                }}
                onLoadProgress={({ nativeEvent }) => {
                  updateTabState(storeId, {
                    progress: nativeEvent.progress,
                    loading: nativeEvent.progress < 1,
                  });
                }}
                onLoadStart={() => updateTabState(storeId, { loading: true, progress: 0.08 })}
                onLoadEnd={(e) => {
                  const loadedUrl = e.nativeEvent.url;
                  updateTabState(storeId, { loading: false, progress: 1, url: loadedUrl });
                  webViewRefs.current[storeId]?.injectJavaScript(storeAdapter.buildCleanUiScript());
                  if (pendingExtractCartStore === storeId && storeAdapter.isCartPageUrl(loadedUrl)) {
                    setTimeout(() => {
                      webViewRefs.current[storeId]?.injectJavaScript(
                        storeAdapter.buildReadCartScript()
                      );
                    }, 900);
                  }
                }}
              />
            </View>
          );
        })}
      </View>

      <View style={styles.bottomBar}>
        <Pressable
          style={[styles.bottomBtn, styles.bottomBtnOutline]}
          onPress={() => setShowCartSwitcher(true)}
        >
          <Ionicons name="albums-outline" size={17} color={colors.primary} />
          <Text style={[styles.bottomBtnText, { color: colors.primary }]} numberOfLines={1}>
            Sepetler ({cartCounts[activeStore]})
          </Text>
        </Pressable>

        {isProductPage ? (
          <Pressable
            style={[styles.bottomBtn, { backgroundColor: adapter.meta.brandColor }]}
            onPress={handleCaptureProduct}
            disabled={isExtracting}
          >
            {isExtracting ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Ionicons name="bookmark-outline" size={17} color="#FFFFFF" />
            )}
            <Text style={styles.bottomBtnText} numberOfLines={1}>
              Ürünü Kaydet
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          style={[
            styles.bottomBtn,
            isProductPage ? styles.bottomBtnOutline : styles.bottomBtnPrimary,
          ]}
          onPress={handleCaptureCart}
          disabled={isExtracting}
        >
          {isExtracting && !isProductPage ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Ionicons
              name="download-outline"
              size={17}
              color={isProductPage ? colors.primary : '#FFFFFF'}
            />
          )}
          <Text
            style={[
              styles.bottomBtnText,
              isProductPage && { color: colors.primary },
            ]}
            numberOfLines={1}
          >
            {isCartPage ? 'Sepeti Kaydet' : 'Sepeti Çek'}
          </Text>
        </Pressable>
      </View>

      <CartSwitcherModal
        visible={showCartSwitcher}
        store={activeStore}
        onClose={() => setShowCartSwitcher(false)}
        onSelectCartToSync={(cartId) => {
          setShowCartSwitcher(false);
          router.push(`/sync/${cartId}`);
        }}
        onOpenCartDetail={(cartId) => {
          setShowCartSwitcher(false);
          router.push(`/cart/${cartId}`);
        }}
        onOpenNativeApp={handleOpenNativeApp}
      />

      <PickCartModal
        visible={pendingProduct !== null}
        store={pendingProduct?.store ?? activeStore}
        item={pendingProduct?.item ?? null}
        onClose={() => setPendingProduct(null)}
        onSaved={(cartId, cartName) => {
          Alert.alert('Kaydedildi', `Ürün "${cartName}" sepetine eklendi.`, [
            { text: 'Alışverişe Devam Et', style: 'cancel' },
            { text: 'Sepete Bak', onPress: () => router.push(`/cart/${cartId}`) },
          ]);
        }}
      />

      <ImportCartModal
        visible={showImportModal}
        store={importedStore}
        items={importedItems}
        onClose={() => setShowImportModal(false)}
        onSaved={(cartId, count) => {
          Alert.alert(
            'Sepet Kaydedildi',
            `${count} ürün kaydedildi. Sepeti şimdi görüntülemek ister misiniz?`,
            [
              { text: 'Burada Kal', style: 'cancel' },
              { text: 'Sepete Bak', onPress: () => router.push(`/cart/${cartId}`) },
            ]
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  storeSwitcher: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  storeIconBtn: {
    position: 'relative',
    padding: 4,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  storeIconBtnInactive: {
    opacity: 0.55,
  },
  countBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 16,
    height: 16,
    paddingHorizontal: 3,
    borderRadius: 8,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  navControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconDisabled: {
    opacity: 0.35,
  },
  cartIconBtn: {
    width: 36,
    height: 34,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    height: 2,
    backgroundColor: colors.surfaceMuted,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
  },
  webViewStack: {
    flex: 1,
    position: 'relative',
  },
  webViewLayer: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  webViewLayerActive: {
    zIndex: 2,
    opacity: 1,
  },
  webViewLayerHidden: {
    zIndex: 0,
    opacity: 0,
  },
  webview: {
    flex: 1,
  },
  bottomBar: {
    flexDirection: 'row',
    gap: 8,
    padding: 10,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  bottomBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 11,
    paddingHorizontal: 8,
    borderRadius: radius.md,
  },
  bottomBtnPrimary: {
    backgroundColor: colors.primary,
  },
  bottomBtnOutline: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  bottomBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
