import type { createClient } from "@/lib/supabase/client";
import { parseState, type State } from "./time-table";

export class TimeTableConflict extends Error {}

export async function openCloudTimeTable(supabase: ReturnType<typeof createClient>) {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || !auth.user) throw new Error("Sign in to access timetables.");
  const userId = auth.user.id;
  const row = () => supabase.from("time_tables").select("state, revision").eq("user_id", userId).maybeSingle();
  const { data, error } = await row();
  if (error) throw error;
  let revision: string | null = data?.revision ?? null;
  let attempt: { serialized: string; revision: string } | undefined;
  return {
    state: parseState(data ? JSON.stringify(data.state) : null),
    exists: Boolean(data),
    async save(state: State) {
      const serialized = JSON.stringify(state);
      parseState(serialized);
      if (attempt?.serialized !== serialized) attempt = { serialized, revision: crypto.randomUUID() };
      const payload = { state, revision: attempt.revision, updated_at: new Date().toISOString() };
      const result = revision
        ? await supabase.from("time_tables").update(payload).eq("user_id", userId).eq("revision", revision).select("revision").maybeSingle()
        : await supabase.from("time_tables").insert({ ...payload, user_id: userId }).select("revision").single();
      if (result.error && result.error.code !== "23505") throw result.error;
      if (!result.data) {
        const saved = await row();
        if (saved.error) throw saved.error;
        if (saved.data?.revision !== payload.revision) throw new TimeTableConflict();
      }
      revision = payload.revision;
      attempt = undefined;
    },
  };
}
