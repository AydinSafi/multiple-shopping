import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AddLinkModal } from '@/components/AddLinkModal';
import { StoreBadge } from '@/components/StoreBadge';
import { useCarts } from '@/context/CartsContext';
import { isCartPriceStale } from '@/stores/priceChecker';
import { getStoreAdapter, openNativeStoreCart } from '@/stores/registry';
import { CART_EMOJI_OPTIONS, type CartItem } from '@/types/cart';
import { radius, type ThemeColors } from '@/theme/colors';
import { useTheme } from '@/theme/ThemeContext';
import { buildSharedCartMessage } from '@/utils/cartShareCodec';
import {
  formatCompactTRY,
  formatCurrencyTRY,
  formatRelativeDate,
  getCartEstimatedTotal,
  getCartSavedPriceComparison,
  getCartTotalQuantity,
  hasMerchantChanged,
} from '@/utils/format';

export default function CartDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const {
    carts,
    renameCart,
    duplicateCart,
    deleteCart,
    updateItemQuantity,
    removeItem,
    toggleItemAllowDifferentMerchant,
    refreshCartPrices,
    refreshingCartIds,
  } = useCarts();

  const cart = useMemo(() => carts.find((c) => c.id === id) ?? null, [carts, id]);
  const isRefreshingPrices = cart ? Boolean(refreshingCartIds[cart.id]) : false;
  const autoCheckedCartIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!cart) return;
    if (autoCheckedCartIdRef.current === cart.id) return;
    autoCheckedCartIdRef.current = cart.id;
    if (isCartPriceStale(cart)) {
      void refreshCartPrices(cart.id);
    }
  }, [cart, refreshCartPrices]);

  const [showAddLink, setShowAddLink] = useState(false);
  const [showRename, setShowRename] = useState(false);
  const [renameText, setRenameText] = useState('');
  const [renameEmoji, setRenameEmoji] = useState<string>(CART_EMOJI_OPTIONS[0]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(cart?.items.map((item) => item.id) ?? [])
  );
  const knownItemIdsRef = useRef<Set<string>>(
    new Set(cart?.items.map((item) => item.id) ?? [])
  );
  const lastCartIdRef = useRef<string | null>(cart?.id ?? null);

  useEffect(() => {
    if (!cart) {
      knownItemIdsRef.current = new Set();
      lastCartIdRef.current = null;
      setSelectedIds(new Set());
      return;
    }

    const currentIds = new Set(cart.items.map((item) => item.id));
    if (lastCartIdRef.current !== cart.id) {
      lastCartIdRef.current = cart.id;
      knownItemIdsRef.current = currentIds;
      setSelectedIds(new Set(currentIds));
      return;
    }

    const prevKnown = knownItemIdsRef.current;
    setSelectedIds((prevSelected) => {
      const next = new Set<string>();
      for (const itemId of currentIds) {
        if (prevSelected.has(itemId) || !prevKnown.has(itemId)) {
          next.add(itemId);
        }
      }
      return next;
    });
    knownItemIdsRef.current = currentIds;
  }, [cart?.id, cart?.items]);

  const selectedItems = useMemo(() => {
    if (!cart) return [];
    return cart.items.filter((item) => selectedIds.has(item.id));
  }, [cart, selectedIds]);

  const allSelected = Boolean(cart && cart.items.length > 0 && selectedItems.length === cart.items.length);

  const toggleItemSelected = (itemId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  };

  const handleToggleSelectAll = () => {
    if (!cart) return;
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(cart.items.map((item) => item.id)));
    }
  };

  if (!cart) {
    return (
      <View style={styles.missing}>
        <Text style={styles.missingTitle}>Sepet bulunamadı</Text>
        <Pressable style={styles.backBtn} onPress={() => router.back()}>
          <Text style={styles.backBtnText}>Geri Dön</Text>
        </Pressable>
      </View>
    );
  }

  const adapter = getStoreAdapter(cart.store);
  const totalQty = getCartTotalQuantity(cart.items);
  const selectedTotalQty = getCartTotalQuantity(selectedItems);
  const { total, pricedItemCount } = getCartEstimatedTotal(selectedItems);
  const comparison = getCartSavedPriceComparison(selectedItems);
  const showFooterDiff = comparison.hasBaseline && Math.abs(comparison.diff) >= 1;

  const handleRenameOpen = () => {
    setRenameText(cart.name);
    setRenameEmoji(cart.emoji ?? CART_EMOJI_OPTIONS[0]);
    setShowRename(true);
  };

  const handleRenameSave = async () => {
    if (renameText.trim()) {
      await renameCart(cart.id, renameText.trim(), renameEmoji);
    }
    setShowRename(false);
  };

  const handleOpenMenu = () => {
    Alert.alert(cart.name, 'Sepet işlemleri', [
      { text: 'Sepeti Paylaş', onPress: () => void handleShareCart() },
      { text: 'Paylaşım Kodunu Kopyala', onPress: () => void handleCopyShareCode() },
      { text: 'Ad & Simge Düzenle', onPress: handleRenameOpen },
      { text: 'Sepeti Çoğalt', onPress: () => void handleDuplicate() },
      { text: 'Sepeti Sil', style: 'destructive', onPress: handleDeleteCart },
      { text: 'Vazgeç', style: 'cancel' },
    ]);
  };

  const handleOpenStoreApp = async () => {
    const result = await openNativeStoreCart(cart.store);
    if (!result.opened) {
      Alert.alert(
        'Uygulama Açılamadı',
        `${adapter.meta.displayName} uygulaması bu cihazda açılamadı.`
      );
    }
  };

  const handleShareCart = async () => {
    if (cart.items.length === 0) {
      Alert.alert('Sepet Boş', 'Paylaşmak için önce sepete en az bir ürün ekleyin.');
      return;
    }
    try {
      const message = buildSharedCartMessage(cart, adapter.meta.displayName);
      await Share.share({ message });
    } catch {
      // Ignore share cancellation or platform share errors
    }
  };

  const handleCopyShareCode = async () => {
    if (cart.items.length === 0) {
      Alert.alert('Sepet Boş', 'Paylaşmak için önce sepete en az bir ürün ekleyin.');
      return;
    }
    const message = buildSharedCartMessage(cart, adapter.meta.displayName);
    await Clipboard.setStringAsync(message);
    Alert.alert(
      'Paylaşım Kodu Kopyalandı',
      `"${cart.name}" sepetinin paylaşım mesajı panoya kopyalandı. WhatsApp/SMS ile paylaşabilir veya Ayarlar > Yedekten Geri Yükle bölümünden içe aktarabilirsiniz.`
    );
  };

  const handleDuplicate = async () => {
    const copy = await duplicateCart(cart.id);
    if (copy) {
      router.replace(`/cart/${copy.id}`);
    }
  };

  const handleDeleteCart = () => {
    Alert.alert('Sepeti Sil', `"${cart.name}" sepeti kalıcı olarak silinsin mi?`, [
      { text: 'Vazgeç', style: 'cancel' },
      {
        text: 'Sil',
        style: 'destructive',
        onPress: async () => {
          await deleteCart(cart.id);
          router.back();
        },
      },
    ]);
  };

  const handleStartSync = () => {
    if (cart.items.length === 0) {
      Alert.alert('Sepet Boş', 'Lütfen önce sepete en az bir ürün ekleyin.');
      return;
    }
    if (selectedItems.length === 0) {
      return;
    }
    if (allSelected) {
      router.push(`/sync/${cart.id}`);
    } else {
      router.push({
        pathname: '/sync/[id]',
        params: {
          id: cart.id,
          itemIds: selectedItems.map((i) => i.id).join(','),
        },
      });
    }
  };

  const renderItem = ({ item }: { item: CartItem }) => {
    const hasSavedDelta =
      typeof item.savedPriceValue === 'number' &&
      typeof item.priceValue === 'number' &&
      item.savedPriceValue > 0 &&
      item.priceValue > 0 &&
      Math.abs(item.priceValue - item.savedPriceValue) >= 1;
    const itemDiff = hasSavedDelta ? item.priceValue! - item.savedPriceValue! : 0;
    const merchantChanged = hasMerchantChanged(item);
    const originalMerchantLabel =
      item.merchantName?.trim() || (item.merchantId ? `Satıcı #${item.merchantId}` : null);
    const newMerchantLabel =
      item.currentMerchantName?.trim() ||
      (item.currentMerchantId ? `Satıcı #${item.currentMerchantId}` : null);

    const isSelected = selectedIds.has(item.id);

    return (
      <View style={[styles.itemCard, !isSelected && styles.itemCardUnselected]}>
        <Pressable
          style={styles.checkboxBtn}
          onPress={() => toggleItemSelected(item.id)}
          hitSlop={8}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: isSelected }}
          accessibilityLabel={isSelected ? 'Ürünü seçimden çıkar' : 'Ürünü seç'}
        >
          <Ionicons
            name={isSelected ? 'checkbox' : 'square-outline'}
            size={22}
            color={isSelected ? colors.primary : colors.textMuted}
          />
        </Pressable>
        {item.imageUrl ? (
          <Image
            source={{ uri: item.imageUrl }}
            style={styles.itemImage}
            cachePolicy="memory-disk"
            contentFit="cover"
            transition={150}
          />
        ) : (
          <View style={[styles.itemImage, styles.itemImagePlaceholder]}>
            <Ionicons name="bag-outline" size={22} color={colors.textMuted} />
          </View>
        )}
        <View style={styles.itemBody}>
          <Text style={styles.itemTitle} numberOfLines={2}>
            {item.title}
          </Text>
          {merchantChanged ? (
            <View style={styles.merchantChangedRow}>
              {originalMerchantLabel ? (
                <Text style={styles.merchantStrikeText} numberOfLines={1}>
                  {originalMerchantLabel}
                </Text>
              ) : null}
              {newMerchantLabel ? (
                <View style={styles.merchantChangedPill}>
                  <Text style={styles.merchantChangedPillText} numberOfLines={1}>
                    Yeni satıcı: {newMerchantLabel}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : item.merchantName ? (
            <Text style={styles.merchantText} numberOfLines={1}>
              Satıcı: {item.merchantName}
            </Text>
          ) : null}
          <View style={styles.itemMetaRow}>
            {item.variantLabel ? (
              <Text style={styles.variantPill}>{item.variantLabel}</Text>
            ) : null}
            {item.inStock === false ? (
              <View style={styles.outOfStockPill}>
                <Text style={styles.outOfStockText}>Tükendi</Text>
              </View>
            ) : null}
            {item.priceValue ? (
              <Text style={styles.itemPrice}>{formatCurrencyTRY(item.priceValue)}</Text>
            ) : item.priceText ? (
              <Text style={styles.itemPrice}>{item.priceText}</Text>
            ) : (
              <Text style={styles.itemPriceMuted}>Fiyat aktarımda alınır</Text>
            )}
          </View>
          {hasSavedDelta ? (
            <View style={styles.priceDeltaRow}>
              <Text style={styles.savedPriceStrike}>
                Kaydederken: {formatCompactTRY(item.savedPriceValue!)}
              </Text>
              <View
                style={[
                  styles.deltaPill,
                  itemDiff < 0 ? styles.deltaPillDown : styles.deltaPillUp,
                ]}
              >
                <Text
                  style={[
                    styles.deltaPillText,
                    itemDiff < 0 ? styles.deltaPillTextDown : styles.deltaPillTextUp,
                  ]}
                >
                  {itemDiff < 0 ? '↓' : '↑'} {formatCompactTRY(Math.abs(itemDiff))}
                </Text>
              </View>
            </View>
          ) : null}

          <View style={styles.itemControls}>
            <View style={styles.itemControlsLeft}>
              <View style={styles.stepper}>
                <Pressable
                  style={[styles.stepBtn, item.quantity <= 1 && styles.stepBtnDisabled]}
                  disabled={item.quantity <= 1}
                  onPress={() => updateItemQuantity(cart.id, item.id, item.quantity - 1)}
                >
                  <Ionicons
                    name="remove"
                    size={16}
                    color={item.quantity <= 1 ? colors.textMuted : colors.text}
                  />
                </Pressable>
                <Text style={styles.qtyText}>{item.quantity}</Text>
                <Pressable
                  style={styles.stepBtn}
                  onPress={() => updateItemQuantity(cart.id, item.id, item.quantity + 1)}
                >
                  <Ionicons name="add" size={16} color={colors.text} />
                </Pressable>
              </View>

              <Pressable
                style={[
                  styles.merchantPrefChip,
                  item.allowDifferentMerchant && styles.merchantPrefChipAllowed,
                ]}
                onPress={() => void toggleItemAllowDifferentMerchant(cart.id, item.id)}
                hitSlop={6}
              >
                <Ionicons
                  name={
                    item.allowDifferentMerchant
                      ? 'swap-horizontal-outline'
                      : 'lock-closed-outline'
                  }
                  size={11}
                  color={item.allowDifferentMerchant ? colors.primary : colors.textMuted}
                />
                <Text
                  style={[
                    styles.merchantPrefChipText,
                    item.allowDifferentMerchant && styles.merchantPrefChipTextAllowed,
                  ]}
                >
                  {item.allowDifferentMerchant ? 'Farklı satıcı açık' : 'Satıcı sabit'}
                </Text>
              </Pressable>
            </View>

            <Pressable
              style={styles.deleteBtn}
              onPress={() => removeItem(cart.id, item.id)}
              hitSlop={8}
            >
              <Ionicons name="trash-outline" size={18} color={colors.danger} />
            </Pressable>
          </View>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{
          title: `${cart.emoji ?? '🛒'} ${cart.name}`,
          headerRight: () => (
            <View style={styles.headerRightRow}>
              <Pressable
                onPress={() => void handleShareCart()}
                hitSlop={10}
                style={styles.menuBtn}
                accessibilityLabel="Sepeti Paylaş"
              >
                <Ionicons name="share-outline" size={21} color={colors.text} />
              </Pressable>
              <Pressable
                onPress={handleOpenMenu}
                hitSlop={10}
                style={styles.menuBtn}
                accessibilityLabel="Sepet İşlemleri"
              >
                <Ionicons name="ellipsis-horizontal" size={22} color={colors.text} />
              </Pressable>
            </View>
          ),
        }}
      />

      <FlatList
        data={cart.items}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshingPrices}
            onRefresh={() => void refreshCartPrices(cart.id, { force: true })}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        contentContainerStyle={[
          styles.listContent,
          { paddingBottom: (showFooterDiff ? 138 : 118) + Math.max(insets.bottom, 16) },
        ]}
        ListHeaderComponent={
          <View style={styles.topSection}>
            <View style={styles.metaBar}>
              <StoreBadge store={cart.store} />
              <Text style={styles.metaCount}>
                {cart.items.length} çeşit • {totalQty} adet
              </Text>
            </View>

            {cart.items.length > 0 ? (
              <View style={styles.priceRefreshStrip}>
                <Text style={styles.lastCheckedText} numberOfLines={1}>
                  {cart.lastPriceCheckedAt
                    ? `Son kontrol: ${formatRelativeDate(cart.lastPriceCheckedAt)}`
                    : 'Fiyatlar henüz kontrol edilmedi'}
                </Text>
                <Pressable
                  style={[
                    styles.refreshPricesBtn,
                    isRefreshingPrices && styles.refreshPricesBtnDisabled,
                  ]}
                  disabled={isRefreshingPrices}
                  onPress={() => void refreshCartPrices(cart.id, { force: true })}
                >
                  {isRefreshingPrices ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Ionicons name="refresh-outline" size={14} color={colors.primary} />
                  )}
                  <Text style={styles.refreshPricesBtnText}>
                    {isRefreshingPrices ? 'Güncelleniyor...' : 'Fiyatları Güncelle'}
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <View style={styles.addActions}>
              <Pressable
                style={[styles.addBtn, styles.addBtnPrimary]}
                onPress={() => setShowAddLink(true)}
              >
                <Ionicons name="link-outline" size={17} color={colors.primaryText} />
                <Text style={styles.addBtnPrimaryText}>Link ile Ürün Ekle</Text>
              </Pressable>
              <Pressable
                style={[styles.addBtn, styles.addBtnSecondary]}
                onPress={handleOpenStoreApp}
              >
                <Ionicons name="open-outline" size={17} color={colors.primary} />
                <Text style={styles.addBtnSecondaryText}>Uygulamayı Aç</Text>
              </Pressable>
            </View>

            {cart.items.length > 0 ? (
              <View style={styles.selectionBar}>
                <Pressable
                  style={styles.selectAllBtn}
                  onPress={handleToggleSelectAll}
                  hitSlop={8}
                >
                  <Ionicons
                    name={allSelected ? 'checkbox' : 'square-outline'}
                    size={18}
                    color={allSelected ? colors.primary : colors.textSecondary}
                  />
                  <Text style={styles.selectAllText}>
                    {allSelected ? 'Seçimi Temizle' : 'Tümünü Seç'}
                  </Text>
                </Pressable>
                <Text style={styles.selectionCountText}>
                  {selectedItems.length}/{cart.items.length} seçili
                </Text>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="bag-add-outline" size={36} color={colors.textMuted} />
            <Text style={styles.emptyTitle}>Bu sepette henüz ürün yok</Text>
            <Text style={styles.emptySub}>
              Ürün linkini yapıştırın veya mağaza uygulamasında Paylaş → Sepetlerim ile ekleyin.
            </Text>
          </View>
        }
      />

      <View
        style={[
          styles.stickyFooter,
          { paddingBottom: Math.max(insets.bottom, 16) + 8 },
        ]}
      >
        <View style={styles.footerInfoBlock}>
          <View style={styles.footerInfo}>
            <Text style={styles.footerLabel}>
              {selectedItems.length === 0
                ? 'Ürün seçilmedi'
                : pricedItemCount > 0
                  ? 'Tahmini Toplam'
                  : `${selectedTotalQty} adet ürün`}
            </Text>
            <Text style={styles.footerValue}>
              {selectedItems.length === 0
                ? '—'
                : pricedItemCount > 0
                  ? formatCurrencyTRY(total)
                  : 'Aktarıma hazır'}
            </Text>
          </View>
          {showFooterDiff ? (
            <Text
              style={[
                styles.footerDiffText,
                comparison.diff < 0 ? styles.footerDiffDown : styles.footerDiffUp,
              ]}
            >
              Kaydederken: {formatCompactTRY(comparison.savedTotal)} (
              {comparison.diff < 0 ? '↓' : '↑'} {formatCompactTRY(Math.abs(comparison.diff))})
            </Text>
          ) : null}
        </View>
        <Pressable
          style={[
            styles.syncBtn,
            selectedItems.length === 0 && styles.syncBtnDisabled,
          ]}
          disabled={selectedItems.length === 0}
          onPress={handleStartSync}
        >
          <Text style={styles.syncBtnText} numberOfLines={1}>
            {allSelected || selectedItems.length === 0
              ? 'Sepete Aktar'
              : `Seçili (${selectedItems.length}) Aktar`}
          </Text>
          <Ionicons name="arrow-forward" size={17} color={colors.primaryText} />
        </Pressable>
      </View>

      <AddLinkModal
        visible={showAddLink}
        lockedCartId={cart.id}
        onClose={() => setShowAddLink(false)}
      />

      <Modal
        visible={showRename}
        transparent
        animationType="fade"
        onRequestClose={() => setShowRename(false)}
      >
        <View style={styles.modalOverlay}>
          <Pressable style={styles.backdrop} onPress={() => setShowRename(false)} />
          <View style={styles.renameCard}>
            <Text style={styles.renameTitle}>Sepet Adı ve Simgesi</Text>
            <TextInput
              value={renameText}
              onChangeText={setRenameText}
              style={styles.renameInput}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={handleRenameSave}
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.emojiRow}>
                {CART_EMOJI_OPTIONS.map((opt) => {
                  const selected = renameEmoji === opt;
                  return (
                    <Pressable
                      key={opt}
                      style={[styles.emojiOption, selected && styles.emojiSelected]}
                      onPress={() => setRenameEmoji(opt)}
                    >
                      <Text style={styles.emojiText}>{opt}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
            <View style={styles.renameActions}>
              <Pressable
                style={[styles.renameBtn, styles.renameCancel]}
                onPress={() => setShowRename(false)}
              >
                <Text style={styles.renameCancelText}>Vazgeç</Text>
              </Pressable>
              <Pressable
                style={[styles.renameBtn, styles.renameSave]}
                onPress={handleRenameSave}
              >
                <Text style={styles.renameSaveText}>Kaydet</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  headerRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  menuBtn: {
    padding: 4,
  },
  listContent: {
    padding: 16,
    paddingBottom: 110,
    gap: 10,
  },
  topSection: {
    gap: 12,
    marginBottom: 4,
  },
  metaBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  metaCount: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  priceRefreshStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  lastCheckedText: {
    flex: 1,
    fontSize: 12,
    color: colors.textSecondary,
  },
  refreshPricesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  refreshPricesBtnDisabled: {
    opacity: 0.6,
  },
  refreshPricesBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
  },
  addActions: {
    flexDirection: 'row',
    gap: 10,
  },
  addBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
  addBtnPrimary: {
    backgroundColor: colors.primary,
  },
  addBtnPrimaryText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primaryText,
  },
  addBtnSecondary: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  addBtnSecondaryText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.primary,
  },
  selectionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    paddingTop: 2,
  },
  selectAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  selectAllText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  selectionCountText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  itemCard: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#141413',
    shadowOpacity: 0.025,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  itemCardUnselected: {
    opacity: 0.58,
  },
  checkboxBtn: {
    paddingTop: 2,
    alignSelf: 'flex-start',
  },
  itemImage: {
    width: 72,
    height: 72,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceMuted,
  },
  itemImagePlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemBody: {
    flex: 1,
    justifyContent: 'space-between',
    gap: 6,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
    lineHeight: 19,
  },
  merchantText: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  merchantChangedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  merchantStrikeText: {
    fontSize: 11,
    color: colors.textMuted,
    textDecorationLine: 'line-through',
  },
  merchantChangedPill: {
    backgroundColor: colors.warningSoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  merchantChangedPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.warning,
  },
  itemMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  variantPill: {
    fontSize: 11,
    color: colors.textSecondary,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  itemPrice: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
    fontVariant: ['tabular-nums'],
  },
  itemPriceMuted: {
    fontSize: 12,
    color: colors.textMuted,
  },
  outOfStockPill: {
    backgroundColor: colors.dangerSoft,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  outOfStockText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.danger,
  },
  priceDeltaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  savedPriceStrike: {
    fontSize: 11,
    color: colors.textMuted,
    textDecorationLine: 'line-through',
    fontVariant: ['tabular-nums'],
  },
  deltaPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  deltaPillDown: {
    backgroundColor: colors.successSoft,
  },
  deltaPillUp: {
    backgroundColor: colors.warningSoft,
  },
  deltaPillText: {
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  deltaPillTextDown: {
    color: colors.success,
  },
  deltaPillTextUp: {
    color: colors.warning,
  },
  itemControls: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  itemControlsLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    flex: 1,
  },
  merchantPrefChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: 'transparent',
  },
  merchantPrefChipAllowed: {
    backgroundColor: colors.surfaceMuted,
  },
  merchantPrefChipText: {
    fontSize: 11,
    fontWeight: '500',
    color: colors.textMuted,
  },
  merchantPrefChipTextAllowed: {
    fontWeight: '600',
    color: colors.primary,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.background,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
  },
  stepBtn: {
    width: 30,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnDisabled: {
    opacity: 0.35,
  },
  qtyText: {
    minWidth: 24,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  deleteBtn: {
    padding: 4,
  },
  emptyBox: {
    alignItems: 'center',
    padding: 28,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  emptySub: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  stickyFooter: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 22,
    gap: 10,
    shadowColor: '#141413',
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: -2 },
    elevation: 4,
  },
  footerInfoBlock: {
    gap: 2,
  },
  footerInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  footerDiffText: {
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  footerDiffDown: {
    color: colors.success,
  },
  footerDiffUp: {
    color: colors.warning,
  },
  footerLabel: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  footerValue: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 13,
    borderRadius: radius.md,
    backgroundColor: colors.primary,
  },
  syncBtnDisabled: {
    opacity: 0.45,
  },
  syncBtnText: {
    color: colors.primaryText,
    fontSize: 15,
    fontWeight: '600',
  },
  missing: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
  },
  missingTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
  },
  backBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  backBtnText: {
    color: colors.primaryText,
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(18, 24, 38, 0.45)',
  },
  renameCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 18,
    gap: 12,
  },
  renameTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  renameInput: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: colors.text,
  },
  emojiRow: {
    flexDirection: 'row',
    gap: 8,
  },
  emojiOption: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  emojiSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceMuted,
  },
  emojiText: {
    fontSize: 20,
  },
  renameActions: {
    flexDirection: 'row',
    gap: 10,
  },
  renameBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  renameCancel: {
    backgroundColor: colors.surfaceMuted,
  },
  renameCancelText: {
    fontWeight: '700',
    color: colors.primary,
  },
  renameSave: {
    backgroundColor: colors.primary,
  },
  renameSaveText: {
    fontWeight: '700',
    color: colors.primaryText,
  },
});
