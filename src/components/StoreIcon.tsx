import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { getStoreAdapter } from '../stores/registry';
import type { StoreId } from '../types/cart';

function getFaviconUrl(homeUrl: string): string | null {
  try {
    const hostname = new URL(homeUrl).hostname.toLowerCase().replace(/^www\./, '');
    if (!hostname || hostname === 'example.com') return null;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(hostname)}&sz=64`;
  } catch {
    return null;
  }
}

interface StoreIconProps {
  store: StoreId;
  size?: number;
}

export function StoreIcon({ store, size = 24 }: StoreIconProps) {
  const { meta } = getStoreAdapter(store);
  const faviconUrl = getFaviconUrl(meta.homeUrl);
  const [failed, setFailed] = useState(false);
  const borderRadius = Math.round(size * 0.28);

  useEffect(() => {
    setFailed(false);
  }, [store, faviconUrl]);

  if (failed || !faviconUrl) {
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
        source={{ uri: faviconUrl }}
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
