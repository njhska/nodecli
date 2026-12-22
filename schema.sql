CREATE TABLE IF NOT EXISTS nodecli_conversations (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 title text NOT NULL,
 model text NOT NULL,
 system_prompt text NOT NULL DEFAULT '',
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS nodecli_messages (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 conversation_id bigint NOT NULL REFERENCES nodecli_conversations(id) ON DELETE CASCADE,
 role text NOT NULL CHECK (role IN ('user','model')),
 content text NOT NULL,
 model text NOT NULL,
 input_tokens integer, output_tokens integer, thinking_tokens integer, total_tokens integer,
 google_search_used boolean,
 metadata jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS nodecli_history ON nodecli_messages(conversation_id,id);
