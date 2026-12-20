import React, { useMemo } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useCarts } from '../context/CartsContext';
import { getStoreAdapter } from '../stores/registry';
import type { StoreId } from '../types/cart';
import { colors, radius } from '../theme/colors';
import {
  formatCurrencyTRY,
  getCartEstimatedTotal,
  getCartTotalQuantity,
} from '../utils/format';
import { StoreBadge } from './StoreBadge';

interface CartSwitcherModalProps {
  visible: boolean;
  store: StoreId;
  onClose: () => void;
  onSelectCartToSync: (cartId: string) => void;
  onOpenCartDetail: (cartId: string) => void;
  onOpenNativeApp: () => void;
}

export function CartSwitcherModal({
  visible,
  store,
  onClose,
  onSelectCartToSync,
  onOpenCartDetail,
  onOpenNativeApp,
}: CartSwitcherModalProps) {
  const { carts } = useCarts();
  const adapter = getStoreAdapter(store);

  const storeCarts = useMemo(
    () => carts.filter((cart) => cart.store === store),
    [carts, store]
  );

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Text style={styles.title}>Sepet Değiştir</Text>
              <StoreBadge store={store} compact />
            </View>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} style={styles.list}>
            {storeCarts.length === 0 ? (
              <View style={styles.emptyBox}>
                <Ionicons name="cart-outline" size={32} color={colors.textMuted} />
                <Text style={styles.emptyTitle}>
                  Bu mağazada henüz kayıtlı sepet yok
                </Text>
                <Text style={styles.emptySub}>
                  Tarayıcıdaki "Sepeti Kaydet" butonuyla mevcut sepetinizi kaydedebilirsiniz.
                </Text>
              </View>
            ) : (
              storeCarts.map((cart) => {
                const totalQty = getCartTotalQuantity(cart.items);
                const { total, pricedItemCount } = getCartEstimatedTotal(cart.items);
                const isEmpty = cart.items.length === 0;

                return (
                  <Pressable
                    key={cart.id}
                    style={({ pressed }) => [styles.cartRow, pressed && styles.cartRowPressed]}
                    onPress={() => onOpenCartDetail(cart.id)}
                  >
                    <Text style={styles.emoji}>{cart.emoji ?? '🛒'}</Text>
                    <View style={styles.cartBody}>
                      <Text style={styles.cartName} numberOfLines={1}>
                        {cart.name}
                      </Text>
                      <Text style={styles.cartMeta}>
                        {cart.items.length} çeşit • {totalQty} adet
                        {pricedItemCount > 0 ? ` • ${formatCurrencyTRY(total)}` : ''}
                      </Text>
                      {isEmpty ? (
                        <Text style={styles.emptyHint}>Boş sepet (ürün ekleyin)</Text>
                      ) : null}
                    </View>
                    <Pressable
                      style={[
                        styles.switchBtn,
                        { backgroundColor: adapter.meta.brandColor },
                        isEmpty && styles.switchBtnDisabled,
                      ]}
                      disabled={isEmpty}
                      onPress={(e) => {
                        e.stopPropagation();
                        onSelectCartToSync(cart.id);
                      }}
                    >
                      <Text style={styles.switchBtnText}>Sepete Geç</Text>
                    </Pressable>
                  </Pressable>
                );
              })
            )}
          </ScrollView>

          <View style={styles.footer}>
            <Pressable style={styles.nativeAppBtn} onPress={onOpenNativeApp}>
              <Ionicons name="open-outline" size={18} color={adapter.meta.brandColor} />
              <Text style={[styles.nativeAppText, { color: adapter.meta.brandColor }]}>
                {adapter.meta.displayName} Uygulamasında Aç
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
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
    paddingBottom: 28,
    maxHeight: '78%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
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
  list: {
    marginBottom: 12,
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 16,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  cartRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    marginBottom: 8,
  },
  cartRowPressed: {
    opacity: 0.88,
  },
  emoji: {
    fontSize: 22,
  },
  cartBody: {
    flex: 1,
    gap: 2,
  },
  cartName: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  cartMeta: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  emptyHint: {
    fontSize: 11,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
  switchBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
  },
  switchBtnDisabled: {
    opacity: 0.35,
  },
  switchBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: colors.surfaceMuted,
    paddingTop: 12,
  },
  nativeAppBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceMuted,
  },
  nativeAppText: {
    fontSize: 14,
    fontWeight: '700',
  },
});
