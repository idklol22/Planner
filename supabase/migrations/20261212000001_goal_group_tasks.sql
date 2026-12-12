-- GG-01: goal groups. Written from the app spec, NOT deployed by that change.
--
-- Review 8 resolution: the goal-group link is LOCAL-ONLY, like goal groups
-- and the goals inside them. The hub function (supabase/functions/hub/
-- pg-store.ts) does not reference `goal_group_id` at all, and a source test
-- (`goalGroups-ui.test.ts`) asserts that — so there is NO deploy ordering to
-- enforce: deploying the hub function before or after this migration cannot
-- break task sync, because neither side needs this column.
--
-- This migration is retained only so a database that already applied the
-- earlier version keeps its (unused, nullable) column harmlessly. It adds:
--   * nullable, no default change for existing rows (they read as NULL =
--     "not in a group", exactly how the app treated them before GG-01).

ALTER TABLE task ADD COLUMN IF NOT EXISTS goal_group_id TEXT;
