import type { createClient } from "@/lib/supabase/client";
import { dateBounds, snapshotColumn, type Entry, type Plan, type Review, type Slot } from "./journal";

type Client = ReturnType<typeof createClient>;
const TABLE = "trading_journal_entries";
export const BUCKET = "trading-journal-snapshots";
export const MAX_IMAGE = 5 * 1024 * 1024;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
export class Conflict extends Error { constructor() { super("This entry changed on another device. Reopen it to continue."); } }

export function journalStorage(client: Client, user: string) {
  const bucket = client.storage.from(BUCKET);
  const read = async (id: string): Promise<Entry | null> => {
    const { data, error } = await client.from(TABLE).select("*").eq("user_id", user).eq("id", id).maybeSingle();
    if (error) throw error;
    return data as Entry | null;
  };
  async function update(entry: Entry, patch: Partial<Entry>): Promise<Entry> {
    const revision = crypto.randomUUID();
    const { data, error } = await client.from(TABLE).update({ ...patch, revision, updated_at: new Date().toISOString() })
      .eq("user_id", user).eq("id", entry.id).eq("revision", entry.revision).select("*").maybeSingle();
    if (error || !data) {
      // A response can be lost after commit. Confirm by revision before reporting failure.
      const current = await read(entry.id);
      if (current?.revision === revision) return current;
      if (error) throw error;
      throw new Conflict();
    }
    return data as Entry;
  }
  async function cleanup(paths: string[]) {
    if (!paths.length) return "";
    try {
      const { error } = await bucket.remove(paths);
      if (error) throw error;
      return "";
    } catch { return "Record saved, but old image cleanup failed. See journal deployment notes."; }
  }
  return {
    async list(from: string, to: string): Promise<Entry[]> {
      const { start, end } = dateBounds(from, to);
      const rows: Entry[] = [];
      const size = 200;
      for (let offset = 0; ; offset += size) {
        let query = client.from(TABLE).select("*").eq("user_id", user);
        if (start) query = query.gte("timestamp", start);
        if (end) query = query.lt("timestamp", end);
        const { data, error } = await query.order("timestamp", { ascending: false }).order("id", { ascending: false }).range(offset, offset + size - 1);
        if (error) throw error;
        rows.push(...(data as Entry[]));
        if (data.length < size) return rows;
      }
    },
    async create(plan: Plan): Promise<Entry> {
      const { data, error } = await client.from(TABLE).insert({ ...plan, user_id: user }).select("*").single();
      if (error) {
        const existing = await read(plan.id);
        // Stable client ID prevents duplicate trades on retry after a lost response.
        if (existing && existing.timestamp && +new Date(existing.timestamp) === +new Date(plan.timestamp) && existing.instrument === plan.instrument && existing.timeframe === plan.timeframe && existing.direction === plan.direction && existing.setup_type === plan.setup_type && existing.note === plan.note && Object.keys(plan.execution_checklist).every(k => existing.execution_checklist[k as keyof Plan["execution_checklist"]] === plan.execution_checklist[k as keyof Plan["execution_checklist"]])) return existing;
        throw error;
      }
      return data as Entry;
    },
    review: (entry: Entry, review: Review) => update(entry, review),
    async attach(entry: Entry, slot: Slot, blob: Blob) {
      if (!IMAGE_TYPES.includes(blob.type) || blob.size > MAX_IMAGE || !blob.size) throw Error("Choose a PNG, JPEG or WebP image up to 5 MB");
      const column = snapshotColumn(slot);
      const extension = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
      const path = `${user}/${entry.id}/${slot}-${crypto.randomUUID()}.${extension}`;
      const { error } = await bucket.upload(path, blob, { contentType: blob.type, upsert: false });
      if (error) throw error;
      let saved: Entry;
      try { saved = await update(entry, { [column]: path }); }
      catch (error) {
        // Do not remove the new object if the database commit is uncertain.
        if (error instanceof Conflict) await cleanup([path]);
        throw error;
      }
      return { entry: saved, warning: await cleanup(entry[column] ? [entry[column]] : []) };
    },
    async detach(entry: Entry, slot: Slot) {
      const column = snapshotColumn(slot);
      const saved = await update(entry, { [column]: null });
      return { entry: saved, warning: await cleanup(entry[column] ? [entry[column]] : []) };
    },
    async signedUrl(path: string) {
      const { data, error } = await bucket.createSignedUrl(path, 15 * 60);
      if (error) throw error;
      return data.signedUrl;
    },
    async remove(entry: Entry) {
      const { data, error } = await client.from(TABLE).delete().eq("user_id", user).eq("id", entry.id).eq("revision", entry.revision).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Conflict();
      return cleanup([entry.plan_snapshot_path, entry.result_snapshot_path].filter((path): path is string => Boolean(path)));
    },
  };
}
export type JournalStorage = ReturnType<typeof journalStorage>;

export async function compressSnapshot(file: File): Promise<Blob> {
  if (!IMAGE_TYPES.includes(file.type) || !file.size || file.size > MAX_IMAGE) throw Error("Choose a PNG, JPEG or WebP image up to 5 MB");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1920 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", 0.86));
    return blob && IMAGE_TYPES.includes(blob.type) && blob.size < file.size ? blob : file;
  } finally { URL.revokeObjectURL(url); }
}
