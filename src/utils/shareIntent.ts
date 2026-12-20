import { extractUrlFromText, parseProductUrl } from '../stores/urlParser';

export interface IncomingSharePayload {
  text?: string | null;
  webUrl?: string | null;
}

/**
 * Extracts a supported store URL from an OS Share Sheet payload (Android ACTION_SEND
 * or iOS Share Extension) without opening any WebView.
 */
export function extractSharedProductInput(payload: IncomingSharePayload): string | null {
  const candidates = [payload.webUrl, payload.text].filter(
    (value): value is string => typeof value === 'string' && value.trim().length > 0
  );

  // Prefer a recognized Trendyol or Hepsiburada product URL first.
  for (const candidate of candidates) {
    const parsed = parseProductUrl(candidate);
    if (parsed) {
      return parsed.originalUrl;
    }
  }

  // Fallback to any HTTP(S) URL so the modal can surface a clear warning to the user.
  for (const candidate of candidates) {
    const extracted = extractUrlFromText(candidate);
    if (extracted) {
      return extracted;
    }
  }

  return null;
}
