import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { getStoreAdapter } from '../stores/registry';
import type { StoreId } from '../types/cart';
import { radius } from '../theme/colors';
import { StoreIcon } from './StoreIcon';

interface StoreBadgeProps {
  store: StoreId;
  compact?: boolean;
}

export function StoreBadge({ store, compact = false }: StoreBadgeProps) {
  const { meta } = getStoreAdapter(store);

  if (compact) {
    return <StoreIcon store={store} size={22} />;
  }

  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: meta.brandBg, borderColor: meta.brandColor + '33' },
      ]}
    >
      <StoreIcon store={store} size={16} />
      <Text style={[styles.label, { color: meta.brandColor }]}>{meta.displayName}</Text>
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
