import type { createClient } from "@/lib/supabase/client";
import { parseTree, type ScenarioNode } from "./scenarios";

export async function openCloudScenarioTree(
  supabase: ReturnType<typeof createClient>,
  userId: string,
) {
  const row = () =>
    supabase.from("scenario_trees").select("tree, revision").eq("user_id", userId).maybeSingle();
  const { data, error } = await row();
  if (error) throw error;
  let revision: string | null = data?.revision ?? null;
  let attempt: { nodes: ScenarioNode[]; revision: string } | undefined;
  return {
    nodes: data ? parseTree(JSON.stringify(data.tree)) : [],
    async save(nodes: ScenarioNode[]) {
      if (attempt?.nodes !== nodes) attempt = { nodes, revision: crypto.randomUUID() };
      const payload = {
        tree: { version: 1, nodes },
        revision: attempt.revision,
        updated_at: new Date().toISOString(),
      };
      const result = revision
        ? await supabase
            .from("scenario_trees")
            .update(payload)
            .eq("user_id", userId)
            .eq("revision", revision)
            .select("revision")
            .maybeSingle()
        : await supabase
            .from("scenario_trees")
            .insert({ ...payload, user_id: userId })
            .select("revision")
            .single();
      if (result.error && result.error.code !== "23505") throw result.error;
      if (!result.data) {
        // A retry can arrive after the previous write committed and its response was lost.
        const saved = await row();
        if (saved.error) throw saved.error;
        if (saved.data?.revision !== payload.revision) throw new ScenarioConflict();
      }
      revision = payload.revision;
      attempt = undefined;
    },
  };
}

export class ScenarioConflict extends Error {}
