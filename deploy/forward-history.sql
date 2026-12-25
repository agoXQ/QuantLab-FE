-- Run with psql -XqAt -v ON_ERROR_STOP=1. Only counts, dates and digests leave the DB.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '10s';
SET LOCAL TIME ZONE 'UTC';
WITH history AS (
  SELECT a.status AS state,
    (SELECT count(*) FROM forward_snapshots WHERE account_id=a.id) AS snapshots,
    (SELECT count(*) FROM forward_orders WHERE account_id=a.id) AS orders,
    (SELECT count(*) FROM forward_fills WHERE account_id=a.id) AS fills,
    (SELECT json_agg(day ORDER BY day) FROM forward_daily WHERE account_id=a.id) AS days,
    encode(sha256(convert_to(jsonb_build_array(
      a,
      (SELECT to_jsonb(s) FROM forward_snapshots s WHERE account_id=a.id),
      (SELECT jsonb_agg(o ORDER BY seq) FROM forward_orders o WHERE account_id=a.id),
      (SELECT jsonb_agg(f ORDER BY seq) FROM forward_fills f WHERE account_id=a.id),
      (SELECT jsonb_agg(d ORDER BY day) FROM forward_daily d WHERE account_id=a.id)
    )::text, 'UTF8')), 'hex') AS digest
  FROM forward_accounts a WHERE a.status='stopped'
)
SELECT coalesce(json_agg(history), '[]') FROM history;
ROLLBACK;
