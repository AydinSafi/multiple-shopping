import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { getStoreAdapter } from '../stores/registry';
import type { StoreId } from '../types/cart';

const STORE_FAVICON_URLS: Record<StoreId, string> = {
  trendyol: 'https://www.google.com/s2/favicons?domain=trendyol.com&sz=64',
  hepsiburada: 'https://www.google.com/s2/favicons?domain=hepsiburada.com&sz=64',
  gratis: 'https://www.google.com/s2/favicons?domain=gratis.com&sz=64',
  watsons: 'https://www.google.com/s2/favicons?domain=watsons.com.tr&sz=64',
  amazon: 'https://www.google.com/s2/favicons?domain=amazon.com.tr&sz=64',
};

interface StoreIconProps {
  store: StoreId;
  size?: number;
}

export function StoreIcon({ store, size = 24 }: StoreIconProps) {
  const { meta } = getStoreAdapter(store);
  const [failed, setFailed] = useState(false);
  const borderRadius = Math.round(size * 0.28);

  if (failed) {
    return (
      <View
        style={[
          styles.fallback,
          {
            width: size,
            height: size,
            borderRadius,
            backgroundColor: meta.brandColor,
          },
        ]}
      >
        <Text
          style={[
            styles.fallbackText,
            { fontSize: Math.max(10, Math.round(size * 0.46)) },
          ]}
        >
          {meta.shortName}
        </Text>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.wrapper,
        {
          width: size,
          height: size,
          borderRadius,
          backgroundColor: meta.brandBg,
        },
      ]}
    >
      <Image
        source={{ uri: STORE_FAVICON_URLS[store] }}
        style={{ width: size, height: size, borderRadius }}
        cachePolicy="memory-disk"
        contentFit="cover"
        onError={() => setFailed(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackText: {
    color: '#FFFFFF',
    fontWeight: '800',
  },
});
