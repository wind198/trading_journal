BEGIN;
CREATE TABLE public.time_tables (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  state JSONB NOT NULL CHECK (
    jsonb_typeof(state) = 'object' AND state @> '{"version": 1}'::jsonb
    AND COALESCE(jsonb_typeof(state -> 'tables') = 'array', FALSE)
    AND COALESCE(jsonb_typeof(state -> 'activeId') IN ('string', 'null'), FALSE)
  ),
  revision UUID NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE public.time_tables ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.time_tables FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.time_tables TO authenticated;
CREATE POLICY "Users view own timetables" ON public.time_tables FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);
CREATE POLICY "Users create own timetables" ON public.time_tables FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);
CREATE POLICY "Users update own timetables" ON public.time_tables FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
COMMIT;
