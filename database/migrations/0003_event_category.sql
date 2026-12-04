-- Al-Falaah: event category.
--
-- Upgrade for databases created before events had a category. Each event is
-- either "islamic" (a date in the Islamic calendar) or "masjid" (something this
-- masjid is holding). Existing events become "islamic".
--
-- 0001 and 0002 already include the column for a new database, so every
-- statement here is safe to run again.

ALTER TABLE islamic_events
    ADD COLUMN IF NOT EXISTS category VARCHAR(16) DEFAULT 'islamic' NOT NULL;

ALTER TABLE islamic_events DROP CONSTRAINT IF EXISTS ck_islamic_events_category;
ALTER TABLE islamic_events
    ADD CONSTRAINT ck_islamic_events_category CHECK (category IN ('islamic', 'masjid'));

-- Columns are granted one by one, so the new one has to be added to the list.
GRANT SELECT (category) ON islamic_events TO anon, authenticated;
