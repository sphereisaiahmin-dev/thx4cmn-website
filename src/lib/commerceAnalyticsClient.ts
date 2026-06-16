import type { CommerceAnalyticsEventType } from '@/lib/commerceAnalytics';

type CommerceAnalyticsMetadata = Record<string, string | number | boolean | undefined>;

interface TrackCommerceAnalyticsInput {
  eventType: CommerceAnalyticsEventType;
  productId?: string;
  quantity?: number;
  source?: string;
  metadata?: CommerceAnalyticsMetadata;
}

interface TrackCommerceAnalyticsOptions {
  dedupeKey?: string;
  dedupeMs?: number;
}

const ANALYTICS_ENDPOINT = '/api/analytics';
const VISITOR_ID_STORAGE_KEY = 'thx4cmn.analytics.visitorId';
const SESSION_ID_STORAGE_KEY = 'thx4cmn.analytics.sessionId';
const LANDING_PATH_STORAGE_KEY = 'thx4cmn.analytics.landingPath';
const PAGE_VIEW_DEDUPE_MS = 1500;

const recentEvents = new Map<string, number>();

const isBrowser = () => typeof window !== 'undefined';

const createAnonymousId = (prefix: 'visitor' | 'session') => {
  const randomId =
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;

  return `${prefix}_${randomId.replace(/[^A-Za-z0-9_-]/g, '_')}`;
};

const readStoredId = (storage: Storage, key: string) => {
  try {
    const value = storage.getItem(key);
    return value && /^[A-Za-z0-9_-]{8,96}$/.test(value) ? value : null;
  } catch {
    return null;
  }
};

const writeStoredId = (storage: Storage, key: string, value: string) => {
  try {
    storage.setItem(key, value);
  } catch {
    // Storage can be blocked by browser settings; analytics should fail soft.
  }
};

const getOrCreateVisitorId = () => {
  const stored = readStoredId(window.localStorage, VISITOR_ID_STORAGE_KEY);
  if (stored) {
    return stored;
  }

  const visitorId = createAnonymousId('visitor');
  writeStoredId(window.localStorage, VISITOR_ID_STORAGE_KEY, visitorId);
  return visitorId;
};

const getOrCreateSessionId = () => {
  const stored = readStoredId(window.sessionStorage, SESSION_ID_STORAGE_KEY);
  if (stored) {
    return stored;
  }

  const sessionId = createAnonymousId('session');
  writeStoredId(window.sessionStorage, SESSION_ID_STORAGE_KEY, sessionId);
  return sessionId;
};

const getCurrentPath = () => `${window.location.pathname}${window.location.search}`;

const getLandingPath = () => {
  try {
    const stored = window.sessionStorage.getItem(LANDING_PATH_STORAGE_KEY);
    if (stored) {
      return stored;
    }

    const landingPath = getCurrentPath();
    window.sessionStorage.setItem(LANDING_PATH_STORAGE_KEY, landingPath);
    return landingPath;
  } catch {
    return getCurrentPath();
  }
};

const getDeviceClass = () => {
  const width = window.innerWidth;
  if (width < 768) {
    return 'mobile';
  }

  if (width < 1024) {
    return 'tablet';
  }

  return 'desktop';
};

const getColorScheme = () => {
  if (typeof window.matchMedia !== 'function') {
    return undefined;
  }

  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
};

const getUtmParams = () => {
  const params = new URLSearchParams(window.location.search);

  return {
    utmSource: params.get('utm_source') ?? undefined,
    utmMedium: params.get('utm_medium') ?? undefined,
    utmCampaign: params.get('utm_campaign') ?? undefined,
    utmContent: params.get('utm_content') ?? undefined,
    utmTerm: params.get('utm_term') ?? undefined,
  };
};

const shouldSkipDedupe = (dedupeKey: string | undefined, dedupeMs: number | undefined) => {
  if (!dedupeKey || !dedupeMs) {
    return false;
  }

  const now = Date.now();
  const previous = recentEvents.get(dedupeKey);
  if (previous && now - previous < dedupeMs) {
    return true;
  }

  recentEvents.set(dedupeKey, now);
  return false;
};

const sendAnalyticsPayload = (payload: Record<string, unknown>) => {
  const body = JSON.stringify(payload);
  const blob = new Blob([body], { type: 'application/json' });

  if (typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(ANALYTICS_ENDPOINT, blob)) {
    return;
  }

  void fetch(ANALYTICS_ENDPOINT, {
    method: 'POST',
    body,
    headers: {
      'Content-Type': 'application/json',
    },
    keepalive: true,
  }).catch(() => undefined);
};

export const trackCommerceAnalyticsEvent = (
  input: TrackCommerceAnalyticsInput,
  options: TrackCommerceAnalyticsOptions = {},
) => {
  if (!isBrowser()) {
    return;
  }

  if (shouldSkipDedupe(options.dedupeKey, options.dedupeMs)) {
    return;
  }

  const path = getCurrentPath();
  const payload = {
    eventType: input.eventType,
    productId: input.productId,
    quantity: input.quantity,
    visitorId: getOrCreateVisitorId(),
    sessionId: getOrCreateSessionId(),
    source: input.source,
    path,
    referrer: document.referrer || undefined,
    ...getUtmParams(),
    metadata: {
      deviceClass: getDeviceClass(),
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      screenWidth: window.screen?.width,
      screenHeight: window.screen?.height,
      language: navigator.language,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      landingPath: getLandingPath(),
      colorScheme: getColorScheme(),
      isStandalone: window.matchMedia?.('(display-mode: standalone)').matches,
      ...input.metadata,
    },
  };

  sendAnalyticsPayload(payload);
};

export const trackStorePageView = () => {
  if (!isBrowser()) {
    return;
  }

  trackCommerceAnalyticsEvent(
    {
      eventType: 'store_page_view',
      source: 'store_page',
    },
    {
      dedupeKey: `store_page_view:${getCurrentPath()}`,
      dedupeMs: PAGE_VIEW_DEDUPE_MS,
    },
  );
};

export const trackProductDetailView = (productId: string) => {
  if (!isBrowser()) {
    return;
  }

  trackCommerceAnalyticsEvent(
    {
      eventType: 'product_detail_view',
      productId,
      source: 'product_detail',
    },
    {
      dedupeKey: `product_detail_view:${productId}:${getCurrentPath()}`,
      dedupeMs: PAGE_VIEW_DEDUPE_MS,
    },
  );
};

export const trackAddToCart = ({
  productId,
  quantity,
  source,
  metadata,
}: {
  productId: string;
  quantity: number;
  source: string;
  metadata?: CommerceAnalyticsMetadata;
}) => {
  trackCommerceAnalyticsEvent({
    eventType: 'add_to_cart',
    productId,
    quantity,
    source,
    metadata,
  });
};
