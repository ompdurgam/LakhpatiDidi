-- Add compact photo_key references, lock-free hh_code sequence, and performance indexes
-- for 6.7L+ household scale (keeps legacy didi_photo for zero-downtime migration).

-- migrate:up
ALTER TABLE tbl_households
  ADD COLUMN photo_key VARCHAR(120) NULL AFTER didi_photo,
  ADD KEY ix_households_mobile (mobile),
  ADD KEY ix_households_stats (village_id, is_pld, surveyed_at, lifecycle_status, current_annual_income);

ALTER TABLE tbl_surveys
  ADD COLUMN photo_key VARCHAR(120) NULL AFTER didi_photo;

CREATE TABLE tbl_sequences (
  name     VARCHAR(40)     NOT NULL,
  next_val BIGINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (name)
) ENGINE=InnoDB;

INSERT INTO tbl_sequences (name, next_val)
SELECT 'hh_code', COALESCE(MAX(CAST(SUBSTRING_INDEX(hh_code, '-', -1) AS UNSIGNED)), 0)
FROM tbl_households
ON DUPLICATE KEY UPDATE next_val = GREATEST(next_val, VALUES(next_val));

-- migrate:down
DROP TABLE IF EXISTS tbl_sequences;

ALTER TABLE tbl_surveys
  DROP COLUMN photo_key;

ALTER TABLE tbl_households
  DROP INDEX ix_households_stats,
  DROP INDEX ix_households_mobile,
  DROP COLUMN photo_key;
