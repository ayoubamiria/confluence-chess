CREATE TABLE events (
  id TEXT PRIMARY KEY,
  admin_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  config TEXT NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id),
  config TEXT NOT NULL
);

CREATE TABLE participants (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES events(id),
  name TEXT NOT NULL COLLATE NOCASE,
  token_hash TEXT NOT NULL,
  last_seen INTEGER NOT NULL,
  removed INTEGER NOT NULL DEFAULT 0,
  UNIQUE (event_id, name)
);

CREATE TABLE queue (
  participant_id TEXT PRIMARY KEY REFERENCES participants(id),
  session_id TEXT NOT NULL REFERENCES sessions(id),
  joined_at INTEGER NOT NULL
);

CREATE TABLE rooms (
  code TEXT PRIMARY KEY,
  event_id TEXT REFERENCES events(id),
  session_id TEXT REFERENCES sessions(id),
  white_id TEXT REFERENCES participants(id),
  black_id TEXT REFERENCES participants(id),
  started_at INTEGER,
  finished_at INTEGER,
  payload TEXT NOT NULL
);

CREATE INDEX room_event_results ON rooms(event_id, finished_at);
CREATE INDEX queue_order ON queue(session_id, joined_at);
CREATE INDEX room_running ON rooms(started_at) WHERE finished_at IS NULL;
