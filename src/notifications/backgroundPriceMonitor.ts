import { Platform } from 'react-native';
import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { CartRepository } from '../storage/cartRepository';
import { asyncStorageDriver } from '../storage/storageDriver';
import type { AppSettings, PriceAlertIntervalHours } from '../types/cart';
import {
  readPriceAlertState,
  runPriceAlertCheck,
  type PriceAlertNotificationPayload,
  type RunPriceAlertCheckResult,
} from './priceAlertEngine';

export const PRICE_ALERT_TASK_NAME = 'SEPETLERIM_BACKGROUND_PRICE_CHECK';
export const PRICE_ALERTS_CHANNEL_ID = 'price-alerts';
export const PRICE_ALERTS_CHANNEL_NAME = 'İndirim & Stok Bildirimleri';

const isWeb = Platform.OS === 'web';
const sharedRepository = new CartRepository(asyncStorageDriver);

// Configure foreground notification display behavior once at module load
if (!isWeb) {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch {
    // Native notifications module unavailable in this runtime
  }
}

export async function ensurePriceAlertsNotificationChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync(PRICE_ALERTS_CHANNEL_ID, {
      name: PRICE_ALERTS_CHANNEL_NAME,
      importance: Notifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 200, 150, 200],
      sound: 'default',
    });
  } catch {
    // Ignore if unavailable
  }
}

async function hasNotificationPermission(): Promise<boolean> {
  if (isWeb) return false;
  try {
    const perms = await Notifications.getPermissionsAsync();
    return Boolean(
      perms.granted ||
        perms.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
    );
  } catch {
    return false;
  }
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (isWeb) return false;
  try {
    const existing = await Notifications.getPermissionsAsync();
    if (
      existing.granted ||
      existing.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
    ) {
      return true;
    }
    const requested = await Notifications.requestPermissionsAsync({
      ios: {
        allowAlert: true,
        allowSound: true,
        allowBadge: false,
      },
    });
    return Boolean(
      requested.granted ||
        requested.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL
    );
  } catch {
    return false;
  }
}

async function dispatchLocalNotifications(
  payloads: PriceAlertNotificationPayload[]
): Promise<void> {
  if (isWeb || payloads.length === 0) return;
  const permitted = await hasNotificationPermission();
  if (!permitted) return;

  await ensurePriceAlertsNotificationChannel();

  for (const payload of payloads) {
    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: payload.title,
          body: payload.body,
          data: payload.data,
          sound: 'default',
        },
        trigger:
          Platform.OS === 'android'
            ? { channelId: PRICE_ALERTS_CHANNEL_ID }
            : null,
      });
    } catch {
      // Ignore individual notification scheduling errors
    }
  }
}

export async function runPriceAlertCheckNow(): Promise<RunPriceAlertCheckResult> {
  const result = await runPriceAlertCheck({
    repository: sharedRepository,
    storage: asyncStorageDriver,
  });

  if (result.notifications.length > 0) {
    await dispatchLocalNotifications(result.notifications);
  }

  return result;
}

export async function getLastPriceAlertCheckAt(): Promise<string | null> {
  try {
    const state = await readPriceAlertState(asyncStorageDriver);
    return state.lastCheckedAt;
  } catch {
    return null;
  }
}

async function isBackgroundTaskRuntimeAvailable(): Promise<boolean> {
  if (isWeb) return false;
  try {
    const [tmAvailable, btStatus] = await Promise.all([
      TaskManager.isAvailableAsync(),
      BackgroundTask.getStatusAsync(),
    ]);
    return tmAvailable && btStatus === BackgroundTask.BackgroundTaskStatus.Available;
  } catch {
    return false;
  }
}

async function registerBackgroundTask(intervalHours: PriceAlertIntervalHours): Promise<boolean> {
  if (!(await isBackgroundTaskRuntimeAvailable())) {
    return false;
  }

  try {
    await ensurePriceAlertsNotificationChannel();
    const minimumInterval = Math.max(15, intervalHours * 60);
    await BackgroundTask.registerTaskAsync(PRICE_ALERT_TASK_NAME, {
      minimumInterval,
    });
    return true;
  } catch {
    return false;
  }
}

export interface EnablePriceDropAlertsResult {
  granted: boolean;
  registered: boolean;
}

export async function enablePriceDropAlerts(
  intervalHours: PriceAlertIntervalHours
): Promise<EnablePriceDropAlertsResult> {
  if (isWeb) {
    return { granted: false, registered: false };
  }

  const granted = await requestNotificationPermission();
  if (!granted) {
    return { granted: false, registered: false };
  }

  await ensurePriceAlertsNotificationChannel();
  const registered = await registerBackgroundTask(intervalHours);
  return { granted: true, registered };
}

export async function disablePriceDropAlerts(): Promise<void> {
  if (isWeb) return;
  try {
    const isRegistered = await TaskManager.isTaskRegisteredAsync(PRICE_ALERT_TASK_NAME);
    if (isRegistered) {
      await BackgroundTask.unregisterTaskAsync(PRICE_ALERT_TASK_NAME);
    }
  } catch {
    // Ignore if unavailable or already unregistered
  }
}

export async function syncPriceDropTaskRegistration(settings: AppSettings): Promise<void> {
  if (isWeb) return;
  try {
    if (!settings.priceDropAlertsEnabled) {
      await disablePriceDropAlerts();
      return;
    }

    const permitted = await hasNotificationPermission();
    if (!permitted) return;

    await registerBackgroundTask(settings.priceAlertIntervalHours);
  } catch {
    // Never crash app startup on background task sync errors
  }
}

// Register the global TaskManager task at module top-level so background wakes always find it
if (!isWeb) {
  try {
    if (!TaskManager.isTaskDefined(PRICE_ALERT_TASK_NAME)) {
      TaskManager.defineTask(PRICE_ALERT_TASK_NAME, async () => {
        try {
          const settings = await sharedRepository.getSettings();
          if (!settings.priceDropAlertsEnabled) {
            return BackgroundTask.BackgroundTaskResult.Success;
          }

          await runPriceAlertCheckNow();
          return BackgroundTask.BackgroundTaskResult.Success;
        } catch {
          return BackgroundTask.BackgroundTaskResult.Failed;
        }
      });
    }
  } catch {
    // Ignore when TaskManager native module is unavailable (e.g. unit tests / unsupported runtime)
  }
}
