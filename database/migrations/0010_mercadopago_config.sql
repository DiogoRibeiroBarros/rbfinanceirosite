CREATE TABLE IF NOT EXISTS mercadopago_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  access_token_enc TEXT,
  webhook_secret_enc TEXT,
  notification_url TEXT,
  pix_enabled INTEGER NOT NULL DEFAULT 1,
  card_enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
