-- SPDX-License-Identifier: Apache-2.0
-- Read only the campaign named by the private Rust test report.
\set ON_ERROR_STOP on
BEGIN READ ONLY;
WITH rooms AS (
  SELECT room_id, epoch, seq, snapshot::jsonb AS snap, winner
    FROM egs_rooms WHERE :'campaign' ~ '^campaign-[0-9a-f]{32}$'
      AND room_id LIKE :'campaign' || '-%'
), events AS (
  SELECT e.* FROM egs_events e JOIN rooms USING (room_id)
), views AS (
  SELECT key, value, winner, snap FROM rooms, LATERAL jsonb_each(snap->'frame'->'views')
)
SELECT
  (SELECT count(*) FROM rooms) AS games,
  (SELECT count(*) FROM rooms WHERE epoch=2 AND seq=4) AS recovered,
  (SELECT count(*) FROM rooms WHERE winner='p1') AS p1,
  (SELECT count(*) FROM rooms WHERE winner='p2') AS p2,
  (SELECT count(*) FROM events) AS events,
  (SELECT count(*) FROM events WHERE seq=4 AND epoch=2) AS before_write,
  (SELECT count(*) FROM events WHERE seq=4 AND epoch=1) AS lost_reply,
  (SELECT count(*) FROM rooms, LATERAL jsonb_object_keys(snap->'receipts')) AS accepted,
  (SELECT count(*) FROM egs_refusals JOIN rooms USING (room_id)) AS refused,
  (SELECT count(*) FROM egs_results a JOIN rooms r USING (room_id)
    WHERE a.points=1 AND a.winner=r.winner) AS correct_awards,
  (SELECT sum(points) FROM egs_results JOIN rooms USING (room_id)) AS points,
  (SELECT count(*) FROM egs_outbox JOIN rooms USING (room_id) WHERE delivered_at IS NULL) AS pending,
  (SELECT count(*) FROM views) AS views,
  (SELECT count(*) FROM views WHERE value->>'seat'=key AND value->>'winner'=winner AND
    CASE WHEN key='spectator' THEN value->'actions'='[]'::jsonb AND NOT (value ? 'lastChoice')
         ELSE value->'lastChoice'=snap->'frame'->'state'->'lastChoices'->key END) AS consistent_views;
COMMIT;
