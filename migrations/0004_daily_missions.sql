-- Preserve rowid: MarketHub replays committed trades in ledger order.
CREATE TABLE ledger_entries_v4 (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id),
  type TEXT NOT NULL CHECK(type IN ('seed','open','add','half_close','close','tp','sl','liquidation','delist_shield','delist_loss','delist_short','rescue','mission_reward')),
  coin_id TEXT, season INTEGER, amount_delta INTEGER NOT NULL,
  balance_after INTEGER NOT NULL CHECK(balance_after >= 0),
  meta_json TEXT NOT NULL, idempotency_key TEXT UNIQUE,
  created_at INTEGER NOT NULL
);

INSERT INTO ledger_entries_v4(rowid,id,user_id,type,coin_id,season,amount_delta,balance_after,meta_json,idempotency_key,created_at)
SELECT rowid,id,user_id,type,coin_id,season,amount_delta,balance_after,meta_json,idempotency_key,created_at
FROM ledger_entries;

DROP TRIGGER IF EXISTS seed_wallet;
DROP TABLE ledger_entries;
ALTER TABLE ledger_entries_v4 RENAME TO ledger_entries;
CREATE INDEX IF NOT EXISTS ledger_user ON ledger_entries(user_id,created_at DESC);

CREATE TRIGGER IF NOT EXISTS seed_wallet AFTER INSERT ON wallets
BEGIN
  INSERT INTO wallet_stats(user_id,created_at) VALUES(NEW.user_id,NEW.updated_at);
  INSERT INTO ledger_entries(id,user_id,type,amount_delta,balance_after,meta_json,created_at)
    VALUES('seed:'||NEW.user_id,NEW.user_id,'seed',NEW.cash,NEW.cash,'{}',unixepoch(NEW.updated_at)*1000);
END;

CREATE TABLE user_daily_missions (
  user_id TEXT NOT NULL REFERENCES users(id),
  day_key TEXT NOT NULL,
  mission_id TEXT NOT NULL CHECK(mission_id IN ('sl_set','scale_in','win_streak_3','delist_survive')),
  progress INTEGER NOT NULL CHECK(progress BETWEEN 0 AND target),
  target INTEGER NOT NULL CHECK(target > 0),
  win_streak INTEGER NOT NULL DEFAULT 0 CHECK(win_streak >= 0),
  completed_at INTEGER,
  claimed_at INTEGER,
  claim_id TEXT,
  reward_beans INTEGER NOT NULL CHECK(reward_beans > 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,day_key,mission_id),
  CHECK((claimed_at IS NULL AND claim_id IS NULL) OR
        (claimed_at IS NOT NULL AND claim_id IS NOT NULL AND completed_at IS NOT NULL))
);
CREATE INDEX positions_season_results ON user_positions(coin_id,season,user_id,realized_pnl)
  WHERE status IN ('closed','liquidated');
