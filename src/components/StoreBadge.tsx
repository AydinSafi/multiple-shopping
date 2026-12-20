import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { getStoreAdapter } from '../stores/registry';
import type { StoreId } from '../types/cart';
import { radius } from '../theme/colors';

interface StoreBadgeProps {
  store: StoreId;
  compact?: boolean;
}

export function StoreBadge({ store, compact = false }: StoreBadgeProps) {
  const { meta } = getStoreAdapter(store);
  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: meta.brandBg, borderColor: meta.brandColor + '33' },
        compact && styles.compact,
      ]}
    >
      <View style={[styles.dot, { backgroundColor: meta.brandColor }]} />
      <Text style={[styles.label, { color: meta.brandColor }, compact && styles.compactLabel]}>
        {compact ? meta.shortName : meta.displayName}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
    gap: 6,
  },
  compact: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    gap: 4,
  },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
  },
  compactLabel: {
    fontSize: 11,
  },
});
