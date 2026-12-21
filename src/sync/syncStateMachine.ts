import type { CartItem, SyncReplaceMode } from '../types/cart';

export type SyncPhase =
  | 'idle'
  | 'checking_auth'
  | 'awaiting_user_login'
  | 'awaiting_user_action'
  | 'clearing_cart'
  | 'adding_items'
  | 'verifying_cart'
  | 'completed'
  | 'error';

export type SyncItemStatus = 'pending' | 'adding' | 'added' | 'skipped' | 'failed';

export interface SyncState {
  phase: SyncPhase;
  mode: SyncReplaceMode;
  items: CartItem[];
  itemStatuses: Record<string, SyncItemStatus>;
  itemMessages: Record<string, string>;
  currentItemIndex: number;
  currentQuantityProgress: number;
  clearAttempts: number;
  remainingInCart: number | null;
  statusMessage: string;
  resumeTargetPhase: 'checking_auth' | 'clearing_cart' | 'adding_items';
  errorMessage: string | null;
  /** Monotonically increments whenever the WebView should perform the next action. */
  actionSeq: number;
}

export const MAX_CLEAR_ATTEMPTS = 30;

export type SyncAction =
  | { type: 'START_SYNC'; items: CartItem[]; mode: SyncReplaceMode }
  | {
      type: 'AUTH_RESULT';
      loggedIn: boolean;
      challengeDetected?: boolean;
      message?: string;
    }
  | {
      type: 'CLEAR_STEP_RESULT';
      remainingCount: number;
      clickedRemove: boolean;
      done: boolean;
    }
  | {
      type: 'ADD_ITEM_RESULT';
      success: boolean;
      needsVariantSelection?: boolean;
      challengeDetected?: boolean;
      addedAllQuantity?: boolean;
      message?: string;
    }
  | { type: 'USER_RESUMED' }
  | { type: 'SKIP_CURRENT_ITEM' }
  | { type: 'VERIFICATION_LOADED' }
  | { type: 'SYNC_ERROR'; message: string };

export function createInitialSyncState(): SyncState {
  return {
    phase: 'idle',
    mode: 'replace',
    items: [],
    itemStatuses: {},
    itemMessages: {},
    currentItemIndex: 0,
    currentQuantityProgress: 0,
    clearAttempts: 0,
    remainingInCart: null,
    statusMessage: 'Hazırlanıyor...',
    resumeTargetPhase: 'checking_auth',
    errorMessage: null,
    actionSeq: 0,
  };
}

function buildInitialStatuses(items: CartItem[]): Record<string, SyncItemStatus> {
  const map: Record<string, SyncItemStatus> = {};
  for (const item of items) {
    map[item.id] = 'pending';
  }
  return map;
}

function transitionToAddingOrVerify(state: SyncState, nextIndex: number): SyncState {
  if (nextIndex >= state.items.length) {
    return {
      ...state,
      phase: 'verifying_cart',
      currentItemIndex: state.items.length,
      currentQuantityProgress: 0,
      statusMessage: 'Sepet kontrol ediliyor...',
      actionSeq: state.actionSeq + 1,
    };
  }

  const nextItem = state.items[nextIndex];
  const itemStatuses: Record<string, SyncItemStatus> = {
    ...state.itemStatuses,
    [nextItem.id]: 'adding',
  };

  return {
    ...state,
    phase: 'adding_items',
    itemStatuses,
    currentItemIndex: nextIndex,
    currentQuantityProgress: 0,
    statusMessage: `Ürün ekleniyor (${nextIndex + 1}/${state.items.length}): ${nextItem.title}`,
    actionSeq: state.actionSeq + 1,
  };
}

export function getSyncSummary(state: SyncState): {
  added: number;
  skipped: number;
  failed: number;
  total: number;
} {
  let added = 0;
  let skipped = 0;
  let failed = 0;
  for (const item of state.items) {
    const status = state.itemStatuses[item.id];
    if (status === 'added') added += 1;
    else if (status === 'skipped') skipped += 1;
    else if (status === 'failed') failed += 1;
  }
  return { added, skipped, failed, total: state.items.length };
}

export function syncReducer(state: SyncState, action: SyncAction): SyncState {
  switch (action.type) {
    case 'START_SYNC': {
      const items = action.items;
      return {
        ...createInitialSyncState(),
        phase: 'checking_auth',
        mode: action.mode,
        items,
        itemStatuses: buildInitialStatuses(items),
        statusMessage: 'Oturum durumu kontrol ediliyor...',
        resumeTargetPhase: 'checking_auth',
        actionSeq: state.actionSeq + 1,
      };
    }

    case 'AUTH_RESULT': {
      const canHandleAuth =
        state.phase === 'checking_auth' ||
        ((state.phase === 'clearing_cart' || state.phase === 'adding_items') &&
          (!action.loggedIn || action.challengeDetected));
      if (!canHandleAuth) return state;

      const resumeTarget =
        state.phase === 'clearing_cart' || state.phase === 'adding_items'
          ? state.phase
          : 'checking_auth';

      if (action.challengeDetected) {
        return {
          ...state,
          phase: 'awaiting_user_action',
          resumeTargetPhase: resumeTarget,
          statusMessage:
            action.message ??
            'Güvenlik doğrulaması algılandı. Lütfen ekrandaki doğrulamayı tamamlayın ve "Devam Et"e basın.',
        };
      }

      if (!action.loggedIn) {
        return {
          ...state,
          phase: 'awaiting_user_login',
          resumeTargetPhase: resumeTarget,
          statusMessage:
            action.message ??
            'Sepetinizi mağaza hesabınızla senkronize etmek için lütfen giriş yapın, ardından "Devam Et"e basın.',
        };
      }

      if (state.mode === 'replace') {
        return {
          ...state,
          phase: 'clearing_cart',
          clearAttempts: 0,
          remainingInCart: null,
          statusMessage: 'Mevcut sepet temizleniyor...',
          actionSeq: state.actionSeq + 1,
        };
      }

      return transitionToAddingOrVerify(state, 0);
    }

    case 'CLEAR_STEP_RESULT': {
      if (state.phase !== 'clearing_cart') return state;
      const attempts = state.clearAttempts + 1;

      if (action.done || action.remainingCount <= 0 || !action.clickedRemove || attempts >= MAX_CLEAR_ATTEMPTS) {
        const nextState = transitionToAddingOrVerify(
          {
            ...state,
            clearAttempts: attempts,
            remainingInCart: action.remainingCount,
          },
          0
        );
        if (attempts >= MAX_CLEAR_ATTEMPTS && !action.done && action.remainingCount > 0) {
          return {
            ...nextState,
            statusMessage:
              'Sepet temizleme üst sınırına ulaşıldı; kayıtlı ürünler eklenmeye devam ediyor...',
          };
        }
        return nextState;
      }

      return {
        ...state,
        clearAttempts: attempts,
        remainingInCart: action.remainingCount,
        statusMessage: `Mevcut sepet temizleniyor (kalan: ${action.remainingCount})...`,
        actionSeq: state.actionSeq + 1,
      };
    }

    case 'ADD_ITEM_RESULT': {
      if (state.phase !== 'adding_items') return state;
      const currentItem = state.items[state.currentItemIndex];
      if (!currentItem) {
        return transitionToAddingOrVerify(state, state.items.length);
      }

      if (action.challengeDetected) {
        return {
          ...state,
          phase: 'awaiting_user_action',
          resumeTargetPhase: 'adding_items',
          statusMessage:
            action.message ??
            'Güvenlik doğrulaması algılandı. Lütfen doğrulamayı tamamlayıp "Devam Et"e basın.',
        };
      }

      if (action.needsVariantSelection) {
        return {
          ...state,
          phase: 'awaiting_user_action',
          resumeTargetPhase: 'adding_items',
          itemMessages: {
            ...state.itemMessages,
            [currentItem.id]: action.message ?? 'Beden / seçenek seçimi gerekiyor.',
          },
          statusMessage:
            action.message ??
            'Bu ürün için beden/seçenek seçmeniz gerekiyor. Seçimi yapıp sepete ekledikten sonra "Devam Et"e basın.',
        };
      }

      if (!action.success) {
        const itemStatuses: Record<string, SyncItemStatus> = {
          ...state.itemStatuses,
          [currentItem.id]: 'failed',
        };
        const itemMessages = {
          ...state.itemMessages,
          [currentItem.id]: action.message ?? 'Sepete eklenemedi.',
        };
        return transitionToAddingOrVerify(
          {
            ...state,
            itemStatuses,
            itemMessages,
          },
          state.currentItemIndex + 1
        );
      }

      const targetQty = Math.max(1, currentItem.quantity);
      const completedQty = action.addedAllQuantity ? targetQty : state.currentQuantityProgress + 1;

      if (completedQty < targetQty) {
        return {
          ...state,
          currentQuantityProgress: completedQty,
          statusMessage: `Aynı üründen ekleniyor (${completedQty + 1}/${targetQty}): ${currentItem.title}`,
          actionSeq: state.actionSeq + 1,
        };
      }

      const itemStatuses: Record<string, SyncItemStatus> = {
        ...state.itemStatuses,
        [currentItem.id]: 'added',
      };
      const itemMessages = {
        ...state.itemMessages,
        [currentItem.id]: action.message ?? 'Sepete eklendi.',
      };
      return transitionToAddingOrVerify(
        {
          ...state,
          itemStatuses,
          itemMessages,
        },
        state.currentItemIndex + 1
      );
    }

    case 'USER_RESUMED': {
      if (state.phase !== 'awaiting_user_login' && state.phase !== 'awaiting_user_action') {
        return state;
      }

      if (state.resumeTargetPhase === 'adding_items') {
        const currentItem = state.items[state.currentItemIndex];
        if (!currentItem) return transitionToAddingOrVerify(state, state.items.length);
        // When user resolves a variant selection manually and presses Continue, advance cleanly
        const wasVariantPause =
          (state.itemMessages[currentItem.id] ?? '').toLocaleLowerCase('tr-TR').includes('beden') ||
          (state.itemMessages[currentItem.id] ?? '').toLocaleLowerCase('tr-TR').includes('seçenek');
        if (wasVariantPause) {
          const itemStatuses: Record<string, SyncItemStatus> = {
            ...state.itemStatuses,
            [currentItem.id]: 'added',
          };
          return transitionToAddingOrVerify({ ...state, itemStatuses }, state.currentItemIndex + 1);
        }
        return {
          ...state,
          phase: 'adding_items',
          statusMessage: `Tekrar deneniyor: ${currentItem.title}`,
          actionSeq: state.actionSeq + 1,
        };
      }

      if (state.resumeTargetPhase === 'clearing_cart') {
        return {
          ...state,
          phase: 'clearing_cart',
          statusMessage: 'Mevcut sepet temizleniyor...',
          actionSeq: state.actionSeq + 1,
        };
      }

      return {
        ...state,
        phase: 'checking_auth',
        statusMessage: 'Oturum durumu kontrol ediliyor...',
        actionSeq: state.actionSeq + 1,
      };
    }

    case 'SKIP_CURRENT_ITEM': {
      if (
        state.phase !== 'adding_items' &&
        state.phase !== 'awaiting_user_action' &&
        state.phase !== 'awaiting_user_login'
      ) {
        return state;
      }
      const currentItem = state.items[state.currentItemIndex];
      if (!currentItem) return transitionToAddingOrVerify(state, state.items.length);

      const itemStatuses: Record<string, SyncItemStatus> = {
        ...state.itemStatuses,
        [currentItem.id]: 'skipped',
      };
      const itemMessages = {
        ...state.itemMessages,
        [currentItem.id]: 'Kullanıcı tarafından atlandı.',
      };
      return transitionToAddingOrVerify(
        {
          ...state,
          itemStatuses,
          itemMessages,
        },
        state.currentItemIndex + 1
      );
    }

    case 'VERIFICATION_LOADED': {
      if (state.phase !== 'verifying_cart') return state;
      const summary = getSyncSummary(state);
      return {
        ...state,
        phase: 'completed',
        statusMessage: `Aktarım tamamlandı · ${summary.added}/${summary.total} ürün sepete eklendi.`,
      };
    }

    case 'SYNC_ERROR': {
      return {
        ...state,
        phase: 'error',
        errorMessage: action.message,
        statusMessage: action.message,
      };
    }

    default:
      return state;
  }
}
