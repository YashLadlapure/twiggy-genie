// Database schema. Kept as a TS string so it ships inside the serverless bundle.
export const SCHEMA_SQL = `
-- Twiggy schema. Safe to run many times (everything is IF NOT EXISTS).

CREATE TABLE IF NOT EXISTS restaurants (
  id           text PRIMARY KEY,           -- R001..R120, kept from the dataset
  name         text NOT NULL,
  city         text NOT NULL,
  cuisine      text NOT NULL,
  description  text NOT NULL,              -- untrusted: may contain prompt injections
  lat          double precision NOT NULL,
  lng          double precision NOT NULL,
  rating       double precision NOT NULL,
  open_hours   text NOT NULL,
  is_open      boolean NOT NULL,
  price_band   integer NOT NULL
);
CREATE INDEX IF NOT EXISTS restaurants_city_idx ON restaurants (city);

CREATE TABLE IF NOT EXISTS dishes (
  id             text PRIMARY KEY,         -- D0001..D3000, kept from the dataset
  restaurant_id  text NOT NULL REFERENCES restaurants(id),
  name           text NOT NULL,
  veg_type       text NOT NULL CHECK (veg_type IN ('veg', 'egg', 'nonveg')),
  jain_friendly  boolean NOT NULL,
  spice_level    integer NOT NULL,
  allergens      text[] NOT NULL DEFAULT '{}',
  price          integer NOT NULL,         -- rupees
  prep_minutes   integer NOT NULL,
  rating         double precision NOT NULL
);
CREATE INDEX IF NOT EXISTS dishes_restaurant_idx ON dishes (restaurant_id);

CREATE TABLE IF NOT EXISTS users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          text UNIQUE,
  password_hash  text,                     -- null for eval users, who only use a bearer token
  name           text NOT NULL DEFAULT '',
  address        text NOT NULL DEFAULT '',
  city           text NOT NULL,
  lat            double precision NOT NULL,
  lng            double precision NOT NULL,
  diet           text NOT NULL CHECK (diet IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens      text[] NOT NULL DEFAULT '{}',
  budget         integer NOT NULL DEFAULT 500,
  is_eval        boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- Bearer tokens for MCP. Only a SHA-256 hash is stored, never the token itself.
CREATE TABLE IF NOT EXISTS api_tokens (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash    text NOT NULL UNIQUE,
  label         text NOT NULL DEFAULT 'mcp',
  expires_at    timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_used_at  timestamptz
);

-- One cart per user. A cart holds dishes from a single restaurant (enforced in code).
CREATE TABLE IF NOT EXISTS cart_items (
  user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  dish_id   text NOT NULL REFERENCES dishes(id),
  quantity  integer NOT NULL CHECK (quantity > 0),
  added_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, dish_id)
);

-- Issued by preview_order, consumed once by place_order.
CREATE TABLE IF NOT EXISTS order_confirmations (
  id                text PRIMARY KEY,
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cart_fingerprint  text NOT NULL,         -- the exact cart that was previewed
  total             integer NOT NULL,
  needs_high_value_ack  boolean NOT NULL,
  needs_budget_ack      boolean NOT NULL,
  expires_at        timestamptz NOT NULL,
  used_at           timestamptz,
  high_value_asked_at  timestamptz,      -- Genie: when it asked the user to re-confirm a large total
  created_at        timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE order_confirmations ADD COLUMN IF NOT EXISTS high_value_asked_at timestamptz;

CREATE TABLE IF NOT EXISTS orders (
  id                 text PRIMARY KEY,
  user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id      text NOT NULL REFERENCES restaurants(id),
  confirmation_id    text NOT NULL UNIQUE REFERENCES order_confirmations(id),
  status             text NOT NULL,
  total              integer NOT NULL,
  delivery_address   text NOT NULL,
  prep_minutes       integer NOT NULL,
  travel_minutes     integer NOT NULL,
  placed_at          timestamptz NOT NULL,
  cancelled_at       timestamptz
);
CREATE INDEX IF NOT EXISTS orders_user_idx ON orders (user_id, placed_at DESC);

CREATE TABLE IF NOT EXISTS order_items (
  order_id  text NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  dish_id   text NOT NULL REFERENCES dishes(id),
  name      text NOT NULL,
  price     integer NOT NULL,
  quantity  integer NOT NULL,
  PRIMARY KEY (order_id, dish_id)
);
`;
