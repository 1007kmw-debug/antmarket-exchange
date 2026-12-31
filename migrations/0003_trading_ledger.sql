-- Keep wallets.cash as the only cash balance, including for existing sessions.
CREATE TABLE IF NOT EXISTS wallet_stats (
  user_id TEXT PRIMARY KEY NOT NULL REFERENCES wallets(user_id),
  realized_pnl INTEGER NOT NULL DEFAULT 0,
  win_count INTEGER NOT NULL DEFAULT 0,
  loss_count INTEGER NOT NULL DEFAULT 0,
  rescue_count INTEGER NOT NULL DEFAULT 0,
  last_rescue_at INTEGER,
  created_at TEXT NOT NULL
);
CREATE VIEW IF NOT EXISTS user_wallets AS
  SELECT w.user_id, w.cash AS cash_beans, w.version, s.realized_pnl, s.win_count,
         s.loss_count, s.rescue_count, s.last_rescue_at, s.created_at, w.updated_at
  FROM wallets w JOIN wallet_stats s ON s.user_id=w.user_id;

CREATE TABLE IF NOT EXISTS user_positions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  coin_id TEXT NOT NULL,
  season INTEGER NOT NULL,
  side TEXT NOT NULL CHECK(side IN ('long','short')),
  leverage INTEGER NOT NULL CHECK(leverage IN (1,3,5,10,20)),
  margin_beans INTEGER NOT NULL CHECK(margin_beans > 0),
  entry_price REAL NOT NULL CHECK(entry_price > 0),
  liq_price REAL, tp_price REAL, sl_price REAL,
  status TEXT NOT NULL CHECK(status IN ('open','closed','liquidated','delisted')),
  exit_price REAL, realized_pnl INTEGER NOT NULL DEFAULT 0, close_reason TEXT,
  opened_at INTEGER NOT NULL, closed_at INTEGER, updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_open_position ON user_positions(user_id,coin_id) WHERE status='open';
CREATE INDEX IF NOT EXISTS positions_user ON user_positions(user_id,status);
CREATE INDEX IF NOT EXISTS positions_coin ON user_positions(coin_id,status);

CREATE TABLE IF NOT EXISTS ledger_entries (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK(type IN ('seed','open','add','half_close','close','tp','sl','liquidation','delist_shield','delist_loss','delist_short','rescue')),
  coin_id TEXT, season INTEGER, amount_delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL CHECK(balance_after >= 0),
  meta_json TEXT NOT NULL, idempotency_key TEXT UNIQUE,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ledger_user ON ledger_entries(user_id,created_at DESC);

CREATE TRIGGER IF NOT EXISTS seed_wallet AFTER INSERT ON wallets
BEGIN
  INSERT INTO wallet_stats(user_id,created_at) VALUES(NEW.user_id,NEW.updated_at);
  INSERT INTO ledger_entries(id,user_id,type,amount_delta,balance_after,meta_json,created_at)
    VALUES('seed:'||NEW.user_id,NEW.user_id,'seed',NEW.cash,NEW.cash,'{}',unixepoch(NEW.updated_at)*1000);
END;

INSERT OR IGNORE INTO wallet_stats(user_id,created_at) SELECT user_id,updated_at FROM wallets;
INSERT OR IGNORE INTO ledger_entries(id,user_id,type,amount_delta,balance_after,meta_json,created_at)
  SELECT 'seed:'||user_id,user_id,'seed',cash,cash,'{}',unixepoch(updated_at)*1000 FROM wallets;
