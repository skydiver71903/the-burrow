-- THE DÉISE (Erik, 2026-12-12): the family's animals. Family without logins: a card on Family Cards and,
-- with a birthday, "<name>'s birthday" on the calendar every year. Added and changed by a parent.
CREATE TABLE deise_pets (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('dog','cat','other')),
  pronoun     TEXT NOT NULL CHECK (pronoun IN ('he','she')),
  birthday    TEXT,
  sort        INTEGER NOT NULL DEFAULT 100,
  created_at  TEXT NOT NULL
);
