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
import { Ionicons } from '@expo/vector-icons';
import { useCarts } from '../context/CartsContext';
import { getStoreAdapter } from '../stores/registry';
import type { ExtractedCartItem } from '../stores/types';
import type { StoreId } from '../types/cart';
import { colors, radius } from '../theme/colors';
import { StoreBadge } from './StoreBadge';

interface PickCartModalProps {
  visible: boolean;
  store: StoreId;
  item: ExtractedCartItem | null;
  onClose: () => void;
  onSaved: (cartId: string, cartName: string) => void;
}

export function PickCartModal({
  visible,
  store,
  item,
  onClose,
  onSaved,
}: PickCartModalProps) {
  const { carts, addItemToCart, createCart } = useCarts();
  const [selectedCartId, setSelectedCartId] = useState<string>('__new__');
  const [newCartName, setNewCartName] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [saving, setSaving] = useState(false);

  const adapter = getStoreAdapter(store);
  const storeCarts = useMemo(
    () => carts.filter((cart) => cart.store === store),
    [carts, store]
  );

  useEffect(() => {
    if (!visible) return;
    setQuantity(Math.max(1, item?.quantity ?? 1));
    setNewCartName('');
    setSaving(false);
    if (storeCarts.length > 0) {
      setSelectedCartId(storeCarts[0].id);
    } else {
      setSelectedCartId('__new__');
    }
  }, [visible, store, item?.productUrl, storeCarts.length]);

  const handleSave = async () => {
    if (!item || saving) return;
    setSaving(true);
    try {
      const payload = {
        store,
        productUrl: item.productUrl,
        productId: item.productId,
        merchantId: item.merchantId ?? null,
        listingId: item.listingId ?? null,
        campaignId: item.campaignId ?? null,
        variantLabel: item.variantLabel ?? null,
        title: item.title,
        imageUrl: item.imageUrl ?? null,
        priceText: item.priceText ?? null,
        priceValue: item.priceValue ?? null,
        quantity,
      };

      if (selectedCartId === '__new__') {
        const defaultName = `${adapter.meta.displayName} Sepeti`;
        const created = await createCart({
          name: newCartName.trim() || defaultName,
          store,
          items: [payload],
        });
        onClose();
        onSaved(created.id, created.name);
      } else {
        const target = storeCarts.find((c) => c.id === selectedCartId);
        await addItemToCart(selectedCartId, payload);
        onClose();
        onSaved(selectedCartId, target?.name ?? adapter.meta.displayName);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}
      >
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Ürünü Sepete Kaydet</Text>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </Pressable>
          </View>

          {item ? (
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <View style={styles.previewCard}>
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
                    <Ionicons name="bag-outline" size={22} color={colors.textMuted} />
                  </View>
                )}
                <View style={styles.previewBody}>
                  <StoreBadge store={store} compact />
                  <Text style={styles.previewTitle} numberOfLines={2}>
                    {item.title}
                  </Text>
                  <View style={styles.previewMeta}>
                    {item.variantLabel ? (
                      <Text style={styles.variantPill}>{item.variantLabel}</Text>
                    ) : null}
                    {item.priceText ? (
                      <Text style={styles.priceText}>{item.priceText}</Text>
                    ) : null}
                  </View>
                </View>
              </View>

              <View style={styles.qtyRow}>
                <Text style={styles.label}>Adet</Text>
                <View style={styles.stepper}>
                  <Pressable
                    style={styles.stepBtn}
                    onPress={() => setQuantity((q) => Math.max(1, q - 1))}
                  >
                    <Ionicons name="remove" size={18} color={colors.text} />
                  </Pressable>
                  <Text style={styles.qtyValue}>{quantity}</Text>
                  <Pressable
                    style={styles.stepBtn}
                    onPress={() => setQuantity((q) => Math.min(20, q + 1))}
                  >
                    <Ionicons name="add" size={18} color={colors.text} />
                  </Pressable>
                </View>
              </View>

              <Text style={styles.label}>Hangi Sepete Eklensin?</Text>
              <View style={styles.cartList}>
                {storeCarts.map((cart) => {
                  const selected = selectedCartId === cart.id;
                  return (
                    <Pressable
                      key={cart.id}
                      style={[styles.cartOption, selected && styles.cartOptionSelected]}
                      onPress={() => setSelectedCartId(cart.id)}
                    >
                      <Text style={styles.cartEmoji}>{cart.emoji ?? '🛒'}</Text>
                      <Text style={styles.cartName} numberOfLines={1}>
                        {cart.name}
                      </Text>
                      <Text style={styles.cartCount}>{cart.items.length} ürün</Text>
                      <Ionicons
                        name={selected ? 'radio-button-on' : 'radio-button-off'}
                        size={20}
                        color={selected ? colors.primary : colors.textMuted}
                      />
                    </Pressable>
                  );
                })}

                <Pressable
                  style={[
                    styles.cartOption,
                    selectedCartId === '__new__' && styles.cartOptionSelected,
                  ]}
                  onPress={() => setSelectedCartId('__new__')}
                >
                  <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
                  <Text style={styles.cartName}>Yeni sepet oluştur</Text>
                  <Ionicons
                    name={selectedCartId === '__new__' ? 'radio-button-on' : 'radio-button-off'}
                    size={20}
                    color={selectedCartId === '__new__' ? colors.primary : colors.textMuted}
                  />
                </Pressable>

                {selectedCartId === '__new__' ? (
                  <TextInput
                    value={newCartName}
                    onChangeText={setNewCartName}
                    placeholder="Örn: Kışlık Giyim, Ev İhtiyaçları..."
                    placeholderTextColor={colors.textMuted}
                    style={styles.input}
                  />
                ) : null}
              </View>

              <Pressable
                style={[styles.submitBtn, { backgroundColor: adapter.meta.brandColor }, saving && styles.disabledBtn]}
                onPress={handleSave}
                disabled={saving}
              >
                <Text style={styles.submitText}>
                  {saving ? 'Kaydediliyor...' : 'Sepete Kaydet'}
                </Text>
              </Pressable>
            </ScrollView>
          ) : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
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
    padding: 20,
    paddingBottom: 30,
    maxHeight: '86%',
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
  previewCard: {
    flexDirection: 'row',
    gap: 12,
    padding: 10,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  thumb: {
    width: 64,
    height: 64,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceMuted,
  },
  thumbPlaceholder: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewBody: {
    flex: 1,
    gap: 4,
  },
  previewTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  previewMeta: {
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
    paddingVertical: 1,
    borderRadius: 4,
  },
  priceText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
  },
  qtyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 14,
    marginBottom: 10,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: 6,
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
    width: 34,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyValue: {
    minWidth: 26,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  cartList: {
    gap: 8,
    marginBottom: 14,
  },
  cartOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  cartOptionSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceMuted,
  },
  cartEmoji: {
    fontSize: 18,
  },
  cartName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  cartCount: {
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
  },
  submitBtn: {
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  disabledBtn: {
    opacity: 0.5,
  },
  submitText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
});
