-- THE DÉISE (Erik, 2026-12-14: "Can we make it so I can add a photo for everyone? … everyone in the family
-- and or animal"): a photo on each family card. A picture is a media id (server/media.ts).
ALTER TABLE deise_pets ADD COLUMN photo TEXT;
CREATE TABLE deise_portraits (
  user_id     TEXT PRIMARY KEY,
  media_id    TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
