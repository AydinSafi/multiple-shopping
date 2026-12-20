import React, { useState } from 'react';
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
import { Ionicons } from '@expo/vector-icons';
import { CART_EMOJI_OPTIONS, type StoreId } from '../types/cart';
import { STORE_LIST } from '../stores/registry';
import { colors, radius } from '../theme/colors';

interface CreateCartModalProps {
  visible: boolean;
  initialStore?: StoreId;
  onClose: () => void;
  onSubmit: (data: { name: string; store: StoreId; emoji: string }) => Promise<void> | void;
}

export function CreateCartModal({
  visible,
  initialStore = 'trendyol',
  onClose,
  onSubmit,
}: CreateCartModalProps) {
  const [name, setName] = useState('');
  const [store, setStore] = useState<StoreId>(initialStore);
  const [emoji, setEmoji] = useState<string>(CART_EMOJI_OPTIONS[0]);
  const [submitting, setSubmitting] = useState(false);

  const handleClose = () => {
    setName('');
    setStore(initialStore);
    setEmoji(CART_EMOJI_OPTIONS[0]);
    onClose();
  };

  const handleSave = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onSubmit({
        name: name.trim() || `${store === 'trendyol' ? 'Trendyol' : 'Hepsiburada'} Sepeti`,
        store,
        emoji,
      });
      handleClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.overlay}
      >
        <Pressable style={styles.backdrop} onPress={handleClose} />
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Yeni Sepet Oluştur</Text>
            <Pressable onPress={handleClose} hitSlop={10}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </Pressable>
          </View>

          <Text style={styles.label}>Sepet Adı</Text>
          <TextInput
            value={name}
            onChangeText={setName}
            placeholder="Örn: Kışlık Giyim, Ev İhtiyaçları..."
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={handleSave}
          />

          <Text style={styles.label}>Mağaza</Text>
          <View style={styles.storeRow}>
            {STORE_LIST.map((item) => {
              const selected = store === item.id;
              return (
                <Pressable
                  key={item.id}
                  style={[
                    styles.storeOption,
                    selected && {
                      borderColor: item.brandColor,
                      backgroundColor: item.brandBg,
                    },
                  ]}
                  onPress={() => setStore(item.id)}
                >
                  <View style={[styles.storeDot, { backgroundColor: item.brandColor }]} />
                  <Text
                    style={[
                      styles.storeOptionText,
                      selected && { color: item.brandColor, fontWeight: '700' },
                    ]}
                  >
                    {item.displayName}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.label}>Simge</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.emojiScroll}>
            {CART_EMOJI_OPTIONS.map((opt) => {
              const selected = emoji === opt;
              return (
                <Pressable
                  key={opt}
                  style={[styles.emojiOption, selected && styles.emojiSelected]}
                  onPress={() => setEmoji(opt)}
                >
                  <Text style={styles.emojiText}>{opt}</Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <Pressable
            style={[styles.submitBtn, submitting && styles.disabledBtn]}
            onPress={handleSave}
            disabled={submitting}
          >
            <Text style={styles.submitText}>{submitting ? 'Oluşturuluyor...' : 'Sepet Oluştur'}</Text>
          </Pressable>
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
    paddingBottom: 32,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.text,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: 8,
    marginTop: 12,
  },
  input: {
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: colors.text,
  },
  storeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  storeOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingVertical: 12,
    backgroundColor: colors.surface,
  },
  storeDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  storeOptionText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  emojiScroll: {
    marginBottom: 20,
  },
  emojiOption: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
    marginRight: 8,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  emojiSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.surfaceMuted,
  },
  emojiText: {
    fontSize: 22,
  },
  submitBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  disabledBtn: {
    opacity: 0.6,
  },
  submitText: {
    color: colors.primaryText,
    fontSize: 15,
    fontWeight: '700',
  },
});
