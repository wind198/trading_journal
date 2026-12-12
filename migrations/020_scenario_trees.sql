BEGIN;

CREATE TABLE public.scenario_trees (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  tree JSONB NOT NULL CHECK (
    jsonb_typeof(tree) = 'object'
    AND tree @> '{"version": 1}'::jsonb
    AND CASE WHEN jsonb_typeof(tree -> 'nodes') = 'array'
        THEN jsonb_array_length(tree -> 'nodes') <= 500
        ELSE FALSE
    END
  ),
  revision UUID NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE public.scenario_trees ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.scenario_trees FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.scenario_trees TO authenticated;

CREATE POLICY "Users view their own scenario tree"
  ON public.scenario_trees FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users create their own scenario tree"
  ON public.scenario_trees FOR INSERT TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

CREATE POLICY "Users update their own scenario tree"
  ON public.scenario_trees FOR UPDATE TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

COMMIT;
