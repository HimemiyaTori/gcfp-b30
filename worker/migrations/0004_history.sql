CREATE TABLE account_state (
    user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
    epoch INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE score_history (
    user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    history_key TEXT NOT NULL,
    payload TEXT NOT NULL CHECK(json_valid(payload)),
    chart_id TEXT GENERATED ALWAYS AS (json_extract(payload,'$.chartId')) STORED,
    imported_at INTEGER GENERATED ALWAYS AS (json_extract(payload,'$.importedAt')) STORED,
    deleted_at INTEGER GENERATED ALWAYS AS (json_extract(payload,'$.deletedAt')) STORED,
    PRIMARY KEY(user_id, history_key)
);
CREATE INDEX history_latest ON score_history(user_id,chart_id,deleted_at,imported_at,history_key);
CREATE TABLE mutation_receipts (
    user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    mutation_id TEXT NOT NULL,
    digest TEXT NOT NULL,
    result TEXT NOT NULL,
    attempt TEXT NOT NULL,
    PRIMARY KEY(user_id, mutation_id)
);
CREATE INDEX receipts_by_user ON mutation_receipts(user_id);
CREATE TABLE album_items (
    user_id TEXT NOT NULL,
    nintendo_id TEXT NOT NULL,
    media_id TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    history_key TEXT NOT NULL,
    PRIMARY KEY(user_id,nintendo_id,media_id),
    UNIQUE(user_id,nintendo_id,content_hash),
    FOREIGN KEY(user_id,history_key) REFERENCES score_history(user_id,history_key) ON DELETE CASCADE
);
