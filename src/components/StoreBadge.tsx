import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { getStoreAdapter } from '../stores/registry';
import type { StoreId } from '../types/cart';
import { getStoreThemeColors, radius } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { StoreIcon } from './StoreIcon';

interface StoreBadgeProps {
  store: StoreId;
  compact?: boolean;
}

export function StoreBadge({ store, compact = false }: StoreBadgeProps) {
  const { colors, isDark } = useTheme();
  const { meta } = getStoreAdapter(store);

  if (compact) {
    return <StoreIcon store={store} size={22} />;
  }

  const { brandColor, brandBg } = getStoreThemeColors(
    colors,
    store,
    meta.brandColor,
    meta.brandBg,
    isDark
  );

  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: brandBg, borderColor: brandColor + '33' },
      ]}
    >
      <StoreIcon store={store} size={16} />
      <Text style={[styles.label, { color: brandColor }]}>{meta.displayName}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    gap: 6,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
  },
});
