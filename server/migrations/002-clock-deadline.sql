ALTER TABLE rooms ADD COLUMN deadline INTEGER;

UPDATE rooms SET deadline = json_extract(payload, '$.since') + CASE json_extract(payload, '$.position.turn')
  WHEN 'w' THEN json_extract(payload, '$.clocks.w') ELSE json_extract(payload, '$.clocks.b') END
WHERE started_at IS NOT NULL AND finished_at IS NULL;

CREATE INDEX room_deadlines ON rooms(deadline) WHERE deadline IS NOT NULL;
