-- Store captured Didi photo (compressed JPEG/PNG/WebP data URL) on households and surveys.

-- migrate:up
ALTER TABLE tbl_households
  ADD COLUMN didi_photo MEDIUMTEXT NULL AFTER mobile;

ALTER TABLE tbl_surveys
  ADD COLUMN didi_photo MEDIUMTEXT NULL AFTER consent_method;

-- migrate:down
ALTER TABLE tbl_surveys
  DROP COLUMN didi_photo;

ALTER TABLE tbl_households
  DROP COLUMN didi_photo;
