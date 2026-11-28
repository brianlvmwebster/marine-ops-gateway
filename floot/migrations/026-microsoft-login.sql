-- Standalone Microsoft login state; do not apply to Floot.
CREATE TABLE IF NOT EXISTS microsoft_login_states (
 state_hash text PRIMARY KEY CHECK(length(state_hash)=43),
 expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS microsoft_login_states_expiry ON microsoft_login_states(expires_at);
