CREATE TABLE entities (user_id TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (user_id, kind, id));
--> statement-breakpoint
CREATE INDEX entities_owner_kind_time ON entities(user_id, kind, updated_at);
--> statement-breakpoint
CREATE TABLE chat_requests (user_id TEXT NOT NULL, id TEXT NOT NULL, hash TEXT NOT NULL, status TEXT NOT NULL, conversation_id TEXT NOT NULL, result TEXT, created_at TEXT NOT NULL, PRIMARY KEY (user_id, id));
--> statement-breakpoint
CREATE INDEX chat_requests_rate ON chat_requests(user_id, created_at);
--> statement-breakpoint
CREATE TABLE chat_locks (user_id TEXT NOT NULL, conversation_id TEXT NOT NULL, expires_at INTEGER NOT NULL, PRIMARY KEY (user_id, conversation_id));
--> statement-breakpoint
CREATE TABLE usage (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, request_id TEXT NOT NULL, provider TEXT NOT NULL, model TEXT NOT NULL, input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0, raw TEXT NOT NULL, created_at TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX usage_owner ON usage(user_id, created_at);
