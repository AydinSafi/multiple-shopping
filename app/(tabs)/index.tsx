import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AddLinkModal } from '@/components/AddLinkModal';
import { CreateCartModal } from '@/components/CreateCartModal';
import { SharedCartImportModal } from '@/components/SharedCartImportModal';
import { StoreBadge } from '@/components/StoreBadge';
import { StoreIcon } from '@/components/StoreIcon';
import { useCarts } from '@/context/CartsContext';
import { isCartPriceStale } from '@/stores/priceChecker';
import { useStoreList } from '@/stores/registry';
import type { SavedCart, StoreId } from '@/types/cart';
import { getStoreThemeColors, radius, type ThemeColors } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeContext';
import {
  formatCompactTRY,
  formatCurrencyTRY,
  formatRelativeDate,
  getCartEstimatedTotal,
  getCartSavedPriceComparison,
  getCartTotalQuantity,
} from '@/utils/format';

type FilterValue = 'all' | StoreId;

export default function CartsHomeScreen() {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const storeList = useStoreList();
  const {
    carts,
    settings,
    loading,
    createCart,
    togglePinCart,
    refreshCartPrices,
    pendingSharedUrl,
    setPendingSharedUrl,
    pendingSharedCart,
    setPendingSharedCart,
  } = useCarts();
  const [filter, setFilter] = useState<FilterValue>('all');
  const [showCreate, setShowCreate] = useState(false);
  const [showAddLink, setShowAddLink] = useState(false);
  const [sharedUrlForModal, setSharedUrlForModal] = useState<string | null>(null);
  const didAutoRefreshPinnedRef = useRef(false);

  useEffect(() => {
    if (loading || didAutoRefreshPinnedRef.current) return;
    didAutoRefreshPinnedRef.current = true;
    const stalePinned = carts.filter((c) => c.isPinned && isCartPriceStale(c));
    if (stalePinned.length === 0) return;
    void (async () => {
      for (const cart of stalePinned) {
        await refreshCartPrices(cart.id);
      }
    })();
  }, [loading, carts, refreshCartPrices]);

  const storeCounts = useMemo<Record<string, number>>(() => {
    const counts: Record<string, number> = Object.fromEntries(storeList.map((s) => [s.id, 0]));
    for (const c of carts) {
      counts[c.store] = (counts[c.store] ?? 0) + 1;
    }
    return counts;
  }, [carts, storeList]);

  const favoriteSet = useMemo(() => new Set(settings.favoriteStores), [settings.favoriteStores]);

  const visibleFilterStores = useMemo(() => {
    const originalOrder = new Map<string, number>(storeList.map((s, idx) => [s.id, idx]));
    return storeList
      .filter((s) => (storeCounts[s.id] ?? 0) > 0 || favoriteSet.has(s.id) || filter === s.id)
      .sort((a, b) => {
        const favDiff = (favoriteSet.has(b.id) ? 1 : 0) - (favoriteSet.has(a.id) ? 1 : 0);
        if (favDiff !== 0) return favDiff;
        const countDiff = (storeCounts[b.id] ?? 0) - (storeCounts[a.id] ?? 0);
        if (countDiff !== 0) return countDiff;
        return (originalOrder.get(a.id) ?? 0) - (originalOrder.get(b.id) ?? 0);
      });
  }, [storeList, storeCounts, favoriteSet, filter]);

  useEffect(() => {
    if (pendingSharedUrl) {
      setSharedUrlForModal(pendingSharedUrl);
      setShowAddLink(true);
      setPendingSharedUrl(null);
    }
  }, [pendingSharedUrl, setPendingSharedUrl]);

  const filteredCarts = useMemo(() => {
    if (filter === 'all') return carts;
    return carts.filter((cart) => cart.store === filter);
  }, [carts, filter]);

  const handleGoToCart = (cart: SavedCart) => {
    if (cart.items.length === 0) {
      Alert.alert(
        'Sepet Boş',
        'Aktarım başlatmak için önce bu sepete en az bir ürün eklemelisiniz.',
        [
          { text: 'Tamam', style: 'cancel' },
          { text: 'Ürün Ekle', onPress: () => router.push(`/cart/${cart.id}`) },
        ]
      );
      return;
    }
    router.push(`/sync/${cart.id}`);
  };

  const renderCart = ({ item }: { item: SavedCart }) => {
    const totalQty = getCartTotalQuantity(item.items);
    const { total, pricedItemCount } = getCartEstimatedTotal(item.items);
    const comparison = getCartSavedPriceComparison(item.items);
    const showDiff = comparison.hasBaseline && Math.abs(comparison.diff) >= 1;
    const previewItems = item.items.slice(0, 4);

    return (
      <Pressable
        style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
        onPress={() => router.push(`/cart/${item.id}`)}
      >
        <View style={styles.cardHeader}>
          <View style={styles.cardTitleGroup}>
            <Text style={styles.cardEmoji}>{item.emoji ?? '🛒'}</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle} numberOfLines={1}>
                {item.name}
              </Text>
              <Text style={styles.cardMeta}>
                {item.items.length} çeşit • {totalQty} adet
                {item.lastSyncedAt ? ` • Son aktarım: ${formatRelativeDate(item.lastSyncedAt)}` : ''}
              </Text>
            </View>
          </View>
          <View style={styles.cardHeaderRight}>
            <Pressable
              style={styles.pinBtn}
              hitSlop={8}
              onPress={(e) => {
                e.stopPropagation();
                void togglePinCart(item.id);
              }}
              accessibilityLabel={item.isPinned ? 'Favoriden çıkar' : 'En üste sabitle'}
            >
              <Ionicons
                name={item.isPinned ? 'star' : 'star-outline'}
                size={18}
                color={item.isPinned ? '#D97706' : colors.textMuted}
              />
            </Pressable>
            <StoreBadge store={item.store} compact />
          </View>
        </View>

        {previewItems.length > 0 ? (
          <View style={styles.thumbStrip}>
            {previewItems.map((prod) => (
              <View key={prod.id} style={styles.thumbSlot}>
                {prod.imageUrl ? (
                  <Image
                    source={{ uri: prod.imageUrl }}
                    style={styles.stripThumb}
                    cachePolicy="memory-disk"
                    contentFit="cover"
                    transition={150}
                  />
                ) : (
                  <View style={[styles.stripThumb, styles.previewThumbPlaceholder]}>
                    <Ionicons name="bag-outline" size={16} color={colors.textMuted} />
                  </View>
                )}
                {prod.quantity > 1 ? (
                  <View style={styles.qtyChip}>
                    <Text style={styles.qtyChipText}>{prod.quantity}x</Text>
                  </View>
                ) : null}
              </View>
            ))}
            {item.items.length > 4 ? (
              <View style={styles.moreThumbBadge}>
                <Text style={styles.moreThumbText}>+{item.items.length - 4}</Text>
              </View>
            ) : null}
          </View>
        ) : (
          <Text style={styles.emptyCardHint}>Henüz ürün eklenmedi. Dokunarak ürün ekleyin.</Text>
        )}

        <View style={styles.cardFooter}>
          <View style={styles.totalBlock}>
            {pricedItemCount > 0 ? (
              <>
                <Text style={styles.totalLabel}>Tahmini Tutar</Text>
                <View style={styles.totalRow}>
                  <Text style={styles.totalValue}>{formatCurrencyTRY(total)}</Text>
                  {showDiff ? (
                    <View
                      style={[
                        styles.diffPill,
                        comparison.diff < 0 ? styles.diffPillDown : styles.diffPillUp,
                      ]}
                    >
                      <Text
                        style={[
                          styles.diffPillText,
                          comparison.diff < 0 ? styles.diffPillTextDown : styles.diffPillTextUp,
                        ]}
                      >
                        {comparison.diff < 0 ? '↓' : '↑'}{' '}
                        {formatCompactTRY(Math.abs(comparison.diff))}
                      </Text>
                    </View>
                  ) : null}
                  {comparison.outOfStockCount > 0 ? (
                    <View style={styles.outOfStockBadge}>
                      <Text style={styles.outOfStockBadgeText}>
                        {comparison.outOfStockCount} tükendi
                      </Text>
                    </View>
                  ) : null}
                </View>
              </>
            ) : (
              <View style={styles.totalRow}>
                <Text style={styles.totalLabel}>Fiyat aktarımda güncellenir</Text>
                {comparison.outOfStockCount > 0 ? (
                  <View style={styles.outOfStockBadge}>
                    <Text style={styles.outOfStockBadgeText}>
                      {comparison.outOfStockCount} tükendi
                    </Text>
                  </View>
                ) : null}
              </View>
            )}
          </View>
          <Pressable
            style={styles.goBtn}
            onPress={(e) => {
              e.stopPropagation();
              handleGoToCart(item);
            }}
          >
            <Text style={styles.goBtnText}>Sepete Git</Text>
            <Ionicons name="arrow-forward" size={15} color={colors.primaryText} />
          </Pressable>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={styles.container}>
      {/* Compact Header with inline quick actions */}
      <View style={[styles.headerBar, { paddingTop: Math.max(insets.top, 8) + 6 }]}>
        <Text style={styles.headerTitle}>Sepetlerim</Text>
        <View style={styles.headerActions}>
          <Pressable
            style={styles.headerBtnGhost}
            onPress={() => {
              setSharedUrlForModal(null);
              setShowAddLink(true);
            }}
          >
            <Ionicons name="link-outline" size={16} color={colors.primary} />
            <Text style={styles.headerBtnGhostText}>Link</Text>
          </Pressable>
          <Pressable style={styles.headerBtnPrimary} onPress={() => setShowCreate(true)}>
            <Ionicons name="add" size={18} color={colors.primaryText} />
            <Text style={styles.headerBtnPrimaryText}>Yeni</Text>
          </Pressable>
        </View>
      </View>

      {/* Compact Horizontal Icon Filter Strip */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterScroll}
        contentContainerStyle={styles.filterRow}
      >
        <Pressable
          style={[styles.filterChip, filter === 'all' && styles.filterChipActive]}
          onPress={() => setFilter('all')}
        >
          <Text style={[styles.filterText, filter === 'all' && styles.filterTextActive]}>
            Tümü ({carts.length})
          </Text>
        </Pressable>
        {visibleFilterStores.map((storeMeta) => {
          const active = filter === storeMeta.id;
          const count = storeCounts[storeMeta.id] ?? 0;
          const isFav = favoriteSet.has(storeMeta.id);
          const { brandColor, brandBg } = getStoreThemeColors(
            colors,
            storeMeta.id,
            storeMeta.brandColor,
            storeMeta.brandBg,
            isDark
          );
          return (
            <Pressable
              key={storeMeta.id}
              style={[
                styles.storeFilterChip,
                active && {
                  borderColor: brandColor,
                  backgroundColor: brandBg,
                },
              ]}
              onPress={() => setFilter(storeMeta.id)}
              accessibilityLabel={storeMeta.displayName}
            >
              <StoreIcon store={storeMeta.id} size={18} />
              {isFav ? <Ionicons name="star" size={10} color="#D97706" /> : null}
              <Text
                style={[
                  styles.storeFilterCount,
                  active && { color: brandColor },
                ]}
              >
                {count}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={filteredCarts}
          keyExtractor={(item) => item.id}
          renderItem={renderCart}
          contentContainerStyle={[
            styles.listContent,
            filteredCarts.length === 0 && styles.emptyListContent,
          ]}
          ListEmptyComponent={
            carts.length === 0 && filter === 'all' ? (
              <View style={styles.onboardingCard}>
                <View style={styles.onboardingHeader}>
                  <Text style={styles.onboardingTitle}>Sepetlerim&apos;e Hoş Geldin</Text>
                  <Text style={styles.onboardingSubtitle}>
                    Tüm mağazalardaki alışverişlerini tek yerden yönet
                  </Text>
                </View>

                <View style={styles.onboardingSteps}>
                  <View style={styles.onboardingStepRow}>
                    <View style={styles.onboardingIconWrap}>
                      <Ionicons name="share-social-outline" size={20} color={colors.accent} />
                    </View>
                    <View style={styles.onboardingStepBody}>
                      <Text style={styles.onboardingStepTitle}>Paylaş → Sepetlerim</Text>
                      <Text style={styles.onboardingStepDesc}>
                        Mağaza uygulamasında beğendiğin ürünü paylaş, Sepetlerim&apos;i seç.
                      </Text>
                    </View>
                  </View>

                  <View style={styles.onboardingStepRow}>
                    <View style={styles.onboardingIconWrap}>
                      <Ionicons name="layers-outline" size={20} color={colors.accent} />
                    </View>
                    <View style={styles.onboardingStepBody}>
                      <Text style={styles.onboardingStepTitle}>Çoklu Sepet Oluştur</Text>
                      <Text style={styles.onboardingStepDesc}>
                        Ev, giyim, hediye gibi ayrı sepetlerde fiyat ve stok takip et.
                      </Text>
                    </View>
                  </View>

                  <View style={styles.onboardingStepRow}>
                    <View style={styles.onboardingIconWrap}>
                      <Ionicons name="flash-outline" size={20} color={colors.accent} />
                    </View>
                    <View style={styles.onboardingStepBody}>
                      <Text style={styles.onboardingStepTitle}>Tek Tıkla Geri Yükle</Text>
                      <Text style={styles.onboardingStepDesc}>
                        İstediğin sepeti tek dokunuşla mağaza sepetine aktar.
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.trustPill}>
                  <Ionicons name="shield-checkmark-outline" size={15} color={colors.success} />
                  <Text style={styles.trustPillText}>
                    Tüm sepetleriniz yalnızca telefonunuzda saklanır.
                  </Text>
                </View>

                <View style={styles.emptyCtas}>
                  <Pressable
                    style={[styles.emptyBtn, styles.actionBtnPrimary]}
                    onPress={() => router.navigate('/(tabs)/browser')}
                  >
                    <Ionicons name="storefront-outline" size={17} color={colors.primaryText} />
                    <Text style={styles.actionBtnPrimaryText}>Mağaza Bağla</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.emptyBtn, styles.actionBtnSecondary]}
                    onPress={() => {
                      setSharedUrlForModal(null);
                      setShowAddLink(true);
                    }}
                  >
                    <Ionicons name="link-outline" size={17} color={colors.primary} />
                    <Text style={styles.actionBtnSecondaryText}>Link Yapıştır</Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={styles.emptyBox}>
                <View style={styles.emptyIconCircle}>
                  <Ionicons name="bag-outline" size={24} color={colors.textSecondary} />
                </View>
                <Text style={styles.emptyTitle}>Bu mağazada sepet yok</Text>
                <Text style={styles.emptySubtitle}>
                  Bu mağazadan ürün linki yapıştırarak ya da Mağazalar sekmesinden mevcut sepetinizi
                  tek tıkla kaydederek başlayın.
                </Text>
                <View style={styles.emptyCtas}>
                  <Pressable
                    style={[styles.emptyBtn, styles.actionBtnPrimary]}
                    onPress={() => {
                      setSharedUrlForModal(null);
                      setShowAddLink(true);
                    }}
                  >
                    <Ionicons name="link-outline" size={17} color={colors.primaryText} />
                    <Text style={styles.actionBtnPrimaryText}>Link Yapıştır</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.emptyBtn, styles.actionBtnSecondary]}
                    onPress={() => router.navigate('/(tabs)/browser')}
                  >
                    <Ionicons name="storefront-outline" size={17} color={colors.primary} />
                    <Text style={styles.actionBtnSecondaryText}>Mağaza Bağla</Text>
                  </Pressable>
                </View>
              </View>
            )
          }
        />
      )}

      <CreateCartModal
        visible={showCreate}
        initialStore={filter === 'all' ? 'trendyol' : filter}
        onClose={() => setShowCreate(false)}
        onSubmit={async (data) => {
          const created = await createCart(data);
          router.push(`/cart/${created.id}`);
        }}
      />

      <AddLinkModal
        visible={showAddLink}
        initialUrl={sharedUrlForModal}
        onClose={() => {
          setShowAddLink(false);
          setSharedUrlForModal(null);
        }}
      />

      <SharedCartImportModal
        visible={Boolean(pendingSharedCart)}
        sharedCart={pendingSharedCart}
        onClose={() => setPendingSharedCart(null)}
      />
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: colors.text,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerBtnGhost: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
  },
  headerBtnGhostText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
  },
  headerBtnPrimary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  headerBtnPrimaryText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primaryText,
  },
  filterScroll: {
    flexGrow: 0,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  filterTextActive: {
    color: colors.primaryText,
  },
  storeFilterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  storeFilterCount: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  actionBtnPrimary: {
    backgroundColor: colors.primary,
  },
  actionBtnPrimaryText: {
    color: colors.primaryText,
    fontSize: 14,
    fontWeight: '600',
  },
  actionBtnSecondary: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionBtnSecondaryText: {
    color: colors.primary,
    fontSize: 14,
    fontWeight: '600',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 28,
    gap: 12,
  },
  emptyListContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#141413',
    shadowOpacity: 0.03,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  cardPressed: {
    opacity: 0.92,
  },
  cardHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  pinBtn: {
    padding: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  cardTitleGroup: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  cardEmoji: {
    fontSize: 25,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  cardMeta: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  thumbStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  thumbSlot: {
    position: 'relative',
  },
  stripThumb: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
  },
  qtyChip: {
    position: 'absolute',
    bottom: -3,
    right: -3,
    backgroundColor: colors.primary,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 6,
  },
  qtyChipText: {
    fontSize: 9,
    fontWeight: '600',
    color: colors.primaryText,
    fontVariant: ['tabular-nums'],
  },
  moreThumbBadge: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreThumbText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  previewThumbPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyCardHint: {
    marginTop: 12,
    fontSize: 13,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  cardFooter: {
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalBlock: {
    flex: 1,
    paddingRight: 8,
  },
  totalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  totalLabel: {
    fontSize: 11,
    color: colors.textMuted,
  },
  totalValue: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  diffPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  diffPillDown: {
    backgroundColor: colors.successSoft,
  },
  diffPillUp: {
    backgroundColor: colors.warningSoft,
  },
  diffPillText: {
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  diffPillTextDown: {
    color: colors.success,
  },
  diffPillTextUp: {
    color: colors.warning,
  },
  outOfStockBadge: {
    backgroundColor: colors.dangerSoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  outOfStockBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.danger,
    fontVariant: ['tabular-nums'],
  },
  goBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  goBtnText: {
    color: colors.primaryText,
    fontSize: 13,
    fontWeight: '600',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 6,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 18,
  },
  emptyCtas: {
    width: '100%',
    gap: 10,
  },
  emptyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  onboardingCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 16,
  },
  onboardingHeader: {
    gap: 4,
  },
  onboardingTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: colors.text,
    letterSpacing: -0.3,
  },
  onboardingSubtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  onboardingSteps: {
    gap: 14,
  },
  onboardingStepRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  onboardingIconWrap: {
    width: 38,
    height: 38,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  onboardingStepBody: {
    flex: 1,
    gap: 2,
  },
  onboardingStepTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  onboardingStepDesc: {
    fontSize: 12.5,
    color: colors.textSecondary,
    lineHeight: 18,
  },
  trustPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.successSoft,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: radius.md,
  },
  trustPillText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: colors.success,
  },
});
