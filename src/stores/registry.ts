import { Linking } from 'react-native';
import type { StoreId } from '../types/cart';
import { amazonAdapter } from './adapters/amazon';
import { gratisAdapter } from './adapters/gratis';
import { hepsiburadaAdapter } from './adapters/hepsiburada';
import { trendyolAdapter } from './adapters/trendyol';
import { watsonsAdapter } from './adapters/watsons';
import type { StoreAdapter, StoreMetadata } from './types';

export const STORE_ADAPTERS: Record<StoreId, StoreAdapter> = {
  trendyol: trendyolAdapter,
  hepsiburada: hepsiburadaAdapter,
  gratis: gratisAdapter,
  watsons: watsonsAdapter,
  amazon: amazonAdapter,
};

export const STORE_LIST: StoreMetadata[] = [
  trendyolAdapter.meta,
  hepsiburadaAdapter.meta,
  gratisAdapter.meta,
  watsonsAdapter.meta,
  amazonAdapter.meta,
];

export function getStoreAdapter(store: StoreId): StoreAdapter {
  return STORE_ADAPTERS[store];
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
