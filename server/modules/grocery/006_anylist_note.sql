-- THE DÉISE (Erik, 2026-12-31): an item can be changed after it's added, on either side. The link remembers the
-- amount last agreed with AnyList as well as the name, so a change on one side is told apart from one on the other.
-- NULL means "not known yet": the next pass takes the wall's amount as agreed, without sending anything.
ALTER TABLE grocery_anylist ADD COLUMN note TEXT;
ALTER TABLE grocery_anylist ADD COLUMN note_known INTEGER NOT NULL DEFAULT 0;
