-- Scale indexes across high-volume tables, OTP purpose isolation, and atomic app_code sequence.

-- migrate:up
ALTER TABLE tbl_applications
  ADD KEY ix_app_status_sla (status, sla_due_on),
  ADD KEY ix_app_household_status (household_id, status),
  ADD KEY ix_app_received (received_on),
  ADD KEY ix_app_sanction_date (sanction_date),
  ADD KEY ix_app_delivered (delivered_on);

ALTER TABLE tbl_application_events
  ADD KEY ix_events_app_type (application_id, event_type);

ALTER TABLE tbl_entitlement_gaps
  ADD KEY ix_gaps_hh_status (household_id, status),
  ADD KEY ix_gaps_status_scheme (status, scheme_id),
  ADD KEY ix_gaps_identified (identified_on),
  ADD KEY ix_gaps_closed (closed_on);

ALTER TABLE tbl_households
  ADD KEY ix_households_surveyed_id (surveyed_at, id),
  ADD KEY ix_households_village_code (village_id, hh_code);

ALTER TABLE tbl_monthly_income_entries
  ADD KEY ix_monthly_month_hh (month, household_id);

ALTER TABLE tbl_surveys
  ADD KEY ix_surveys_surveyor_status (surveyor_id, status);

ALTER TABLE master_users
  ADD KEY ix_users_role_status_loc (role, status, district_id, block_id, village_id);

ALTER TABLE tbl_audit_logs
  ADD KEY ix_audit_created_id (created_at, id);

ALTER TABLE tbl_user_sessions
  ADD KEY ix_sessions_expires (expires_at),
  ADD KEY ix_sessions_user_revoked (user_id, revoked_at);

ALTER TABLE tbl_otp_requests
  ADD COLUMN purpose ENUM('login','consent') NOT NULL DEFAULT 'login' AFTER mobile,
  DROP INDEX ix_otp_mobile_created,
  ADD KEY ix_otp_mobile_purpose_created (mobile, purpose, created_at),
  ADD KEY ix_otp_expires (expires_at);

ALTER TABLE tbl_notification_deliveries
  ADD KEY ix_deliveries_status_created (status, created_at);

INSERT INTO tbl_sequences (name, next_val)
SELECT 'app_code', COALESCE(MAX(CAST(SUBSTRING(app_code, 5) AS UNSIGNED)), 260000)
FROM tbl_applications
ON DUPLICATE KEY UPDATE next_val = GREATEST(next_val, VALUES(next_val));

-- migrate:down
DELETE FROM tbl_sequences WHERE name = 'app_code';

ALTER TABLE tbl_notification_deliveries
  DROP INDEX ix_deliveries_status_created;

ALTER TABLE tbl_otp_requests
  DROP INDEX ix_otp_expires,
  DROP INDEX ix_otp_mobile_purpose_created,
  ADD KEY ix_otp_mobile_created (mobile, created_at),
  DROP COLUMN purpose;

ALTER TABLE tbl_user_sessions
  DROP INDEX ix_sessions_user_revoked,
  DROP INDEX ix_sessions_expires;

ALTER TABLE tbl_audit_logs
  DROP INDEX ix_audit_created_id;

ALTER TABLE master_users
  DROP INDEX ix_users_role_status_loc;

ALTER TABLE tbl_surveys
  DROP INDEX ix_surveys_surveyor_status;

ALTER TABLE tbl_monthly_income_entries
  DROP INDEX ix_monthly_month_hh;

ALTER TABLE tbl_households
  DROP INDEX ix_households_village_code,
  DROP INDEX ix_households_surveyed_id;

ALTER TABLE tbl_entitlement_gaps
  DROP INDEX ix_gaps_closed,
  DROP INDEX ix_gaps_identified,
  DROP INDEX ix_gaps_status_scheme,
  DROP INDEX ix_gaps_hh_status;

ALTER TABLE tbl_application_events
  DROP INDEX ix_events_app_type;

ALTER TABLE tbl_applications
  DROP INDEX ix_app_delivered,
  DROP INDEX ix_app_sanction_date,
  DROP INDEX ix_app_received,
  DROP INDEX ix_app_household_status,
  DROP INDEX ix_app_status_sla;
