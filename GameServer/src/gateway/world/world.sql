-- SPDX-License-Identifier: Apache-2.0
-- No shared rows with the v1 room protocol. A deployment owns its database.
CREATE TABLE IF NOT EXISTS egs_world_owner (
  realm text PRIMARY KEY, epoch bigint NOT NULL, snapshot jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS egs_encounter (
  id text PRIMARY KEY, origin text NOT NULL, destination text NOT NULL,
  players jsonb NOT NULL, originals jsonb NOT NULL, outcome jsonb,
  phase text NOT NULL CHECK (phase IN ('offered','running','finished','aborted','cancelled','returned'))
);
CREATE TABLE IF NOT EXISTS egs_world_reward (
  encounter text NOT NULL REFERENCES egs_encounter(id),
  realm text NOT NULL, player bigint NOT NULL,
  PRIMARY KEY (encounter,player)
);
CREATE INDEX IF NOT EXISTS egs_world_by_player ON egs_world_reward (realm, player);
CREATE TABLE IF NOT EXISTS egs_world_outbox (
  id text PRIMARY KEY REFERENCES egs_encounter(id),
  realm text NOT NULL, payload jsonb NOT NULL, lease text,
  available timestamptz NOT NULL DEFAULT now(), attempts bigint NOT NULL DEFAULT 0,
  delivered boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS egs_world_pending ON egs_world_outbox (realm, available, id) WHERE NOT delivered;
