import assert from 'node:assert/strict';
import test from 'node:test';

import {
  parseCommerceAnalyticsPayload,
  sanitizeCommerceAnalyticsPath,
  sanitizeCommerceAnalyticsReferrer,
} from '../src/lib/commerceAnalytics.ts';

const visitorId = 'visitor_12345678';
const sessionId = 'session_12345678';

test('commerce analytics accepts and sanitizes store page view payloads', () => {
  const parsed = parseCommerceAnalyticsPayload({
    eventType: 'store_page_view',
    visitorId,
    sessionId,
    source: 'store_page',
    path: '/store?utm_source=newsletter&utm_campaign=summer',
    referrer: 'https://example.com/ad?email=person@example.com',
    utmSource: ' newsletter ',
    utmMedium: 'email',
    utmCampaign: 'summer',
    metadata: {
      deviceClass: 'desktop',
      viewportWidth: 1440,
      viewportHeight: 900,
      landingPath: '/store?utm_source=newsletter',
      userAgent: 'should not be stored',
    },
  });

  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.event.eventType, 'store_page_view');
    assert.equal(parsed.event.productId, null);
    assert.equal(parsed.event.quantity, null);
    assert.equal(parsed.event.referrer, 'https://example.com/ad');
    assert.equal(parsed.event.utmSource, 'newsletter');
    assert.deepEqual(parsed.event.metadata, {
      deviceClass: 'desktop',
      viewportWidth: 1440,
      viewportHeight: 900,
      landingPath: '/store?utm_source=newsletter',
    });
  }
});

test('commerce analytics requires product IDs for product events', () => {
  const parsed = parseCommerceAnalyticsPayload({
    eventType: 'product_detail_view',
    visitorId,
    sessionId,
    path: '/store/community-vol-1-free-pack',
  });

  assert.equal(parsed.ok, false);
  if (!parsed.ok) {
    assert.match(parsed.error, /product id/i);
  }
});

test('commerce analytics accepts valid product detail and add-to-cart events', () => {
  const detail = parseCommerceAnalyticsPayload({
    eventType: 'product_detail_view',
    productId: 'community-vol-1-free-pack',
    visitorId,
    sessionId,
    path: '/store/community-vol-1-free-pack',
    quantity: 12,
  });
  const cart = parseCommerceAnalyticsPayload({
    eventType: 'add_to_cart',
    productId: 'community-vol-1-free-pack',
    quantity: 2,
    visitorId,
    sessionId,
    source: 'product_detail',
  });

  assert.equal(detail.ok, true);
  if (detail.ok) {
    assert.equal(detail.event.quantity, null);
  }

  assert.equal(cart.ok, true);
  if (cart.ok) {
    assert.equal(cart.event.productId, 'community-vol-1-free-pack');
    assert.equal(cart.event.quantity, 2);
    assert.equal(cart.event.source, 'product_detail');
  }
});

test('commerce analytics rejects malformed event types, IDs, and cart quantities', () => {
  assert.equal(
    parseCommerceAnalyticsPayload({
      eventType: 'purchase',
      visitorId,
      sessionId,
    }).ok,
    false,
  );
  assert.equal(
    parseCommerceAnalyticsPayload({
      eventType: 'store_page_view',
      visitorId: 'person@example.com',
      sessionId,
    }).ok,
    false,
  );
  assert.equal(
    parseCommerceAnalyticsPayload({
      eventType: 'add_to_cart',
      productId: 'community-vol-1-free-pack',
      quantity: 0,
      visitorId,
      sessionId,
    }).ok,
    false,
  );
});

test('commerce analytics URL sanitizers store path and safe referrer only', () => {
  assert.equal(
    sanitizeCommerceAnalyticsPath('https://thx4cmn.com/store?utm_medium=social#buy'),
    '/store?utm_medium=social',
  );
  assert.equal(
    sanitizeCommerceAnalyticsReferrer('https://search.example/results?q=private'),
    'https://search.example/results',
  );
  assert.equal(sanitizeCommerceAnalyticsPath('not a url'), null);
  assert.equal(sanitizeCommerceAnalyticsReferrer('/relative'), null);
});
