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
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useCarts } from '../context/CartsContext';
import { radius, type ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import type { SavedCart } from '../types/cart';
import type { DecodedSharedCart } from '../utils/cartShareCodec';
import { formatCurrencyTRY } from '../utils/format';
import { StoreBadge } from './StoreBadge';

interface SharedCartImportModalProps {
  visible: boolean;
  sharedCart: DecodedSharedCart | null;
  onClose: () => void;
  onImported?: (created: SavedCart) => void;
}

export function SharedCartImportModal({
  visible,
  sharedCart,
  onClose,
  onImported,
}: SharedCartImportModalProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { importSharedCart } = useCarts();
  const [cartName, setCartName] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible && sharedCart) {
      setCartName(sharedCart.name);
      setSaving(false);
    }
  }, [visible, sharedCart]);

  const summary = useMemo(() => {
    if (!sharedCart) {
      return { totalQty: 0, totalAmount: 0, pricedCount: 0 };
    }
    let totalQty = 0;
    let totalAmount = 0;
    let pricedCount = 0;
    for (const item of sharedCart.items) {
      const qty = Math.max(1, item.quantity);
      totalQty += qty;
      if (typeof item.priceValue === 'number' && Number.isFinite(item.priceValue) && item.priceValue > 0) {
        totalAmount += item.priceValue * qty;
        pricedCount += 1;
      }
    }
    return { totalQty, totalAmount, pricedCount };
  }, [sharedCart]);

  if (!sharedCart) {
    return null;
  }

  const handleImport = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const created = await importSharedCart(sharedCart, cartName);
      onClose();
      if (onImported) {
        onImported(created);
      } else {
        router.push(`/cart/${created.id}`);
      }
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
            <Text style={styles.title}>Paylaşılan Sepet</Text>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </Pressable>
          </View>

          <View style={styles.metaRow}>
            <StoreBadge store={sharedCart.store} />
            <Text style={styles.metaCount}>
              {sharedCart.items.length} çeşit • {summary.totalQty} adet
            </Text>
          </View>

          <Text style={styles.label}>Sepet Adı</Text>
          <View style={styles.nameInputRow}>
            <Text style={styles.emojiPreview}>{sharedCart.emoji ?? '🛒'}</Text>
            <TextInput
              value={cartName}
              onChangeText={setCartName}
              placeholder="Sepet adı..."
              placeholderTextColor={colors.textMuted}
              style={styles.nameInput}
              returnKeyType="done"
            />
          </View>

          <Text style={styles.sectionLabel}>Ürünler</Text>
          <ScrollView
            style={styles.itemList}
            contentContainerStyle={styles.itemListContent}
            showsVerticalScrollIndicator={false}
          >
            {sharedCart.items.length === 0 ? (
              <Text style={styles.emptyHint}>Bu paylaşılan sepette ürün bulunmuyor.</Text>
            ) : (
              sharedCart.items.map((item, idx) => {
                const priceLabel =
                  typeof item.priceValue === 'number' &&
                  Number.isFinite(item.priceValue) &&
                  item.priceValue > 0
                    ? formatCurrencyTRY(item.priceValue)
                    : item.priceText?.trim() || null;

                return (
                  <View key={`${item.productUrl}-${idx}`} style={styles.itemRow}>
                    {item.imageUrl ? (
                      <Image
                        source={{ uri: item.imageUrl }}
                        style={styles.itemThumb}
                        cachePolicy="memory-disk"
                        contentFit="cover"
                        transition={150}
                      />
                    ) : (
                      <View style={[styles.itemThumb, styles.itemThumbPlaceholder]}>
                        <Ionicons name="bag-outline" size={18} color={colors.textMuted} />
                      </View>
                    )}
                    <View style={styles.itemInfo}>
                      <Text style={styles.itemTitle} numberOfLines={2}>
                        {item.title}
                      </Text>
                      <View style={styles.itemSubRow}>
                        <View style={styles.qtyPill}>
                          <Text style={styles.qtyPillText}>{item.quantity} adet</Text>
                        </View>
                        {item.variantLabel ? (
                          <Text style={styles.variantText} numberOfLines={1}>
                            {item.variantLabel}
                          </Text>
                        ) : null}
                        {priceLabel ? <Text style={styles.itemPrice}>{priceLabel}</Text> : null}
                      </View>
                    </View>
                  </View>
                );
              })
            )}
          </ScrollView>

          {summary.pricedCount > 0 ? (
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Tahmini Toplam</Text>
              <Text style={styles.totalValue}>{formatCurrencyTRY(summary.totalAmount)}</Text>
            </View>
          ) : null}

          <Pressable
            style={[styles.submitBtn, saving && styles.disabledBtn]}
            onPress={() => void handleImport()}
            disabled={saving}
          >
            <Ionicons name="add-circle-outline" size={18} color={colors.primaryText} />
            <Text style={styles.submitText}>
              {saving ? 'Ekleniyor...' : 'Sepetlerime Ekle'}
            </Text>
          </Pressable>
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
    marginBottom: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  metaCount: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: 6,
  },
  nameInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    marginBottom: 14,
  },
  emojiPreview: {
    fontSize: 20,
  },
  nameInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: 8,
  },
  itemList: {
    maxHeight: 260,
  },
  itemListContent: {
    gap: 8,
    paddingBottom: 8,
  },
  emptyHint: {
    fontSize: 13,
    color: colors.textMuted,
    fontStyle: 'italic',
    paddingVertical: 12,
  },
  itemRow: {
    flexDirection: 'row',
    gap: 10,
    padding: 10,
    borderRadius: radius.md,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  itemThumb: {
    width: 48,
    height: 48,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceMuted,
  },
  itemThumbPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemInfo: {
    flex: 1,
    justifyContent: 'space-between',
    gap: 4,
  },
  itemTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
    lineHeight: 18,
  },
  itemSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  qtyPill: {
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  qtyPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  variantText: {
    fontSize: 11,
    color: colors.textMuted,
    maxWidth: 110,
  },
  itemPrice: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primary,
    fontVariant: ['tabular-nums'],
  },
  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 12,
    marginTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  totalLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  totalValue: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    fontVariant: ['tabular-nums'],
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 14,
    marginTop: 14,
  },
  disabledBtn: {
    opacity: 0.5,
  },
  submitText: {
    color: colors.primaryText,
    fontSize: 15,
    fontWeight: '700',
  },
});
