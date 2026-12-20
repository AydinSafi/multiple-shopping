import { Platform } from 'react-native';

interface AndroidPlatformConstants {
  Release?: string;
  Model?: string;
}

function buildDeviceUserAgent(): string {
  if (Platform.OS === 'android') {
    const constants = Platform.constants as AndroidPlatformConstants | undefined;
    const androidVersion =
      typeof constants?.Release === 'string' && constants.Release.trim()
        ? constants.Release.trim()
        : '14';
    const deviceModel =
      typeof constants?.Model === 'string' && constants.Model.trim()
        ? constants.Model.trim()
        : 'K';
    return `Mozilla/5.0 (Linux; Android ${androidVersion}; ${deviceModel}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36`;
  }

  if (Platform.OS === 'ios') {
    const iosVersion = String(Platform.Version || '18.0').replace(/\./g, '_');
    return `Mozilla/5.0 (iPhone; CPU iPhone OS ${iosVersion} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1`;
  }

  return 'Mozilla/5.0 (Linux; Android 14; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
}

/**
 * Mobile browser User-Agent reflecting the real device OS version and model
 * (instead of a hardcoded device name).
 */
export const MOBILE_BROWSER_USER_AGENT = buildDeviceUserAgent();
