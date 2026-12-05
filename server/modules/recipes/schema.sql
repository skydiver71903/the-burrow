-- THE DÉISE: the family's recipe book (Erik, 2026-12-04).
--
-- Shared household content: one row per recipe for the whole family, like the
-- grocery list. Ingredients and steps are kept as JSON arrays (an ingredient is
-- {"qty": "...", "item": "..."}, a step is a line of text) so a recipe reads
-- back exactly as it was typed or read from the card. `photo` is the media id
-- (server/media.ts, content-addressed) of the original card's picture, if one
-- was taken. Every row exports to recipes/<id>.md and comes back through this
-- module's own restore.

CREATE TABLE recipes (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120 AND title = trim(title)),
  source      TEXT CHECK (source IS NULL OR length(source) BETWEEN 1 AND 60),
  kinds       TEXT NOT NULL DEFAULT '[]',
  time_note   TEXT CHECK (time_note IS NULL OR length(time_note) BETWEEN 1 AND 40),
  serves      TEXT CHECK (serves IS NULL OR length(serves) BETWEEN 1 AND 40),
  ingredients TEXT NOT NULL DEFAULT '[]',
  steps       TEXT NOT NULL DEFAULT '[]',
  notes       TEXT CHECK (notes IS NULL OR length(notes) <= 2000),
  photo       TEXT,
  added_by    TEXT REFERENCES users(id),
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE INDEX recipes_by_title ON recipes (title COLLATE NOCASE);
