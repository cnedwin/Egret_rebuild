-- SPDX-License-Identifier: Apache-2.0
-- Serialize first boot when several nodes install the schema together.
SELECT pg_advisory_xact_lock(1701278323, 1);

CREATE TABLE IF NOT EXISTS egs_rooms (
    room_id text PRIMARY KEY CHECK (room_id <> ''),
    build_hash text NOT NULL CHECK (build_hash <> ''),
    owner text NOT NULL,
    epoch bigint NOT NULL DEFAULT 0 CHECK (epoch >= 0),
    lease_until timestamptz NOT NULL DEFAULT '-infinity',
    seq bigint NOT NULL DEFAULT 0 CHECK (seq >= 0),
    snapshot jsonb,
    winner text,
    CHECK ((seq = 0) = (snapshot IS NULL))
);

-- Created only for opt-in multiplayer rooms. No migration of v1 room rows.
CREATE TABLE IF NOT EXISTS egs_room_layouts (
    room_id text PRIMARY KEY REFERENCES egs_rooms ON DELETE CASCADE,
    layout jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS egs_events (
    room_id text NOT NULL REFERENCES egs_rooms ON DELETE CASCADE,
    seq bigint NOT NULL CHECK (seq > 0),
    epoch bigint NOT NULL CHECK (epoch > 0),
    event jsonb NOT NULL,
    event_hash bytea NOT NULL,
    snapshot_hash bytea NOT NULL,
    PRIMARY KEY (room_id, seq)
);

-- Successful commands are append-only. Ticks never rewrite earlier receipts.
-- The current snapshot authenticates the count, each digest covers room, key and value.
CREATE TABLE IF NOT EXISTS egs_receipts (
    room_id text NOT NULL REFERENCES egs_rooms ON DELETE CASCADE,
    command_key text NOT NULL CHECK (command_key <> ''),
    receipt jsonb NOT NULL CHECK (jsonb_typeof(receipt) = 'array' AND jsonb_array_length(receipt) = 3),
    receipt_hash bytea NOT NULL,
    PRIMARY KEY (room_id, command_key)
);

-- The preview runs one match per room. Its unique award key is stable across epochs.
CREATE TABLE IF NOT EXISTS egs_results (
    room_id text PRIMARY KEY REFERENCES egs_rooms ON DELETE CASCADE,
    winner text NOT NULL CHECK (winner <> ''),
    points integer NOT NULL DEFAULT 1 CHECK (points > 0)
);

-- A rejected action has no game transition. Persist its receipt separately
-- so the same command cannot turn into a success after another player acts.
CREATE TABLE IF NOT EXISTS egs_refusals (
    room_id text NOT NULL REFERENCES egs_rooms ON DELETE CASCADE,
    command_key text NOT NULL,
    receipt jsonb NOT NULL,
    PRIMARY KEY (room_id, command_key)
);

-- A consumer can retry delivery with room_id as the idempotency key.
CREATE TABLE IF NOT EXISTS egs_outbox (
    room_id text PRIMARY KEY REFERENCES egs_results ON DELETE CASCADE,
    delivered_at timestamptz
);
