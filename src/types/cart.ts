export const BUILTIN_STORE_IDS = [
  'trendyol',
  'trendyolmilla',
  'hepsiburada',
  'gratis',
  'watsons',
  'amazon',
] as const;

export type BuiltinStoreId = (typeof BUILTIN_STORE_IDS)[number];

export type StoreId = string;

export type SyncReplaceMode = 'replace' | 'merge';

export interface CartItem {
  id: string;
  store: StoreId;
  productUrl: string;
  productId: string | null;
  merchantId?: string | null;
  merchantName?: string | null;
  currentMerchantId?: string | null;
  currentMerchantName?: string | null;
  allowDifferentMerchant?: boolean;
  listingId?: string | null;
  campaignId?: number | null;
  variantId?: string | null;
  variantLabel?: string | null;
  title: string;
  imageUrl?: string | null;
  priceText?: string | null;
  priceValue?: number | null;
  savedPriceValue?: number | null;
  savedPriceText?: string | null;
  inStock?: boolean | null;
  priceCheckedAt?: string | null;
  quantity: number;
  addedAt: string;
}

export type NewCartItemInput = Omit<CartItem, 'id' | 'addedAt'>;

export interface SavedCart {
  id: string;
  name: string;
  store: StoreId;
  emoji?: string;
  notes?: string;
  isPinned?: boolean;
  items: CartItem[];
  createdAt: string;
  updatedAt: string;
  lastSyncedAt?: string;
  lastPriceCheckedAt?: string | null;
}

export type PriceAlertIntervalHours = 6 | 12 | 24;

export type ThemeMode = 'system' | 'light' | 'dark';

export interface AppSettings {
  syncMode: SyncReplaceMode;
  autoOpenStoreApp: boolean;
  allowDifferentMerchant: boolean;
  priceDropAlertsEnabled: boolean;
  priceAlertIntervalHours: PriceAlertIntervalHours;
  favoriteStores: StoreId[];
  themeMode: ThemeMode;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  syncMode: 'replace',
  autoOpenStoreApp: false,
  allowDifferentMerchant: false,
  priceDropAlertsEnabled: false,
  priceAlertIntervalHours: 12,
  favoriteStores: [],
  themeMode: 'system',
};

export interface CartExportPayload {
  version: 1;
  exportedAt: string;
  carts: SavedCart[];
}

export const CART_EMOJI_OPTIONS = ['🛒', '👕', '🏠', '💻', '🎁', '⚡', '💄', '📚'] as const;
