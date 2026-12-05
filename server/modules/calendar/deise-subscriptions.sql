-- THE DÉISE: the subscribed calendars' instances (subscriptions.ts): the
-- family's iCloud calendars and the two venues. A copy, replaced on every
-- read and re-read within minutes of a restart, so it is never exported
-- (NOT_IN_THE_EXPORT). Same shape as calendar_events, with a free feed id.

CREATE TABLE deise_cal_events (
  id TEXT PRIMARY KEY,
  feed_id TEXT NOT NULL,
  title TEXT NOT NULL,
  location TEXT,
  all_day INTEGER NOT NULL CHECK (all_day IN (0, 1)),
  start_at INTEGER,
  end_at INTEGER,
  start_date TEXT,
  end_date TEXT,
  updated_at TEXT NOT NULL,
  CHECK (
    (all_day = 1 AND start_date IS NOT NULL AND end_date IS NOT NULL AND start_at IS NULL AND end_at IS NULL)
    OR
    (all_day = 0 AND start_at IS NOT NULL AND end_at IS NOT NULL AND start_date IS NULL AND end_date IS NULL)
  )
);
CREATE INDEX deise_cal_events_timed ON deise_cal_events (start_at, end_at);
CREATE INDEX deise_cal_events_all_day ON deise_cal_events (start_date, end_date);
CREATE INDEX deise_cal_events_feed ON deise_cal_events (feed_id);
