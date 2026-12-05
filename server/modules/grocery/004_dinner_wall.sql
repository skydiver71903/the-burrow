-- THE DÉISE: a dinner can be set at the kitchen wall (from a recipe's "Make it tonight's dinner").
--
-- The wall has no login, so a line set there has no person: `via` gains 'wall' and `set_by` may be
-- NULL, but only for a line set at the wall. SQLite cannot change a CHECK in place, so the table is
-- rebuilt with every row kept.

CREATE TABLE grocery_dinners_next (
  day    TEXT PRIMARY KEY
           CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-1][0-9]-[0-3][0-9]'),
  dish   TEXT NOT NULL
           CHECK (length(dish) BETWEEN 1 AND 60 AND dish = trim(dish)),
  via    TEXT NOT NULL CHECK (via IN ('phone', 'voice', 'wall')),
  set_by TEXT REFERENCES users(id),
  set_at TEXT NOT NULL,
  CHECK ((via = 'wall') = (set_by IS NULL))
);

INSERT INTO grocery_dinners_next (day, dish, via, set_by, set_at)
  SELECT day, dish, via, set_by, set_at FROM grocery_dinners;

DROP TABLE grocery_dinners;
ALTER TABLE grocery_dinners_next RENAME TO grocery_dinners;
