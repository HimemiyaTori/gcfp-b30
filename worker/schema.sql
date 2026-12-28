-- 由 Better Auth 1.6.23 配置生成
create table "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null);

create table "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);

create table "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);

create table "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);

create table "rateLimit" ("id" text not null primary key, "key" text not null unique, "count" integer not null, "lastRequest" bigint not null);

create index "session_userId_idx" on "session" ("userId");

create index "account_userId_idx" on "account" ("userId");

create index "verification_identifier_idx" on "verification" ("identifier");

CREATE UNIQUE INDEX verification_identifier_unique ON verification(identifier);

CREATE TABLE account_limits (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
);
CREATE INDEX account_limits_expiry ON account_limits(expires_at);

CREATE TABLE email_send_budgets (
    key TEXT PRIMARY KEY,
    used INTEGER NOT NULL DEFAULT 0,
    resets_at INTEGER NOT NULL
);
CREATE TABLE email_send_attempts (
    id TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    provider_id TEXT
);
CREATE INDEX email_send_attempts_created ON email_send_attempts(created_at);

CREATE TABLE account_avatars (
    user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
    data BLOB NOT NULL,
    version TEXT NOT NULL
);

CREATE TABLE nintendo_bindings (
    user_id TEXT PRIMARY KEY REFERENCES user(id) ON DELETE CASCADE,
    nintendo_account_id TEXT UNIQUE,
    binding_id TEXT NOT NULL,
    generation INTEGER NOT NULL,
    nickname TEXT,
    avatar_url TEXT,
    credentials TEXT,
    coral_cache TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'unbound')),
    consent_version TEXT NOT NULL,
    next_allowed_at INTEGER NOT NULL DEFAULT 0,
    last_checked_at INTEGER
);
CREATE TABLE nintendo_auth_flows (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL REFERENCES session(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
);
CREATE INDEX nintendo_auth_flows_user ON nintendo_auth_flows(user_id);
CREATE INDEX nintendo_auth_flows_expiry ON nintendo_auth_flows(expires_at);
CREATE TABLE nintendo_binding_migrations (
    user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    migration_id TEXT NOT NULL,
    binding_id TEXT NOT NULL,
    PRIMARY KEY (user_id, migration_id)
);

CREATE TABLE account_registrations (
    email TEXT PRIMARY KEY,
    code_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL,
    ticket_hash TEXT,
    ticket_expires_at INTEGER
);
CREATE INDEX account_registrations_expiry ON account_registrations(expires_at);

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

-- 仅在条件更新确实推进代次时清理数据，任何删除失败都会回滚整个事务
CREATE TRIGGER reset_account_history AFTER UPDATE OF epoch ON account_state
WHEN NEW.epoch > OLD.epoch
BEGIN
    DELETE FROM album_items WHERE user_id = NEW.user_id;
    DELETE FROM score_history WHERE user_id = NEW.user_id;
    DELETE FROM mutation_receipts WHERE user_id = NEW.user_id;
END;
