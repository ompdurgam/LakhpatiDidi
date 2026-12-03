-- Admin-controlled AI / LLM provider configuration (Local vs Claude vs Gemini).

-- migrate:up
CREATE TABLE master_ai_settings (
  id             TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  provider       ENUM('local', 'claude', 'gemini') NOT NULL DEFAULT 'local',
  model          VARCHAR(100) NOT NULL DEFAULT 'llama3.2:3b',
  local_endpoint VARCHAR(255) NOT NULL DEFAULT 'http://127.0.0.1:11434',
  api_key        VARCHAR(255) NULL,
  enabled        TINYINT(1)   NOT NULL DEFAULT 1,
  updated_by     INT UNSIGNED NULL,
  updated_at     TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_ai_updated_by FOREIGN KEY (updated_by) REFERENCES master_users (id)
) ENGINE=InnoDB;

INSERT INTO master_ai_settings (id, provider, model, local_endpoint, enabled)
VALUES (1, 'local', 'llama3.2:3b', 'http://127.0.0.1:11434', 1);

-- migrate:down
DROP TABLE IF EXISTS master_ai_settings;
