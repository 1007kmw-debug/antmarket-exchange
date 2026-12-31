CREATE TABLE IF NOT EXISTS traders (
  id TEXT PRIMARY KEY,
  day_key TEXT NOT NULL,
  nickname TEXT NOT NULL DEFAULT '익명개미',
  equity INTEGER NOT NULL,
  max_mult REAL NOT NULL,
  betrayals INTEGER NOT NULL,
  bankruptcies INTEGER NOT NULL,
  title TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_traders_equity
  ON traders (day_key, equity DESC, max_mult DESC);

CREATE INDEX IF NOT EXISTS idx_traders_betrayals
  ON traders (day_key, betrayals DESC, equity DESC);

CREATE INDEX IF NOT EXISTS idx_traders_bankruptcies
  ON traders (day_key, bankruptcies DESC, equity ASC);
