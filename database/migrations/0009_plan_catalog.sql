CREATE TABLE IF NOT EXISTS plan_catalog (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  amount_cents INTEGER NOT NULL DEFAULT 0,
  duration_days INTEGER,
  perpetual INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  permissions_json TEXT NOT NULL DEFAULT '{}',
  limits_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
INSERT OR IGNORE INTO plan_catalog (code,name,amount_cents,duration_days,perpetual,active,permissions_json,limits_json,created_at,updated_at) VALUES
 ('FREE','Free',0,30,0,1,'{"dashboard":true,"entries":true,"accounts":true,"cards":true,"reports":true}','{"entries":50,"accounts":1,"cards":1,"devices":1}',datetime('now'),datetime('now')),
 ('PRO','Pro',0,30,0,1,'{"dashboard":true,"entries":true,"accounts":true,"cards":true,"investments":true,"loans":true,"reports":true}','{"entries":500,"accounts":5,"cards":5,"devices":5}',datetime('now'),datetime('now')),
 ('BUSINESS','Business',0,30,0,1,'{"dashboard":true,"entries":true,"accounts":true,"cards":true,"investments":true,"loans":true,"subscriptions":true,"reports":true}','{"entries":-1,"accounts":-1,"cards":-1,"devices":20}',datetime('now'),datetime('now')),
 ('VIP','VIP',0,NULL,1,1,'{"all":true}','{"all":true}',datetime('now'),datetime('now'));
