CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email_global ON users(lower(email));
