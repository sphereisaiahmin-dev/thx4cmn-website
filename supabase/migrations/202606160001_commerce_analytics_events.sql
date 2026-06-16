create table if not exists commerce_analytics_events (
  id uuid primary key default gen_random_uuid(),
  event_type text not null check (
    event_type in ('store_page_view', 'product_detail_view', 'add_to_cart')
  ),
  product_id text references products(id),
  quantity integer,
  visitor_id text not null check (char_length(visitor_id) between 8 and 96),
  session_id text not null check (char_length(session_id) between 8 and 96),
  source text check (source is null or char_length(source) <= 80),
  path text check (path is null or char_length(path) <= 512),
  referrer text check (referrer is null or char_length(referrer) <= 512),
  utm_source text check (utm_source is null or char_length(utm_source) <= 120),
  utm_medium text check (utm_medium is null or char_length(utm_medium) <= 120),
  utm_campaign text check (utm_campaign is null or char_length(utm_campaign) <= 120),
  utm_content text check (utm_content is null or char_length(utm_content) <= 120),
  utm_term text check (utm_term is null or char_length(utm_term) <= 120),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamp with time zone not null default now(),
  constraint commerce_analytics_events_product_required_check check (
    (event_type = 'store_page_view' and product_id is null)
    or (event_type in ('product_detail_view', 'add_to_cart') and product_id is not null)
  ),
  constraint commerce_analytics_events_quantity_check check (
    (event_type = 'add_to_cart' and quantity between 1 and 9999)
    or (event_type <> 'add_to_cart' and quantity is null)
  )
);

alter table commerce_analytics_events enable row level security;

create index if not exists commerce_analytics_events_event_type_created_at_idx
  on commerce_analytics_events(event_type, created_at desc);

create index if not exists commerce_analytics_events_product_event_created_at_idx
  on commerce_analytics_events(product_id, event_type, created_at desc);

create index if not exists commerce_analytics_events_visitor_id_idx
  on commerce_analytics_events(visitor_id);

create index if not exists commerce_analytics_events_session_id_idx
  on commerce_analytics_events(session_id);

create index if not exists commerce_analytics_events_utm_idx
  on commerce_analytics_events(utm_source, utm_medium, utm_campaign, created_at desc);
