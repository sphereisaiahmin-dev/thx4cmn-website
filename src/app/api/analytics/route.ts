import { NextResponse } from 'next/server';

import { getProductById } from '@/data/products';
import { parseCommerceAnalyticsPayload } from '@/lib/commerceAnalytics';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';
import { createServerClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const requestId = globalThis.crypto?.randomUUID?.() ?? `req_${Date.now()}`;
  const clientIp = getClientIp(request);
  const limit = checkRateLimit({
    key: `commerce-analytics:${clientIp}`,
    limit: 180,
    windowMs: 60 * 1000,
  });

  if (limit.limited) {
    return NextResponse.json(
      { error: 'Too many analytics events.', requestId },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } },
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Malformed analytics JSON payload.', requestId },
      { status: 400 },
    );
  }

  const parsed = parseCommerceAnalyticsPayload(payload);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error, requestId }, { status: 400 });
  }

  const { event } = parsed;
  const product = event.productId ? getProductById(event.productId) : null;
  if (event.productId && !product) {
    return NextResponse.json(
      { error: `Unknown product "${event.productId}".`, requestId },
      { status: 400 },
    );
  }

  try {
    const supabase = createServerClient();
    const { error } = await supabase.from('commerce_analytics_events').insert({
      event_type: event.eventType,
      product_id: product?.id ?? null,
      quantity: event.quantity,
      visitor_id: event.visitorId,
      session_id: event.sessionId,
      source: event.source,
      path: event.path,
      referrer: event.referrer,
      utm_source: event.utmSource,
      utm_medium: event.utmMedium,
      utm_campaign: event.utmCampaign,
      utm_content: event.utmContent,
      utm_term: event.utmTerm,
      metadata: event.metadata,
    });

    if (error) {
      console.error('Commerce analytics insert failed.', {
        requestId,
        code: error.code,
        message: error.message,
      });
      return NextResponse.json(
        { error: 'Unable to record analytics event.', requestId },
        { status: 500 },
      );
    }

    return NextResponse.json({ ok: true, requestId });
  } catch (error) {
    console.error('Commerce analytics route failed.', {
      requestId,
      message: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json(
      { error: 'Analytics capture is unavailable.', requestId },
      { status: 503 },
    );
  }
}
