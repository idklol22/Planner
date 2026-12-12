-- GG-01: goal groups. Written from the app spec, NOT deployed by that change.
--
-- Goal groups and the goals inside them stay local to the device (like the
-- persistent category goals themselves, which have no hub table). The only
-- synced piece is the link from a task to its group, so the same task object
-- can be recognised as grouped on the other device:
--
--   * nullable, no default change for existing rows (they read as NULL =
--     "not in a group", exactly how the app treated them before GG-01);
--   * apply this migration BEFORE deploying a hub function build that maps
--     `goalGroupId` -> `goal_group_id` (supabase/functions/hub/pg-store.ts),
--     otherwise task pushes would reference a missing column.

ALTER TABLE task ADD COLUMN IF NOT EXISTS goal_group_id TEXT;
