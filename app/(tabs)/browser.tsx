import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { ImportCartModal } from '@/components/ImportCartModal';
import { StoreIcon } from '@/components/StoreIcon';
import { useCarts } from '@/context/CartsContext';
import { asyncStorageDriver } from '@/storage/storageDriver';
import { getStoreAdapter, openNativeStoreCart, useStoreList } from '@/stores/registry';
import { MOBILE_BROWSER_USER_AGENT } from '@/stores/webviewConfig';
import type { ExtractedCartItem, WebViewBridgeMessage } from '@/stores/types';
import type { StoreId } from '@/types/cart';
import { radius, type ThemeColors } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeContext';

type ConnectionStatus = 'unknown' | 'connected' | 'disconnected';

const AUTH_STATUS_KEY = '@multipleshopping/store_connection_status_v1';

interface LoginModalState {
  store: StoreId;
  mode: 'login' | 'switch' | 'verify';
  initialUrl: string;
}

export default function StoresScreen() {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const storeList = useStoreList();
  const { carts, settings, toggleFavoriteStore } = useCarts();

  const [statuses, setStatuses] = useState<Record<string, ConnectionStatus>>(() =>
    Object.fromEntries(storeList.map((s) => [s.id, 'unknown']))
  );
  const [showOtherStores, setShowOtherStores] = useState(false);
  const [fetchingStore, setFetchingStore] = useState<StoreId | null>(null);
  const [loginModal, setLoginModal] = useState<LoginModalState | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  const [importedStore, setImportedStore] = useState<StoreId>('trendyol');
  const [importedItems, setImportedItems] = useState<ExtractedCartItem[]>([]);
  const [showImportModal, setShowImportModal] = useState(false);
  const [toast, setToast] = useState<{ message: string; cartId?: string } | null>(null);

  const bgWebViewRef = useRef<WebView<object>>(null);
  const loginWebViewRef = useRef<WebView<object>>(null);
  const bgRequestedRef = useRef<boolean>(false);
  const bgTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = (message: string, cartId?: string) => {
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToast({ message, cartId });
    toastTimeoutRef.current = setTimeout(() => setToast(null), 4000);
  };

  // Hydrate persisted connection hints without mounting any WebView
  useEffect(() => {
    asyncStorageDriver
      .getItem(AUTH_STATUS_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw) as Partial<Record<string, ConnectionStatus>>;
        setStatuses((prev) => {
          const next = { ...prev };
          for (const [id, status] of Object.entries(parsed)) {
            if (status === 'connected' || status === 'disconnected' || status === 'unknown') {
              next[id] = status;
            }
          }
          return next;
        });
      })
      .catch(() => {});
  }, []);

  const persistStatus = (store: StoreId, status: ConnectionStatus) => {
    setStatuses((prev) => {
      const next = { ...prev, [store]: status };
      void asyncStorageDriver.setItem(AUTH_STATUS_KEY, JSON.stringify(next));
      return next;
    });
  };

  const cartCounts = useMemo<Record<string, number>>(() => {
    const counts: Record<string, number> = Object.fromEntries(storeList.map((s) => [s.id, 0]));
    for (const c of carts) {
      counts[c.store] = (counts[c.store] ?? 0) + 1;
    }
    return counts;
  }, [carts, storeList]);

  const favoriteSet = useMemo(() => new Set(settings.favoriteStores), [settings.favoriteStores]);

  const { activeStores, otherStores } = useMemo(() => {
    const originalOrder = new Map<string, number>(storeList.map((s, idx) => [s.id, idx]));
    const active: typeof storeList = [];
    const other: typeof storeList = [];

    for (const storeMeta of storeList) {
      const id = storeMeta.id;
      const isFavorite = favoriteSet.has(id);
      const isConnected = statuses[id] === 'connected';
      const savedCount = cartCounts[id] ?? 0;

      if (isFavorite || isConnected || savedCount > 0) {
        active.push(storeMeta);
      } else {
        other.push(storeMeta);
      }
    }

    active.sort((a, b) => {
      const favDiff = (favoriteSet.has(b.id) ? 1 : 0) - (favoriteSet.has(a.id) ? 1 : 0);
      if (favDiff !== 0) return favDiff;
      const connDiff =
        (statuses[b.id] === 'connected' ? 1 : 0) - (statuses[a.id] === 'connected' ? 1 : 0);
      if (connDiff !== 0) return connDiff;
      const countDiff = (cartCounts[b.id] ?? 0) - (cartCounts[a.id] ?? 0);
      if (countDiff !== 0) return countDiff;
      return (originalOrder.get(a.id) ?? 0) - (originalOrder.get(b.id) ?? 0);
    });

    return { activeStores: active, otherStores: other };
  }, [storeList, favoriteSet, statuses, cartCounts]);

  const stopBgFetch = () => {
    if (bgTimeoutRef.current) {
      clearTimeout(bgTimeoutRef.current);
      bgTimeoutRef.current = null;
    }
    bgRequestedRef.current = false;
    setFetchingStore(null);
  };

  useEffect(() => {
    return () => {
      if (bgTimeoutRef.current) clearTimeout(bgTimeoutRef.current);
      if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    };
  }, []);

  const openLoginForStore = (store: StoreId, mode: 'login' | 'switch' | 'verify') => {
    const adapter = getStoreAdapter(store);
    const initialUrl =
      mode === 'verify'
        ? adapter.meta.cartUrl
        : mode === 'switch'
          ? adapter.meta.homeUrl
          : adapter.meta.loginUrl;
    setLoginLoading(true);
    setLoginModal({ store, mode, initialUrl });
  };

  const startSilentCartImport = (store: StoreId) => {
    if (fetchingStore) return;
    bgRequestedRef.current = false;
    setFetchingStore(store);

    // Safety timeout so a stalled network never leaves a spinner hanging
    bgTimeoutRef.current = setTimeout(() => {
      stopBgFetch();
      Alert.alert(
        'Sepet Alınamadı',
        `${getStoreAdapter(store).meta.displayName} sepetine şu an ulaşılamadı. Oturumunuz düşmüş olabilir, giriş ekranını açmak ister misiniz?`,
        [
          { text: 'Vazgeç', style: 'cancel' },
          { text: 'Giriş Yap', onPress: () => openLoginForStore(store, 'login') },
        ]
      );
    }, 12000);
  };

  const handleOpenNativeApp = async (store: StoreId) => {
    const result = await openNativeStoreCart(store);
    if (!result.opened) {
      Alert.alert(
        'Uygulama Açılamadı',
        `${getStoreAdapter(store).meta.displayName} uygulaması bu cihazda açılamadı.`
      );
    }
  };

  const handleBgMessage = (store: StoreId, event: WebViewMessageEvent) => {
    let msg: WebViewBridgeMessage;
    try {
      msg = JSON.parse(event.nativeEvent.data) as WebViewBridgeMessage;
    } catch {
      return;
    }

    if (msg.type === 'cart_items') {
      stopBgFetch();
      if (msg.items.length === 0) {
        if (statuses[store] !== 'connected') {
          Alert.alert(
            'Sepet Boş veya Oturum Kapalı',
            `${getStoreAdapter(store).meta.displayName} sepetinde ürün görünmüyor. Hesabınıza giriş yapmadıysanız şimdi giriş yapabilirsiniz.`,
            [
              { text: 'Kapat', style: 'cancel' },
              { text: 'Giriş Yap', onPress: () => openLoginForStore(store, 'login') },
            ]
          );
        } else {
          Alert.alert(
            'Sepet Boş',
            `${getStoreAdapter(store).meta.displayName} hesabınızdaki aktif sepette şu an ürün görünmüyor.`
          );
        }
        return;
      }
      persistStatus(store, 'connected');
      setImportedStore(store);
      setImportedItems(
        msg.items.map((item) => ({
          ...item,
          imageUrl: typeof item.imageUrl === 'string' ? item.imageUrl : null,
        }))
      );
      setShowImportModal(true);
    } else if (msg.type === 'error') {
      stopBgFetch();
      Alert.alert('Doğrulama Gerekli', msg.message, [
        { text: 'Kapat', style: 'cancel' },
        { text: 'Doğrulamayı Aç', onPress: () => openLoginForStore(store, 'verify') },
      ]);
    }
  };

  const handleLoginModalMessage = (store: StoreId, event: WebViewMessageEvent) => {
    let msg: WebViewBridgeMessage;
    try {
      msg = JSON.parse(event.nativeEvent.data) as WebViewBridgeMessage;
    } catch {
      return;
    }

    if (msg.type === 'auth_status' && msg.loggedIn) {
      persistStatus(store, 'connected');
      setLoginModal(null);
      showToast(`${getStoreAdapter(store).meta.displayName} hesabı bağlandı`);
    }
  };

  const bgSource = useMemo(
    () => (fetchingStore ? { uri: getStoreAdapter(fetchingStore).meta.cartUrl } : undefined),
    [fetchingStore]
  );

  const loginModalSource = useMemo(
    () => (loginModal ? { uri: loginModal.initialUrl } : undefined),
    [loginModal?.store, loginModal?.initialUrl]
  );

  const renderStoreCard = (storeMeta: (typeof storeList)[number]) => {
    const storeId = storeMeta.id;
    const status = statuses[storeId] ?? 'unknown';
    const isConnected = status === 'connected';
    const isBusy = fetchingStore === storeId;
    const savedCount = cartCounts[storeId] ?? 0;
    const isFavorite = favoriteSet.has(storeId);

    return (
      <View key={storeId} style={styles.storeCard}>
        <View style={styles.cardTop}>
          <StoreIcon store={storeId} size={40} />
          <View style={styles.cardMeta}>
            <Text style={styles.storeName}>{storeMeta.displayName}</Text>
            <Text style={styles.storeSub}>
              {savedCount > 0 ? `${savedCount} kayıtlı sepet` : 'Henüz kayıtlı sepet yok'}
            </Text>
          </View>
          <Pressable
            style={styles.favBtn}
            hitSlop={8}
            onPress={() => void toggleFavoriteStore(storeId)}
            accessibilityLabel={
              isFavorite ? `${storeMeta.displayName} favorilerden çıkar` : `${storeMeta.displayName} favorilere ekle`
            }
          >
            <Ionicons
              name={isFavorite ? 'star' : 'star-outline'}
              size={19}
              color={isFavorite ? '#D97706' : colors.textMuted}
            />
          </Pressable>
          <View
            style={[
              styles.statusPill,
              isConnected ? styles.statusPillConnected : styles.statusPillIdle,
            ]}
          >
            <View
              style={[
                styles.statusDot,
                { backgroundColor: isConnected ? colors.success : colors.textMuted },
              ]}
            />
            <Text
              style={[
                styles.statusText,
                { color: isConnected ? colors.success : colors.textSecondary },
              ]}
            >
              {isConnected ? 'Bağlı' : 'Bağlı Değil'}
            </Text>
          </View>
        </View>

        {isConnected ? (
          <>
            <Pressable
              style={[styles.primaryBtn, isBusy && styles.btnDisabled]}
              onPress={() => startSilentCartImport(storeId)}
              disabled={fetchingStore !== null}
            >
              {isBusy ? (
                <>
                  <ActivityIndicator size="small" color={colors.primaryText} />
                  <Text style={styles.primaryBtnText}>Sepet Okunuyor...</Text>
                </>
              ) : (
                <>
                  <Ionicons name="download-outline" size={18} color={colors.primaryText} />
                  <Text style={styles.primaryBtnText}>Mevcut Sepeti Kaydet</Text>
                </>
              )}
            </Pressable>

            <View style={styles.secondaryRow}>
              <Pressable
                style={styles.secondaryBtn}
                onPress={() => handleOpenNativeApp(storeId)}
              >
                <Ionicons name="open-outline" size={15} color={colors.text} />
                <Text style={styles.secondaryBtnText}>Uygulamayı Aç</Text>
              </Pressable>
              <Pressable
                style={styles.secondaryBtn}
                onPress={() => openLoginForStore(storeId, 'switch')}
              >
                <Ionicons name="swap-horizontal-outline" size={15} color={colors.text} />
                <Text style={styles.secondaryBtnText}>Hesap Değiştir</Text>
              </Pressable>
            </View>
          </>
        ) : (
          <>
            <Pressable
              style={styles.primaryBtn}
              onPress={() => openLoginForStore(storeId, 'login')}
            >
              <Ionicons name="log-in-outline" size={18} color={colors.primaryText} />
              <Text style={styles.primaryBtnText}>
                {storeMeta.displayName} Hesabına Giriş Yap
              </Text>
            </Pressable>

            <View style={styles.secondaryRow}>
              <Pressable
                style={styles.secondaryBtn}
                onPress={() => startSilentCartImport(storeId)}
                disabled={fetchingStore !== null}
              >
                {isBusy ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <Ionicons name="download-outline" size={15} color={colors.text} />
                )}
                <Text style={styles.secondaryBtnText}>
                  {isBusy ? 'Kontrol Ediliyor...' : 'Sepeti Kontrol Et'}
                </Text>
              </Pressable>
              <Pressable
                style={styles.secondaryBtn}
                onPress={() => handleOpenNativeApp(storeId)}
              >
                <Ionicons name="open-outline" size={15} color={colors.text} />
                <Text style={styles.secondaryBtnText}>Uygulamayı Aç</Text>
              </Pressable>
            </View>
          </>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {/* Compact Safe-Area Header */}
      <View style={[styles.headerBar, { paddingTop: Math.max(insets.top, 8) + 6 }]}>
        <Text style={styles.headerTitle}>Mağazalar</Text>
        <Text style={styles.headerSubtitle}>
          Hesabını bağla, sepetini tek dokunuşla kaydet
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {activeStores.length === 0 ? (
          storeList.map(renderStoreCard)
        ) : (
          <>
            {activeStores.map(renderStoreCard)}

            {otherStores.length > 0 ? (
              <View style={styles.otherSection}>
                <Pressable
                  style={styles.otherSectionHeader}
                  onPress={() => setShowOtherStores((prev) => !prev)}
                >
                  <Text style={styles.otherSectionTitle}>
                    Diğer Mağazalar ({otherStores.length})
                  </Text>
                  <Ionicons
                    name={showOtherStores ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={colors.textSecondary}
                  />
                </Pressable>

                {showOtherStores ? (
                  <View style={styles.otherList}>
                    {otherStores.map((storeMeta) => {
                      const storeId = storeMeta.id;
                      const isFavorite = favoriteSet.has(storeId);
                      return (
                        <View key={storeId} style={styles.compactStoreRow}>
                          <StoreIcon store={storeId} size={30} />
                          <Text style={styles.compactStoreName} numberOfLines={1}>
                            {storeMeta.displayName}
                          </Text>
                          <Pressable
                            style={styles.favBtn}
                            hitSlop={8}
                            onPress={() => void toggleFavoriteStore(storeId)}
                            accessibilityLabel={`${storeMeta.displayName} favorilere ekle`}
                          >
                            <Ionicons
                              name={isFavorite ? 'star' : 'star-outline'}
                              size={18}
                              color={isFavorite ? '#D97706' : colors.textMuted}
                            />
                          </Pressable>
                          <Pressable
                            style={styles.compactLoginBtn}
                            onPress={() => openLoginForStore(storeId, 'login')}
                          >
                            <Text style={styles.compactLoginBtnText}>Giriş Yap</Text>
                          </Pressable>
                        </View>
                      );
                    })}
                  </View>
                ) : null}
              </View>
            ) : null}
          </>
        )}
      </ScrollView>

      {/* Hidden 1x1 background WebView mounted ONLY while fetching cart items */}
      {fetchingStore && bgSource ? (
        <View pointerEvents="none" style={styles.hiddenWebViewWrap}>
          <WebView<object>
            ref={bgWebViewRef}
            source={bgSource}
            userAgent={MOBILE_BROWSER_USER_AGENT}
            javaScriptEnabled
            domStorageEnabled
            sharedCookiesEnabled
            thirdPartyCookiesEnabled
            onMessage={(e) => handleBgMessage(fetchingStore, e)}
            onLoadEnd={(e) => {
              const store = fetchingStore;
              const loadedUrl = e.nativeEvent.url;
              const adapter = getStoreAdapter(store);
              if (adapter.isLoginOrAuthUrl(loadedUrl)) {
                stopBgFetch();
                persistStatus(store, 'disconnected');
                openLoginForStore(store, 'login');
                return;
              }
              if (bgRequestedRef.current) return;
              bgRequestedRef.current = true;
              setTimeout(() => {
                bgWebViewRef.current?.injectJavaScript(adapter.buildReadCartScript());
              }, 350);
            }}
          />
        </View>
      ) : null}

      {/* Clean Login / Account Switch Modal */}
      <Modal
        visible={loginModal !== null}
        animationType="slide"
        onRequestClose={() => setLoginModal(null)}
      >
        {loginModal && loginModalSource ? (
          <View style={[styles.modalContainer, { paddingBottom: insets.bottom }]}>
            <View style={[styles.modalHeader, { paddingTop: Math.max(insets.top, 8) + 6 }]}>
              <Pressable
                style={styles.modalCloseBtn}
                onPress={() => setLoginModal(null)}
                hitSlop={8}
              >
                <Ionicons name="close" size={22} color={colors.text} />
              </Pressable>
              <View style={styles.modalTitleWrap}>
                <StoreIcon store={loginModal.store} size={22} />
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {loginModal.mode === 'switch'
                    ? `${getStoreAdapter(loginModal.store).meta.displayName} Hesap Değiştir`
                    : loginModal.mode === 'verify'
                      ? 'Doğrulamayı Tamamla'
                      : `${getStoreAdapter(loginModal.store).meta.displayName} Giriş`}
                </Text>
              </View>
              <Pressable
                style={[
                  styles.modalDoneBtn,
                  { backgroundColor: getStoreAdapter(loginModal.store).meta.brandColor },
                ]}
                onPress={() => {
                  persistStatus(loginModal.store, 'connected');
                  setLoginModal(null);
                }}
              >
                <Text style={styles.modalDoneText}>Tamam</Text>
              </Pressable>
            </View>

            {loginModal.mode === 'switch' ? (
              <View style={styles.switchHintBar}>
                <Ionicons name="information-circle-outline" size={16} color={colors.primary} />
                <Text style={styles.switchHintText}>
                  Hesabım menüsünden çıkış yapıp yeni hesapla giriş yaptıktan sonra üstteki "Tamam"a
                  basın.
                </Text>
              </View>
            ) : null}

            {loginLoading ? (
              <View style={styles.modalLoadingBar}>
                <ActivityIndicator
                  size="small"
                  color={getStoreAdapter(loginModal.store).meta.brandColor}
                />
                <Text style={styles.modalLoadingText}>Sayfa yükleniyor...</Text>
              </View>
            ) : null}

            <WebView<object>
              ref={loginWebViewRef}
              source={loginModalSource}
              style={styles.modalWebView}
              userAgent={MOBILE_BROWSER_USER_AGENT}
              injectedJavaScript={getStoreAdapter(loginModal.store).buildCleanUiScript()}
              javaScriptEnabled
              domStorageEnabled
              sharedCookiesEnabled
              thirdPartyCookiesEnabled
              setSupportMultipleWindows={false}
              onMessage={(e) => handleLoginModalMessage(loginModal.store, e)}
              onLoadStart={() => setLoginLoading(true)}
              onLoadEnd={(e) => {
                setLoginLoading(false);
                const adapter = getStoreAdapter(loginModal.store);
                const loadedUrl = e.nativeEvent.url;
                loginWebViewRef.current?.injectJavaScript(adapter.buildCleanUiScript());
                // Auto-detect login completion when leaving the login page
                if (
                  loginModal.mode === 'login' &&
                  loadedUrl &&
                  /^https?:\/\//i.test(loadedUrl) &&
                  !adapter.isLoginOrAuthUrl(loadedUrl)
                ) {
                  setTimeout(() => {
                    loginWebViewRef.current?.injectJavaScript(adapter.buildCheckAuthScript());
                  }, 600);
                }
              }}
            />
          </View>
        ) : null}
      </Modal>

      {/* Native Cart Import Preview Modal */}
      <ImportCartModal
        visible={showImportModal}
        store={importedStore}
        items={importedItems}
        onClose={() => setShowImportModal(false)}
        onSaved={(cartId, count) => {
          showToast(`${count} ürün sepete kaydedildi`, cartId);
        }}
      />

      {/* Non-blocking bottom Toast notification */}
      {toast ? (
        <View style={styles.toastBar}>
          <Ionicons name="checkmark-circle" size={18} color={isDark ? '#16A34A' : '#4ADE80'} />
          <Text style={styles.toastText} numberOfLines={1}>
            {toast.message}
          </Text>
          {toast.cartId ? (
            <Pressable
              onPress={() => {
                const targetId = toast.cartId;
                setToast(null);
                if (targetId) router.push(`/cart/${targetId}`);
              }}
              hitSlop={8}
            >
              <Text style={[styles.toastAction, { color: isDark ? '#C2410C' : '#FDBA74' }]}>
                Görüntüle
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  headerBar: {
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.text,
  },
  headerSubtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  content: {
    padding: 16,
    gap: 12,
    paddingBottom: 32,
  },
  storeCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 15,
    gap: 12,
    shadowColor: '#141413',
    shadowOpacity: 0.03,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  cardMeta: {
    flex: 1,
  },
  favBtn: {
    padding: 4,
  },
  otherSection: {
    marginTop: 4,
    gap: 8,
  },
  otherSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  otherSectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  otherList: {
    gap: 8,
  },
  compactStoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  compactStoreName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  compactLoginBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
  },
  compactLoginBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primaryText,
  },
  storeName: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  storeSub: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  statusPillConnected: {
    backgroundColor: colors.successSoft,
  },
  statusPillIdle: {
    backgroundColor: colors.surfaceMuted,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '600',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  btnDisabled: {
    opacity: 0.7,
  },
  primaryBtnText: {
    color: colors.primaryText,
    fontSize: 14,
    fontWeight: '600',
  },
  secondaryRow: {
    flexDirection: 'row',
    gap: 8,
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  secondaryBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  hiddenWebViewWrap: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
    bottom: 0,
    right: 0,
    overflow: 'hidden',
  },
  modalContainer: {
    flex: 1,
    backgroundColor: colors.background,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 8,
  },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitleWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  modalDoneBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.md,
  },
  modalDoneText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  switchHintBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  switchHintText: {
    flex: 1,
    fontSize: 12,
    color: colors.textSecondary,
  },
  modalLoadingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 6,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalLoadingText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  modalWebView: {
    flex: 1,
  },
  toastBar: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.md,
    elevation: 6,
  },
  toastText: {
    flex: 1,
    color: colors.primaryText,
    fontSize: 13,
    fontWeight: '600',
  },
  toastAction: {
    color: '#FDBA74',
    fontSize: 13,
    fontWeight: '600',
  },
});
