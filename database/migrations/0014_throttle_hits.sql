CREATE TABLE throttle_hits (
  key TEXT NOT NULL,
  hit_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX throttle_hits_key_at ON throttle_hits (key, hit_at);
CREATE INDEX throttle_hits_at ON throttle_hits (hit_at);

GRANT SELECT ON throttle_hits TO app_reader;
GRANT INSERT, DELETE ON throttle_hits TO app_writer;
