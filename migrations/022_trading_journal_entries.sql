BEGIN;

-- Additive: leave the legacy trading_journal table untouched.
CREATE TABLE public.trading_journal_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  "timestamp" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  instrument TEXT NOT NULL DEFAULT 'EURUSD' CHECK (length(instrument) BETWEEN 1 AND 32),
  timeframe TEXT NOT NULL DEFAULT 'M3' CHECK (timeframe IN ('M1','M3','M5','M15','M30','H1','H4','D1')),
  direction TEXT NOT NULL CHECK (direction IN ('BUY','SELL')),
  setup_type TEXT NOT NULL CHECK (setup_type IN ('SUB_IMPULSE','C_WAVE')),
  execution_checklist JSONB NOT NULL DEFAULT '{"resistance":false,"divergence":false,"trigger":false,"wave":false,"invalidation":false}'::jsonb CHECK (
    jsonb_typeof(execution_checklist) = 'object' AND
    execution_checklist ?& ARRAY['resistance','divergence','trigger','wave','invalidation'] AND
    jsonb_typeof(execution_checklist->'resistance') = 'boolean' AND
    jsonb_typeof(execution_checklist->'divergence') = 'boolean' AND
    jsonb_typeof(execution_checklist->'trigger') = 'boolean' AND
    jsonb_typeof(execution_checklist->'wave') = 'boolean' AND
    jsonb_typeof(execution_checklist->'invalidation') = 'boolean'
  ),
  note TEXT CHECK (length(note) <= 4000),
  result TEXT NOT NULL DEFAULT 'PENDING' CHECK (result IN ('PENDING','WIN','LOSS','BREAKEVEN','SKIPPED')),
  realized_r NUMERIC(10,4),
  followed_plan BOOLEAN,
  review_note TEXT CHECK (length(review_note) <= 4000),
  plan_snapshot_path TEXT,
  result_snapshot_path TEXT,
  revision UUID NOT NULL DEFAULT gen_random_uuid(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (result NOT IN ('PENDING','SKIPPED') OR realized_r IS NULL),
  CHECK (plan_snapshot_path IS NULL OR plan_snapshot_path LIKE user_id::text || '/' || id::text || '/plan-%'),
  CHECK (result_snapshot_path IS NULL OR result_snapshot_path LIKE user_id::text || '/' || id::text || '/result-%')
);
CREATE INDEX trading_journal_entries_owner_time_idx ON public.trading_journal_entries (user_id, "timestamp" DESC, id DESC);
ALTER TABLE public.trading_journal_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trading_journal_entries FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.trading_journal_entries TO authenticated;
CREATE POLICY journal_read ON public.trading_journal_entries FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
CREATE POLICY journal_insert ON public.trading_journal_entries FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY journal_update ON public.trading_journal_entries FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY journal_delete ON public.trading_journal_entries FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('trading-journal-snapshots', 'trading-journal-snapshots', false, 5242880, ARRAY['image/png','image/jpeg','image/webp']);
CREATE POLICY journal_snapshot_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'trading-journal-snapshots' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
CREATE POLICY journal_snapshot_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'trading-journal-snapshots' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
CREATE POLICY journal_snapshot_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'trading-journal-snapshots' AND (storage.foldername(name))[1] = (SELECT auth.uid())::text);
-- Objects are immutable; replacement uploads a new path instead of overwriting.
COMMIT;
