create extension if not exists pgcrypto;

create table if not exists products (
  id text primary key,
  slug text unique not null,
  name text not null,
  description text,
  type text not null check (type in ('digital', 'physical')),
  price_cents integer not null,
  currency text not null default 'USD',
  stripe_price_id text,
  r2_key text,
  active boolean not null default true,
  created_at timestamp with time zone default now()
);

insert into products (
  id,
  slug,
  name,
  description,
  type,
  price_cents,
  currency,
  r2_key,
  active
)
values
  (
    'community-vol-1-free-pack',
    'community-vol-1-free-pack',
    'Community Vol. 1',
    'The "Community" series is a thank you to all the producers, artists, and creators. A small free collection made to give back to the same space that helped shape our journey.',
    'digital',
    0,
    'USD',
    'packs/Community Vol. 1.zip',
    true
  ),
  (
    'universe-vol-1',
    'universe-vol-1',
    'Universe Vol. 1',
    'The "Universe" series brings together ideas from across the THX4CMN team. With each producer contributing their own folder, style and approach, this collection was built to give creators more inspiration and more ways to create.',
    'digital',
    3000,
    'USD',
    'packs/Universe Vol. 1.zip',
    true
  )
on conflict (id) do update set
  slug = excluded.slug,
  name = excluded.name,
  description = excluded.description,
  type = excluded.type,
  price_cents = excluded.price_cents,
  currency = excluded.currency,
  r2_key = coalesce(excluded.r2_key, products.r2_key),
  active = excluded.active;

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

create table if not exists customers (
  id uuid primary key default gen_random_uuid(),
  email text unique not null check (email = lower(email) and position('@' in email) > 1),
  stripe_customer_id text unique,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid references customers(id) on delete set null,
  stripe_session_id text unique not null,
  stripe_customer_id text,
  stripe_customer_email text,
  status text,
  amount_total_cents integer,
  currency text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create index if not exists orders_customer_id_idx on orders(customer_id);
create index if not exists orders_stripe_customer_email_idx on orders(stripe_customer_email);

create table if not exists order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references orders(id) on delete cascade,
  product_id text references products(id),
  quantity integer not null,
  unit_amount_cents integer not null
);

create unique index if not exists order_items_order_product_key on order_items(order_id, product_id);

create table if not exists entitlements (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references orders(id) on delete cascade,
  product_id text references products(id),
  download_count integer default 0,
  download_token_hash text,
  expires_at timestamp with time zone,
  last_downloaded_at timestamp with time zone,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create unique index if not exists entitlements_order_product_key on entitlements(order_id, product_id);
create unique index if not exists entitlements_download_token_hash_key
  on entitlements(download_token_hash)
  where download_token_hash is not null;

create table if not exists entitlement_download_tokens (
  id uuid primary key default gen_random_uuid(),
  entitlement_id uuid not null references entitlements(id) on delete cascade,
  token_hash text unique not null,
  purpose text not null default 'email' check (purpose in ('email', 'checkout_return')),
  download_count integer not null default 0,
  max_downloads integer not null default 10,
  expires_at timestamp with time zone,
  last_downloaded_at timestamp with time zone,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create index if not exists entitlement_download_tokens_entitlement_id_idx
  on entitlement_download_tokens(entitlement_id);
create index if not exists entitlement_download_tokens_purpose_idx
  on entitlement_download_tokens(purpose);
create index if not exists entitlement_download_tokens_expires_at_idx
  on entitlement_download_tokens(expires_at);

create table if not exists digital_fulfillments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references orders(id) on delete cascade,
  product_id text references products(id),
  recipient_email text,
  delivery_method text not null default 'email',
  provider text not null default 'resend',
  provider_message_id text,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  sent_at timestamp with time zone,
  last_error text,
  created_at timestamp with time zone default now(),
  updated_at timestamp with time zone default now()
);

create unique index if not exists digital_fulfillments_order_product_key
  on digital_fulfillments(order_id, product_id);
create index if not exists digital_fulfillments_status_idx on digital_fulfillments(status);

create or replace function set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists set_customers_updated_at on customers;
create trigger set_customers_updated_at
  before update on customers
  for each row
  execute function set_updated_at();

drop trigger if exists set_orders_updated_at on orders;
create trigger set_orders_updated_at
  before update on orders
  for each row
  execute function set_updated_at();

drop trigger if exists set_entitlements_updated_at on entitlements;
create trigger set_entitlements_updated_at
  before update on entitlements
  for each row
  execute function set_updated_at();

drop trigger if exists set_entitlement_download_tokens_updated_at on entitlement_download_tokens;
create trigger set_entitlement_download_tokens_updated_at
  before update on entitlement_download_tokens
  for each row
  execute function set_updated_at();

drop trigger if exists set_digital_fulfillments_updated_at on digital_fulfillments;
create trigger set_digital_fulfillments_updated_at
  before update on digital_fulfillments
  for each row
  execute function set_updated_at();
