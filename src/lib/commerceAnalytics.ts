export const COMMERCE_ANALYTICS_EVENT_TYPES = [
  'store_page_view',
  'product_detail_view',
  'add_to_cart',
] as const;

export type CommerceAnalyticsEventType = (typeof COMMERCE_ANALYTICS_EVENT_TYPES)[number];

export interface ParsedCommerceAnalyticsEvent {
  eventType: CommerceAnalyticsEventType;
  productId: string | null;
  quantity: number | null;
  visitorId: string;
  sessionId: string;
  source: string | null;
  path: string | null;
  referrer: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  metadata: Record<string, string | number | boolean>;
}

type ParseCommerceAnalyticsResult =
  | { ok: true; event: ParsedCommerceAnalyticsEvent }
  | { ok: false; error: string };

const ANALYTICS_BASE_URL = 'https://thx4cmn.local';
const MAX_ANONYMOUS_ID_LENGTH = 96;
const MAX_SOURCE_LENGTH = 80;
const MAX_PATH_LENGTH = 512;
const MAX_REFERRER_LENGTH = 512;
const MAX_UTM_LENGTH = 120;
const MAX_METADATA_STRING_LENGTH = 160;
const MAX_METADATA_KEYS = 16;
const MAX_ANALYTICS_QUANTITY = 9999;

const eventTypeSet = new Set<string>(COMMERCE_ANALYTICS_EVENT_TYPES);
const anonymousIdPattern = /^[A-Za-z0-9_-]{8,96}$/;
const productIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{1,119}$/;
const controlCharacterPattern = /[\u0000-\u001f\u007f]/g;

const allowedMetadataKeys = new Set([
  'cartLineCount',
  'colorScheme',
  'deviceClass',
  'isStandalone',
  'landingPath',
  'language',
  'screenHeight',
  'screenWidth',
  'timezone',
  'viewportHeight',
  'viewportWidth',
]);

const isRecord = (candidate: unknown): candidate is Record<string, unknown> =>
  typeof candidate === 'object' && candidate !== null && !Array.isArray(candidate);

const isCommerceAnalyticsEventType = (
  candidate: string,
): candidate is CommerceAnalyticsEventType => eventTypeSet.has(candidate);

const sanitizeText = (candidate: unknown, maxLength: number) => {
  if (typeof candidate !== 'string') {
    return null;
  }

  const cleaned = candidate.replace(controlCharacterPattern, ' ').trim();
  if (!cleaned) {
    return null;
  }

  return cleaned.slice(0, maxLength);
};

const getStringField = (
  record: Record<string, unknown>,
  camelCaseKey: string,
  snakeCaseKey = camelCaseKey,
) => {
  const candidate = record[camelCaseKey] ?? record[snakeCaseKey];
  return typeof candidate === 'string' ? candidate : undefined;
};

export const sanitizeCommerceAnalyticsPath = (candidate: unknown) => {
  const text = sanitizeText(candidate, MAX_PATH_LENGTH);
  if (!text) {
    return null;
  }

  try {
    const url = text.startsWith('/') ? new URL(text, ANALYTICS_BASE_URL) : new URL(text);
    return `${url.pathname}${url.search}`.slice(0, MAX_PATH_LENGTH);
  } catch {
    return null;
  }
};

export const sanitizeCommerceAnalyticsReferrer = (candidate: unknown) => {
  const text = sanitizeText(candidate, MAX_REFERRER_LENGTH);
  if (!text) {
    return null;
  }

  try {
    const url = new URL(text);
    return `${url.origin}${url.pathname}`.slice(0, MAX_REFERRER_LENGTH);
  } catch {
    return null;
  }
};

const sanitizeUtmValue = (candidate: unknown) => sanitizeText(candidate, MAX_UTM_LENGTH);

const sanitizeSource = (candidate: unknown) => sanitizeText(candidate, MAX_SOURCE_LENGTH);

const sanitizeProductId = (candidate: unknown) => {
  const productId = sanitizeText(candidate, 120);
  if (!productId || !productIdPattern.test(productId)) {
    return null;
  }

  return productId;
};

const isAnonymousId = (candidate: unknown): candidate is string =>
  typeof candidate === 'string' &&
  candidate.length <= MAX_ANONYMOUS_ID_LENGTH &&
  anonymousIdPattern.test(candidate);

const parseQuantity = (candidate: unknown) => {
  const numeric = typeof candidate === 'number' ? candidate : Number(candidate);
  if (
    !Number.isFinite(numeric) ||
    !Number.isInteger(numeric) ||
    numeric < 1 ||
    numeric > MAX_ANALYTICS_QUANTITY
  ) {
    return null;
  }

  return numeric;
};

const sanitizeMetadataString = (key: string, value: unknown) => {
  if (key === 'landingPath') {
    return sanitizeCommerceAnalyticsPath(value);
  }

  return sanitizeText(value, MAX_METADATA_STRING_LENGTH);
};

const sanitizeMetadata = (candidate: unknown): Record<string, string | number | boolean> => {
  if (!isRecord(candidate)) {
    return {};
  }

  const metadata: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(candidate)) {
    if (Object.keys(metadata).length >= MAX_METADATA_KEYS) {
      break;
    }

    if (!allowedMetadataKeys.has(key)) {
      continue;
    }

    if (typeof value === 'string') {
      const sanitized = sanitizeMetadataString(key, value);
      if (sanitized) {
        metadata[key] = sanitized;
      }
      continue;
    }

    if (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1000000) {
      metadata[key] = Math.round(value);
      continue;
    }

    if (typeof value === 'boolean') {
      metadata[key] = value;
    }
  }

  return metadata;
};

export const parseCommerceAnalyticsPayload = (
  candidate: unknown,
): ParseCommerceAnalyticsResult => {
  if (!isRecord(candidate)) {
    return { ok: false, error: 'Malformed analytics payload.' };
  }

  const eventType = getStringField(candidate, 'eventType', 'event_type');
  if (!eventType || !isCommerceAnalyticsEventType(eventType)) {
    return { ok: false, error: 'Unsupported analytics event type.' };
  }

  const visitorId = getStringField(candidate, 'visitorId', 'visitor_id');
  if (!isAnonymousId(visitorId)) {
    return { ok: false, error: 'Missing or invalid anonymous visitor ID.' };
  }

  const sessionId = getStringField(candidate, 'sessionId', 'session_id');
  if (!isAnonymousId(sessionId)) {
    return { ok: false, error: 'Missing or invalid anonymous session ID.' };
  }

  const productId =
    eventType === 'store_page_view'
      ? null
      : sanitizeProductId(candidate.productId ?? candidate.product_id);
  if (eventType !== 'store_page_view' && !productId) {
    return { ok: false, error: 'Product analytics events require a valid product ID.' };
  }

  const quantity =
    eventType === 'add_to_cart' ? parseQuantity(candidate.quantity) : null;
  if (eventType === 'add_to_cart' && !quantity) {
    return { ok: false, error: 'Add-to-cart analytics events require a valid quantity.' };
  }

  return {
    ok: true,
    event: {
      eventType,
      productId,
      quantity,
      visitorId,
      sessionId,
      source: sanitizeSource(candidate.source),
      path: sanitizeCommerceAnalyticsPath(candidate.path),
      referrer: sanitizeCommerceAnalyticsReferrer(candidate.referrer),
      utmSource: sanitizeUtmValue(candidate.utmSource ?? candidate.utm_source),
      utmMedium: sanitizeUtmValue(candidate.utmMedium ?? candidate.utm_medium),
      utmCampaign: sanitizeUtmValue(candidate.utmCampaign ?? candidate.utm_campaign),
      utmContent: sanitizeUtmValue(candidate.utmContent ?? candidate.utm_content),
      utmTerm: sanitizeUtmValue(candidate.utmTerm ?? candidate.utm_term),
      metadata: sanitizeMetadata(candidate.metadata),
    },
  };
};
