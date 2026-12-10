-- Migration 002. Request/processing log written by the API.
-- requested_by = the Databricks identity that called the API (from the Apps X-Forwarded-Email header).
CREATE TABLE app.app_logs (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    date_of_entry   TIMESTAMPTZ  NOT NULL DEFAULT now(),
    correlation_id  VARCHAR(50)  NOT NULL,
    item_id         VARCHAR(30)  NULL,
    level           VARCHAR(16)  NOT NULL DEFAULT 'Information',
    message         TEXT         NOT NULL,
    json            TEXT         NULL,
    requested_by    VARCHAR(255) NULL
);

CREATE INDEX ix_app_logs_correlation_id ON app.app_logs (correlation_id);
