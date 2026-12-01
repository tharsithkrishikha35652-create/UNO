import { logEvent } from 'firebase/analytics';
import { analytics } from './firebase';

export type AnalyticsParams = Record<string, string | number | boolean | undefined>;

/**
 * Logs a non-PII Firebase Analytics event safely (no-op if Analytics is unavailable).
 */
export function trackEvent(eventName: string, params?: AnalyticsParams): void {
  if (!analytics) return;
  try {
    const cleanParams = params
      ? Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined))
      : undefined;
    logEvent(analytics, eventName, cleanParams);
  } catch {
    // Analytics is non-critical; never interrupt user flows.
  }
}
