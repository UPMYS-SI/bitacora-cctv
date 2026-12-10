-- Additive migration: reapplying never replaces existing inventory or reviews.
CREATE TABLE IF NOT EXISTS inventory (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  document TEXT NOT NULL CHECK (json_valid(document)),
  version INTEGER NOT NULL DEFAULT 0 CHECK (version >= 0)
);

INSERT OR IGNORE INTO inventory (id, document, version)
VALUES (1, '{"buildings":[]}', 0);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY NOT NULL,
  review_date TEXT NOT NULL UNIQUE,
  responsible TEXT NOT NULL,
  created_at TEXT NOT NULL,
  entries TEXT NOT NULL CHECK (json_valid(entries)),
  total INTEGER NOT NULL CHECK (total > 0),
  failures INTEGER NOT NULL CHECK (failures >= 0 AND failures <= total)
);
