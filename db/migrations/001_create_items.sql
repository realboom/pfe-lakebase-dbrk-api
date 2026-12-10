-- Migration 001. Applied once at startup and recorded in app.schema_versions.
-- Never edit an applied migration; add the next numbered file instead.
CREATE TABLE app.items (
    item_id     VARCHAR(30)  PRIMARY KEY,
    name        VARCHAR(200) NOT NULL,
    category    VARCHAR(50)  NULL,
    status      VARCHAR(20)  NOT NULL DEFAULT 'active',
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);

CREATE TABLE app.item_scores (
    score_id    BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    item_id     VARCHAR(30)   NOT NULL REFERENCES app.items (item_id),
    score_type  VARCHAR(50)   NOT NULL,
    score       NUMERIC(8, 3) NOT NULL,
    scored_on   DATE          NOT NULL,
    comments    TEXT          NULL
);

CREATE INDEX ix_item_scores_item_id ON app.item_scores (item_id);
