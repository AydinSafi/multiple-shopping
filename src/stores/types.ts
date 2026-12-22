import type { CartItem, StoreId } from '../types/cart';

export interface StoreMetadata {
  id: StoreId;
  displayName: string;
  shortName: string;
  brandColor: string;
  brandBg: string;
  homeUrl: string;
  loginUrl: string;
  cartUrl: string;
  appDeepLinkUrl: string;
  appSchemeUrl: string;
}

export interface ParsedProductUrl {
  store: StoreId;
  originalUrl: string;
  normalizedUrl: string;
  productId: string | null;
  merchantId: string | null;
  derivedTitle: string;
  isShortLink: boolean;
}

export interface ExtractedCartItem {
  productUrl: string;
  productId: string | null;
  merchantId?: string | null;
  merchantName?: string | null;
  allowDifferentMerchant?: boolean;
  listingId?: string | null;
  campaignId?: number | null;
  variantLabel?: string | null;
  title: string;
  imageUrl?: string | null;
  priceText?: string | null;
  priceValue?: number | null;
  quantity: number;
}

export type WebViewBridgeMessage =
  | {
      type: 'auth_status';
      loggedIn: boolean;
      url: string;
      challengeDetected?: boolean;
    }
  | {
      type: 'cart_items';
      items: ExtractedCartItem[];
      url: string;
    }
  | {
      type: 'product_info';
      item: ExtractedCartItem | null;
      url: string;
    }
  | {
      type: 'clear_cart_step';
      remainingCount: number;
      clickedRemove: boolean;
      done: boolean;
    }
  | {
      type: 'add_to_cart_result';
      success: boolean;
      needsVariantSelection?: boolean;
      challengeDetected?: boolean;
      addedAllQuantity?: boolean;
      message?: string;
      enrichedItem?: {
        imageUrl?: string;
        priceValue?: number;
        priceText?: string;
      };
    }
  | {
      type: 'fast_add_fallback';
      reason?: string;
    }
  | {
      type: 'error';
      action: string;
      message: string;
    };

export interface StoreAdapter {
  meta: StoreMetadata;
  isCartPageUrl(url: string): boolean;
  isProductPageUrl(url: string): boolean;
  isLoginOrAuthUrl(url: string): boolean;
  buildCheckAuthScript(): string;
  buildReadCartScript(): string;
  buildReadProductScript(): string;
  buildClearCartStepScript(): string;
  buildAddToCartScript(item: CartItem): string;
  buildFastAddToCartScript?(item: CartItem): string;
  buildCleanUiScript(): string;
}
