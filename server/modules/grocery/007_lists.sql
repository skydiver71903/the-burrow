-- THE DÉISE (Erik, 2026-12-31: "is there a way to choose which list i am looking at"): the family's AnyList lists,
-- found in Home Assistant, each shown on the Déise or not, one of them the main list (the home board's card and
-- Ingredients' "add to Groceries"). Each item belongs to one list; '' is the one list a house without AnyList has.
ALTER TABLE grocery_items ADD COLUMN list TEXT NOT NULL DEFAULT '';
CREATE INDEX grocery_items_list ON grocery_items (list, state);
CREATE TABLE grocery_lists (
  entity_id  TEXT PRIMARY KEY,
  name       TEXT NOT NULL,
  shown      INTEGER NOT NULL DEFAULT 1,
  is_main    INTEGER NOT NULL DEFAULT 0,
  sort       INTEGER NOT NULL DEFAULT 0,
  seen_at    TEXT NOT NULL
);
