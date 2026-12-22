import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useCarts } from '../context/CartsContext';
import { getStoreAdapter, useStoreList } from '../stores/registry';
import { fetchProductMetadata, parseProductUrl } from '../stores/urlParser';
import type { ExtractedCartItem, ParsedProductUrl } from '../stores/types';
import { radius, type ThemeColors } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { decodeSharedCartInput, extractSharedCartToken } from '../utils/cartShareCodec';
import { StoreBadge } from './StoreBadge';

interface AddLinkModalProps {
  visible: boolean;
  initialUrl?: string | null;
  lockedCartId?: string;
  onClose: () => void;
}

export function AddLinkModal({ visible, initialUrl, lockedCartId, onClose }: AddLinkModalProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const storeList = useStoreList();
  const { carts, settings, addItemToCart, createCart, setPendingSharedCart } = useCarts();
  const [rawInput, setRawInput] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [allowDifferentMerchant, setAllowDifferentMerchant] = useState(
    settings.allowDifferentMerchant
  );
  const [selectedCartId, setSelectedCartId] = useState<string>('__new__');
  const [newCartName, setNewCartName] = useState('');
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [saving, setSaving] = useState(false);
  const [meta, setMeta] = useState<Partial<ExtractedCartItem>>({});
  const userTypedRef = useRef(false);

  const decodedSharedCart = useMemo(
    () => (lockedCartId ? null : decodeSharedCartInput(rawInput)),
    [rawInput, lockedCartId]
  );

  const parsed: ParsedProductUrl | null = useMemo(
    () => (decodedSharedCart ? null : parseProductUrl(rawInput)),
    [rawInput, storeList, decodedSharedCart]
  );

  const supportedStoreNames = useMemo(
    () => storeList.map((s) => s.displayName).join(', '),
    [storeList]
  );

  const compatibleCarts = useMemo(() => {
    if (!parsed) return [];
    return carts.filter((c) => c.store === parsed.store);
  }, [carts, parsed]);

  useEffect(() => {
    if (visible) {
      userTypedRef.current = false;
      setAllowDifferentMerchant(settings.allowDifferentMerchant);
      if (initialUrl) {
        setRawInput(initialUrl);
      }
    }
    if (!visible) {
      userTypedRef.current = false;
      setRawInput('');
      setQuantity(1);
      setAllowDifferentMerchant(settings.allowDifferentMerchant);
      setNewCartName('');
      setMeta({});
      setLoadingMeta(false);
      setSaving(false);
    }
  }, [visible, initialUrl, settings.allowDifferentMerchant]);

  useEffect(() => {
    if (!visible || initialUrl) return;
    let active = true;
    void (async () => {
      try {
        const text = await Clipboard.getStringAsync();
        if (!active || userTypedRef.current || !text) return;
        const trimmed = text.trim();
        if (!trimmed) return;
        const hasProductUrl = Boolean(parseProductUrl(trimmed));
        const hasSharedCart = !lockedCartId && Boolean(extractSharedCartToken(trimmed));
        if (hasProductUrl || hasSharedCart) {
          setRawInput((prev) => (prev.length === 0 ? text : prev));
        }
      } catch {
        // Fail silently if clipboard read fails
      }
    })();
    return () => {
      active = false;
    };
  }, [visible, initialUrl, lockedCartId]);

  useEffect(() => {
    if (!parsed) {
      setMeta({});
      return;
    }
    if (lockedCartId) {
      setSelectedCartId(lockedCartId);
    } else if (compatibleCarts.length > 0 && !compatibleCarts.some((c) => c.id === selectedCartId)) {
      setSelectedCartId(compatibleCarts[0].id);
    } else if (compatibleCarts.length === 0) {
      setSelectedCartId('__new__');
    }
  }, [parsed?.store, lockedCartId, compatibleCarts.length]);

  useEffect(() => {
    setMeta({});
    if (!visible || !parsed) return;
    let active = true;
    setLoadingMeta(true);
    fetchProductMetadata(parsed)
      .then((fetched) => {
        if (active) setMeta(fetched);
      })
      .finally(() => {
        if (active) setLoadingMeta(false);
      });
    return () => {
      active = false;
    };
  }, [visible, parsed?.originalUrl]);

  const handlePaste = async () => {
    const text = await Clipboard.getStringAsync();
    if (text) setRawInput(text);
  };

  const isResolvingShortLink = Boolean(parsed?.isShortLink && loadingMeta);

  const handleSave = async () => {
    if (!parsed || saving || isResolvingShortLink) return;
    setSaving(true);
    try {
      const storeLabel = getStoreAdapter(parsed.store).meta.displayName;
      const targetCart = lockedCartId ? carts.find((c) => c.id === lockedCartId) : null;
      if (targetCart && targetCart.store !== parsed.store) {
        Alert.alert(
          'Farklı Mağaza',
          `Bu link ${storeLabel} ürünü. Lütfen aynı mağazaya ait bir sepet seçin.`
        );
        return;
      }

      const itemPayload = {
        store: parsed.store,
        productUrl: meta.productUrl ?? parsed.normalizedUrl,
        productId: meta.productId ?? parsed.productId,
        merchantId: meta.merchantId ?? parsed.merchantId,
        merchantName: meta.merchantName ?? null,
        allowDifferentMerchant,
        title: meta.title || parsed.derivedTitle,
        imageUrl: meta.imageUrl ?? null,
        priceText: meta.priceText ?? null,
        priceValue: meta.priceValue ?? null,
        quantity,
      };

      if (lockedCartId) {
        await addItemToCart(lockedCartId, itemPayload);
      } else if (selectedCartId === '__new__') {
        const defaultName = `${storeLabel} Sepeti`;
        await createCart({
          name: newCartName.trim() || defaultName,
          store: parsed.store,
          items: [itemPayload],
        });
      } else {
        await addItemToCart(selectedCartId, itemPayload);
      }
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const displayTitle = meta.title || parsed?.derivedTitle || '';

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
            <Text style={styles.title}>
              {initialUrl ? 'Paylaşılan Ürünü Kaydet' : 'Link ile Ürün Ekle'}
            </Text>
            <Pressable onPress={onClose} hitSlop={10}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <View style={styles.inputHeader}>
              <Text style={styles.label}>Ürün Linki veya Paylaşım Metni</Text>
              <Pressable style={styles.pasteBtn} onPress={handlePaste}>
                <Ionicons name="clipboard-outline" size={14} color={colors.primary} />
                <Text style={styles.pasteBtnText}>Panodan Yapıştır</Text>
              </Pressable>
            </View>
            <TextInput
              value={rawInput}
              onChangeText={(text) => {
                userTypedRef.current = true;
                setRawInput(text);
              }}
              placeholder={`${supportedStoreNames} ürün linki...`}
              placeholderTextColor={colors.textMuted}
              style={styles.input}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
            />

            {decodedSharedCart ? (
              <View style={styles.sharedCartBanner}>
                <View style={styles.sharedCartBannerHeader}>
                  <Text style={styles.sharedCartBannerEmoji}>
                    {decodedSharedCart.emoji ?? '🛒'}
                  </Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sharedCartBannerTitle} numberOfLines={1}>
                      {decodedSharedCart.name}
                    </Text>
                    <Text style={styles.sharedCartBannerSub}>
                      Paylaşılan sepet algılandı • {decodedSharedCart.items.length} ürün
                    </Text>
                  </View>
                  <StoreBadge store={decodedSharedCart.store} compact />
                </View>
                <Pressable
                  style={styles.sharedCartImportBtn}
                  onPress={() => {
                    setPendingSharedCart(decodedSharedCart);
                    onClose();
                  }}
                >
                  <Ionicons name="download-outline" size={16} color={colors.primaryText} />
                  <Text style={styles.sharedCartImportBtnText}>Paylaşılan Sepeti İçe Aktar</Text>
                </Pressable>
              </View>
            ) : rawInput.trim().length > 0 && !parsed ? (
              <View style={styles.warnBox}>
                <Ionicons name="alert-circle-outline" size={16} color={colors.warning} />
                <Text style={styles.warnText}>
                  Desteklenen bir mağaza ürün linki veya sepet paylaşım kodu algılanamadı.
                  Desteklenen mağazalar: {supportedStoreNames}.
                </Text>
              </View>
            ) : null}

            {parsed ? (
              <View style={styles.previewCard}>
                {meta.imageUrl ? (
                  <Image
                    source={{ uri: meta.imageUrl }}
                    style={styles.previewImage}
                    cachePolicy="memory-disk"
                    contentFit="cover"
                    transition={150}
                  />
                ) : (
                  <View style={[styles.previewImage, styles.previewPlaceholder]}>
                    <Ionicons name="bag-outline" size={22} color={colors.textMuted} />
                  </View>
                )}
                <View style={styles.previewBody}>
                  <StoreBadge store={parsed.store} compact />
                  <Text style={styles.previewTitle} numberOfLines={2}>
                    {displayTitle}
                  </Text>
                  {loadingMeta ? (
                    <View style={styles.loadingRow}>
                      <ActivityIndicator size="small" color={colors.textMuted} />
                      <Text style={styles.metaHint}>Ürün bilgisi alınıyor...</Text>
                    </View>
                  ) : meta.priceText ? (
                    <Text style={styles.previewPrice}>{meta.priceText}</Text>
                  ) : (
                    <Text style={styles.metaHint}>
                      Fiyat alınamadı (sepete eklerken mağazadan güncel fiyat kullanılır)
                    </Text>
                  )}
                </View>
              </View>
            ) : null}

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

            <View style={styles.merchantToggleRow}>
              <Text style={styles.label}>Farklı satıcı olabilir</Text>
              <Switch
                value={allowDifferentMerchant}
                onValueChange={setAllowDifferentMerchant}
                trackColor={{ false: colors.border, true: colors.primary }}
              />
            </View>

            {parsed && !lockedCartId ? (
              <View style={styles.cartPicker}>
                <Text style={styles.label}>Hangi Sepete Eklensin?</Text>
                {compatibleCarts.map((cart) => {
                  const selected = selectedCartId === cart.id;
                  return (
                    <Pressable
                      key={cart.id}
                      style={[styles.cartOption, selected && styles.cartOptionSelected]}
                      onPress={() => setSelectedCartId(cart.id)}
                    >
                      <Text style={styles.cartEmoji}>{cart.emoji ?? '🛒'}</Text>
                      <Text style={styles.cartOptionName} numberOfLines={1}>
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
                  style={[styles.cartOption, selectedCartId === '__new__' && styles.cartOptionSelected]}
                  onPress={() => setSelectedCartId('__new__')}
                >
                  <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
                  <Text style={styles.cartOptionName}>Yeni sepet oluştur</Text>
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
                    placeholder="Yeni sepet adı (opsiyonel)"
                    placeholderTextColor={colors.textMuted}
                    style={[styles.input, { marginTop: 8 }]}
                  />
                ) : null}
              </View>
            ) : null}

            <Pressable
              style={[
                styles.submitBtn,
                (!parsed || saving || isResolvingShortLink) && styles.disabledBtn,
              ]}
              onPress={handleSave}
              disabled={!parsed || saving || isResolvingShortLink}
            >
              <Text style={styles.submitText}>
                {saving
                  ? 'Ekleniyor...'
                  : isResolvingShortLink
                    ? 'Kısa Link Çözümleniyor...'
                    : 'Sepete Kaydet'}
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
    maxHeight: '88%',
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
    marginBottom: 14,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  inputHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  pasteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
  },
  pasteBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primary,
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
    minHeight: 46,
  },
  warnBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.warningSoft,
    padding: 10,
    borderRadius: radius.sm,
    marginTop: 10,
  },
  warnText: {
    flex: 1,
    fontSize: 12,
    color: colors.warning,
  },
  sharedCartBanner: {
    marginTop: 12,
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.primary,
    gap: 10,
  },
  sharedCartBannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sharedCartBannerEmoji: {
    fontSize: 22,
  },
  sharedCartBannerTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
  sharedCartBannerSub: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  sharedCartImportBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingVertical: 10,
    borderRadius: radius.sm,
  },
  sharedCartImportBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.primaryText,
  },
  previewCard: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 14,
    padding: 10,
    backgroundColor: colors.background,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  previewImage: {
    width: 64,
    height: 64,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceMuted,
  },
  previewPlaceholder: {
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
  previewPrice: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
  },
  loadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  metaHint: {
    fontSize: 11,
    color: colors.textMuted,
  },
  qtyRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 16,
    marginBottom: 10,
  },
  merchantToggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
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
  cartPicker: {
    marginTop: 8,
    marginBottom: 16,
    gap: 8,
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
  cartOptionName: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  cartCount: {
    fontSize: 12,
    color: colors.textMuted,
  },
  submitBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 10,
  },
  disabledBtn: {
    opacity: 0.45,
  },
  submitText: {
    color: colors.primaryText,
    fontSize: 15,
    fontWeight: '700',
  },
});
