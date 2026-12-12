-- THE DÉISE (Erik, 2026-12-12): which wall grocery item is which item on the family's AnyList "Store" list.
-- A sync cache, not part of the export: AnyList holds its own items, and a restore re-matches by name.
CREATE TABLE grocery_anylist (
  item_id    TEXT PRIMARY KEY REFERENCES grocery_items(id),
  uid        TEXT,
  summary    TEXT NOT NULL,
  synced_at  TEXT NOT NULL
);
CREATE INDEX grocery_anylist_uid ON grocery_anylist (uid);
