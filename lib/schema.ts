export const SCHEMA = /* sql */ `
CREATE TABLE IF NOT EXISTS restaurants (
  id text PRIMARY KEY, name text NOT NULL, city text NOT NULL, cuisine text NOT NULL,
  description text NOT NULL, -- untrusted: never leaves the database, see lib/commerce.ts
  lat float8 NOT NULL, lng float8 NOT NULL, rating float8 NOT NULL,
  open_hours text NOT NULL, is_open boolean NOT NULL, price_band int NOT NULL
);
CREATE INDEX IF NOT EXISTS restaurants_city ON restaurants(city);
CREATE TABLE IF NOT EXISTS dishes (
  id text PRIMARY KEY, restaurant_id text NOT NULL REFERENCES restaurants(id), name text NOT NULL,
  veg_type text NOT NULL CHECK (veg_type IN ('veg','egg','nonveg')), jain_friendly boolean NOT NULL,
  spice_level int NOT NULL, allergens jsonb NOT NULL, price int NOT NULL CHECK (price > 0),
  prep_minutes int NOT NULL, rating float8 NOT NULL
);
CREATE INDEX IF NOT EXISTS dishes_restaurant ON dishes(restaurant_id);

CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY, email text UNIQUE, password_hash text, name text NOT NULL,
  diet text NOT NULL CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
  allergens jsonb NOT NULL DEFAULT '[]', city text NOT NULL, address text NOT NULL,
  lat float8 NOT NULL, lng float8 NOT NULL, budget int CHECK (budget > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS tokens (
  hash text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('session','mcp','eval')),
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS tokens_user ON tokens(user_id);
CREATE TABLE IF NOT EXISTS login_failures (key text NOT NULL, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS login_failures_key ON login_failures(key, at);

-- Recent calls per person or address, for rate limits. Rows are removed once they are out of the window.
CREATE TABLE IF NOT EXISTS rate_hits (key text NOT NULL, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS rate_hits_key ON rate_hits(key, at);

-- One cart per user, one restaurant per cart. diet / avoid_allergens hold limits stated for this
-- cart only ("no peanuts today"); they can tighten the profile, never loosen it.
CREATE TABLE IF NOT EXISTS carts (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text REFERENCES restaurants(id), diet text, avoid_allergens jsonb NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS cart_items (
  user_id text NOT NULL REFERENCES carts(user_id) ON DELETE CASCADE,
  dish_id text NOT NULL REFERENCES dishes(id), quantity int NOT NULL CHECK (quantity BETWEEN 1 AND 50),
  added_by text NOT NULL DEFAULT '', added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, dish_id, added_by)
);
CREATE TABLE IF NOT EXISTS confirmations (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fingerprint text NOT NULL, total int NOT NULL, stage int NOT NULL DEFAULT 1,
  expires_at timestamptz NOT NULL, used_at timestamptz
);
CREATE TABLE IF NOT EXISTS orders (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text NOT NULL REFERENCES restaurants(id), confirmation_id text NOT NULL UNIQUE REFERENCES confirmations(id),
  status text NOT NULL CHECK (status IN ('PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')),
  total int NOT NULL, eta_minutes int NOT NULL, address text NOT NULL, placed_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_user ON orders(user_id, placed_at DESC);
CREATE TABLE IF NOT EXISTS order_items (
  order_id text NOT NULL REFERENCES orders(id) ON DELETE CASCADE, dish_id text NOT NULL REFERENCES dishes(id),
  name text NOT NULL, unit_price int NOT NULL, quantity int NOT NULL, PRIMARY KEY (order_id, dish_id)
);
CREATE TABLE IF NOT EXISTS order_events (
  order_id text NOT NULL REFERENCES orders(id) ON DELETE CASCADE, status text NOT NULL, at timestamptz NOT NULL,
  PRIMARY KEY (order_id, status)
);
CREATE TABLE IF NOT EXISTS group_links (
  code text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id text NOT NULL REFERENCES restaurants(id), expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS chats (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  messages jsonb NOT NULL DEFAULT '[]', state jsonb NOT NULL DEFAULT '{}', updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chats_user ON chats(user_id, updated_at DESC);
`;
