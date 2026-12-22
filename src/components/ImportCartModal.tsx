import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useCarts } from '../context/CartsContext';
import { getStoreAdapter } from '../stores/registry';
import type { ExtractedCartItem } from '../stores/types';
import type { StoreId } from '../types/cart';
import { radius, type ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { StoreBadge } from './StoreBadge';

interface ImportCartModalProps {
  visible: boolean;
  store: StoreId;
  items: ExtractedCartItem[];
  onClose: () => void;
  onSaved: (cartId: string, count: number) => void;
}

export function ImportCartModal({
  visible,
  store,
  items,
  onClose,
  onSaved,
}: ImportCartModalProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { carts, settings, createCart, replaceCartItems, addItemsToCart } = useCarts();
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [allowDiffByIndex, setAllowDiffByIndex] = useState<Record<number, boolean>>({});
  const [targetCartId, setTargetCartId] = useState<string>('__new__');
  const [updateMode, setUpdateMode] = useState<'replace' | 'append'>('replace');
  const [newName, setNewName] = useState('');
  const [saving, setSaving] = useState(false);

  const sameStoreCarts = useMemo(() => carts.filter((c) => c.store === store), [carts, store]);

  useEffect(() => {
    if (visible) {
      setSelectedIndices(new Set(items.map((_, i) => i)));
      const initialAllow: Record<number, boolean> = {};
      items.forEach((_, i) => {
        initialAllow[i] = settings.allowDifferentMerchant;
      });
      setAllowDiffByIndex(initialAllow);
      setTargetCartId('__new__');
      setUpdateMode('replace');
      const storeLabel = getStoreAdapter(store).meta.displayName;
      setNewName(`${storeLabel} Sepetim`);
    }
  }, [visible, items, store, settings.allowDifferentMerchant]);

  const allSelected = items.length > 0 && selectedIndices.size === items.length;

  const handleToggleAll = () => {
    if (allSelected) {
      setSelectedIndices(new Set());
    } else {
      setSelectedIndices(new Set(items.map((_, i) => i)));
    }
  };

  const toggleIndex = (idx: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const toggleAllowDiff = (idx: number) => {
    setAllowDiffByIndex((prev) => ({
      ...prev,
      [idx]: !Boolean(prev[idx]),
    }));
  };

  const handleSave = async () => {
    const chosenWithIdx = items
      .map((item, idx) => ({ item, idx }))
      .filter(({ idx }) => selectedIndices.has(idx));
    if (chosenWithIdx.length === 0 || saving) return;
    setSaving(true);
    try {
      const payloads = chosenWithIdx.map(({ item, idx }) => ({
        store,
        productUrl: item.productUrl,
        productId: item.productId,
        merchantId: item.merchantId ?? null,
        merchantName: item.merchantName ?? null,
        allowDifferentMerchant: Boolean(allowDiffByIndex[idx]),
        listingId: item.listingId ?? null,
        campaignId: item.campaignId ?? null,
        variantLabel: item.variantLabel ?? null,
        title: item.title,
        imageUrl: item.imageUrl ?? null,
        priceText: item.priceText ?? null,
        priceValue: item.priceValue ?? null,
        quantity: Math.max(1, item.quantity || 1),
      }));

      if (targetCartId === '__new__') {
        const storeLabel = getStoreAdapter(store).meta.displayName;
        const created = await createCart({
          name: newName.trim() || `${storeLabel} Sepeti`,
          store,
          items: payloads,
        });
        onSaved(created.id, payloads.length);
      } else {
        if (updateMode === 'append') {
          await addItemsToCart(targetCartId, payloads);
        } else {
          await replaceCartItems(targetCartId, payloads);
        }
        onSaved(targetCartId, payloads.length);
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.overlay}
      >
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 16 }]}>
          <View style={styles.dragHandle} />
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Text style={styles.title}>Sepeti Kaydet</Text>
              <StoreBadge store={store} compact />
            </View>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View style={styles.subtitleRow}>
              <Text style={styles.subtitle}>
                {items.length} ürün bulundu. Kaydetmek istediklerinizi seçin:
              </Text>
              {items.length > 1 ? (
                <Pressable onPress={handleToggleAll} hitSlop={8}>
                  <Text style={styles.toggleAllText}>
                    {allSelected ? 'Tümünü Kaldır' : 'Tümünü Seç'}
                  </Text>
                </Pressable>
              ) : null}
            </View>

            {items.map((item, idx) => {
              const checked = selectedIndices.has(idx);
              const allowDiff = Boolean(allowDiffByIndex[idx]);
              return (
                <Pressable
                  key={`${item.productId ?? item.productUrl}-${idx}`}
                  style={[styles.itemRow, !checked && styles.itemRowUnchecked]}
                  onPress={() => toggleIndex(idx)}
                >
                  <Ionicons
                    name={checked ? 'checkbox' : 'square-outline'}
                    size={22}
                    color={checked ? colors.primary : colors.textMuted}
                  />
                  {item.imageUrl ? (
                    <Image
                      source={{ uri: item.imageUrl }}
                      style={styles.thumb}
                      cachePolicy="memory-disk"
                      contentFit="cover"
                      transition={150}
                    />
                  ) : (
                    <View style={[styles.thumb, styles.thumbPlaceholder]}>
                      <Ionicons name="bag-outline" size={18} color={colors.textMuted} />
                    </View>
                  )}
                  <View style={styles.itemBody}>
                    <Text style={styles.itemTitle} numberOfLines={2}>
                      {item.title}
                    </Text>
                    {item.merchantName ? (
                      <Text style={styles.itemMerchant} numberOfLines={1}>
                        Satıcı: {item.merchantName}
                      </Text>
                    ) : null}
                    <View style={styles.itemMeta}>
                      {item.priceText ? (
                        <Text style={styles.itemPrice}>{item.priceText}</Text>
                      ) : null}
                      {item.variantLabel ? (
                        <Text style={styles.itemVariant}>{item.variantLabel}</Text>
                      ) : null}
                      <Text style={styles.itemQty}>x{item.quantity}</Text>
                    </View>
                    <Pressable
                      style={[
                        styles.merchantChip,
                        allowDiff && styles.merchantChipAllowed,
                      ]}
                      onPress={(e) => {
                        e.stopPropagation();
                        toggleAllowDiff(idx);
                      }}
                      hitSlop={4}
                    >
                      <Text
                        style={[
                          styles.merchantChipText,
                          allowDiff && styles.merchantChipTextAllowed,
                        ]}
                      >
                        {allowDiff ? 'Farklı satıcı olabilir' : 'Satıcı sabit'}
                      </Text>
                    </Pressable>
                  </View>
                </Pressable>
              );
            })}

            <Text style={styles.sectionLabel}>Hedef Sepet</Text>
            <Pressable
              style={[styles.targetOption, targetCartId === '__new__' && styles.targetSelected]}
              onPress={() => setTargetCartId('__new__')}
            >
              <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
              <Text style={styles.targetText}>Yeni sepet olarak kaydet</Text>
            </Pressable>

            {targetCartId === '__new__' ? (
              <TextInput
                value={newName}
                onChangeText={setNewName}
                placeholder="Sepet adı"
                placeholderTextColor={colors.textMuted}
                style={styles.input}
              />
            ) : null}

            {sameStoreCarts.map((cart) => (
              <Pressable
                key={cart.id}
                style={[styles.targetOption, targetCartId === cart.id && styles.targetSelected]}
                onPress={() => setTargetCartId(cart.id)}
              >
                <Text style={{ fontSize: 16 }}>{cart.emoji ?? '🛒'}</Text>
                <Text style={styles.targetText} numberOfLines={1}>
                  {cart.name}
                </Text>
                <Text style={styles.targetCount}>{cart.items.length} ürün</Text>
              </Pressable>
            ))}

            {targetCartId !== '__new__' ? (
              <View style={styles.modeRow}>
                <Pressable
                  style={[styles.modePill, updateMode === 'replace' && styles.modePillActive]}
                  onPress={() => setUpdateMode('replace')}
                >
                  <Text
                    style={[
                      styles.modePillText,
                      updateMode === 'replace' && styles.modePillTextActive,
                    ]}
                  >
                    Üzerine Yaz
                  </Text>
                </Pressable>
                <Pressable
                  style={[styles.modePill, updateMode === 'append' && styles.modePillActive]}
                  onPress={() => setUpdateMode('append')}
                >
                  <Text
                    style={[
                      styles.modePillText,
                      updateMode === 'append' && styles.modePillTextActive,
                    ]}
                  >
                    Üstüne Ekle
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <Pressable
              style={[
                styles.saveBtn,
                (selectedIndices.size === 0 || saving) && styles.disabledBtn,
              ]}
              disabled={selectedIndices.size === 0 || saving}
              onPress={handleSave}
            >
              <Text style={styles.saveBtnText}>
                {saving ? 'Kaydediliyor...' : `${selectedIndices.size} Ürünü Kaydet`}
              </Text>
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(18, 24, 38, 0.45)',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 32,
    maxHeight: '86%',
  },
  dragHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  subtitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  subtitle: {
    flex: 1,
    fontSize: 13,
    color: colors.textSecondary,
  },
  toggleAllText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 8,
    backgroundColor: colors.background,
  },
  itemRowUnchecked: {
    opacity: 0.55,
  },
  thumb: {
    width: 48,
    height: 48,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceMuted,
  },
  thumbPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemBody: {
    flex: 1,
    gap: 3,
  },
  itemTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  itemMerchant: {
    fontSize: 11,
    color: colors.textSecondary,
  },
  merchantChip: {
    alignSelf: 'flex-start',
    marginTop: 2,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  merchantChipAllowed: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceMuted,
  },
  merchantChipText: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  merchantChipTextAllowed: {
    color: colors.primary,
  },
  itemMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    alignItems: 'center',
  },
  itemPrice: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  itemVariant: {
    fontSize: 11,
    color: colors.textSecondary,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
  },
  itemQty: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textMuted,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 12,
    marginBottom: 8,
  },
  targetOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 8,
  },
  targetSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceMuted,
  },
  targetText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  targetCount: {
    fontSize: 12,
    color: colors.textMuted,
  },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: colors.text,
    marginBottom: 10,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
    marginTop: 2,
  },
  modePill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    alignItems: 'center',
  },
  modePillActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primary,
  },
  modePillText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  modePillTextActive: {
    color: colors.primaryText,
  },
  saveBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 10,
  },
  disabledBtn: {
    opacity: 0.45,
  },
  saveBtnText: {
    color: colors.primaryText,
    fontSize: 15,
    fontWeight: '700',
  },
});
