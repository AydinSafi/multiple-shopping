import { useSyncExternalStore } from 'react';
import { Linking } from 'react-native';
import type { BuiltinStoreId, StoreId } from '../types/cart';
import { amazonAdapter } from './adapters/amazon';
import { createFallbackStoreAdapter, createGenericStoreAdapter } from './adapters/generic';
import { gratisAdapter } from './adapters/gratis';
import { hepsiburadaAdapter } from './adapters/hepsiburada';
import { trendyolAdapter, trendyolMillaAdapter } from './adapters/trendyol';
import { watsonsAdapter } from './adapters/watsons';
import {
  getDynamicStoreConfig,
  getDynamicStoreConfigs,
  subscribeRemoteConfig,
} from './remoteConfig';
import type { StoreAdapter, StoreMetadata } from './types';

export const BUILTIN_STORE_ADAPTERS: Record<BuiltinStoreId, StoreAdapter> = {
  trendyol: trendyolAdapter,
  trendyolmilla: trendyolMillaAdapter,
  hepsiburada: hepsiburadaAdapter,
  gratis: gratisAdapter,
  watsons: watsonsAdapter,
  amazon: amazonAdapter,
};

export const STORE_ADAPTERS: Record<string, StoreAdapter> = BUILTIN_STORE_ADAPTERS;

let cachedStoreList: StoreMetadata[] | null = null;
subscribeRemoteConfig(() => {
  cachedStoreList = null;
});

export function getStoreList(): StoreMetadata[] {
  if (!cachedStoreList) {
    const dynamicMetas = getDynamicStoreConfigs().map(
      (def) => createGenericStoreAdapter(def).meta
    );
    cachedStoreList = [
      trendyolAdapter.meta,
      trendyolMillaAdapter.meta,
      hepsiburadaAdapter.meta,
      gratisAdapter.meta,
      watsonsAdapter.meta,
      amazonAdapter.meta,
      ...dynamicMetas,
    ];
  }
  return cachedStoreList;
}

export const STORE_LIST: StoreMetadata[] = getStoreList();

export function useStoreList(): StoreMetadata[] {
  return useSyncExternalStore(subscribeRemoteConfig, getStoreList, getStoreList);
}

export function getStoreAdapter(store: StoreId): StoreAdapter {
  if (Object.prototype.hasOwnProperty.call(BUILTIN_STORE_ADAPTERS, store)) {
    return BUILTIN_STORE_ADAPTERS[store as BuiltinStoreId];
  }
  const dynamicDef = getDynamicStoreConfig(store);
  if (dynamicDef) {
    return createGenericStoreAdapter(dynamicDef);
  }
  return createFallbackStoreAdapter(store);
}

export async function openNativeStoreCart(
  store: StoreId
): Promise<{ opened: boolean; usedUrl: string }> {
  const adapter = getStoreAdapter(store);
  const deepLink = adapter.meta.appDeepLinkUrl;

  try {
    await Linking.openURL(deepLink);
    return { opened: true, usedUrl: deepLink };
  } catch {
    try {
      await Linking.openURL(adapter.meta.appSchemeUrl);
      return { opened: true, usedUrl: adapter.meta.appSchemeUrl };
    } catch {
      return { opened: false, usedUrl: deepLink };
    }
  }
}
