"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookOpen, Plus, RefreshCw } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { CHECKS, DIRECTIONS, RESULTS, SETUPS, TIMEFRAMES, emptyChecklist, localDay, localDateTime, parseR, summarize, snapshotColumn, type Checklist, type Direction, type Entry, type Plan, type Review, type Result, type Setup, type Slot } from "../_lib/journal";
import { journalStorage, compressSnapshot, type JournalStorage } from "../_lib/storage";
import { SnapshotInput } from "./snapshot-input";

const field = "min-w-0 h-9 w-full rounded-md border border-input bg-background px-2 text-sm";
const noteField = "min-w-0 w-full rounded-md border border-input bg-background p-2 text-sm";
function message(error: unknown) { return error instanceof Error ? error.message : typeof error === "object" && error && "message" in error ? String(error.message) : "Unable to save. Please retry."; }
function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="grid min-w-0 gap-1 text-sm">{label}{children}</label>; }
function Choice<T extends string>({ values, value, onChange, labels }: { values: readonly T[]; value: string; onChange: (value: T) => void; labels?: Record<T, string> }) {
  return <div className="flex flex-wrap gap-2">{values.map(item => <Button key={item} type="button" size="lg" variant={item === value ? "default" : "outline"} aria-pressed={item === value} onClick={() => onChange(item)}>{labels?.[item] ?? item}</Button>)}</div>;
}

export function JournalPage() {
  const client = useMemo(() => createClient(), []);
  const [user, setUser] = useState<string | null>(null);
  const [authError, setAuthError] = useState("");
  useEffect(() => {
    let active = true;
    let changed = false;
    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION") return;
      changed = true;
      if (active) { setUser(session?.user.id ?? null); setAuthError(session ? "" : "Sign in to access the journal."); }
    });
    void client.auth.getUser().then(({ data, error }) => {
      if (!active || changed) return;
      setUser(data.user?.id ?? null);
      setAuthError(error || !data.user ? "Sign in to access the journal." : "");
    }).catch(() => { if (active && !changed) setAuthError("Unable to verify your session."); });
    return () => { active = false; subscription.unsubscribe(); };
  }, [client]);
  if (!user) return <p className="p-4 text-sm" role="status">{authError || "Loading journal…"}</p>;
  return <Journal key={user} user={user} storage={journalStorage(client, user)} />;
}

function Journal({ user, storage }: { user: string; storage: JournalStorage }) {
  const [from, setFrom] = useState(() => { const d = new Date(); d.setDate(d.getDate() - 30); return localDay(d); });
  const [to, setTo] = useState("");
  const [direction, setDirection] = useState("");
  const [setup, setSetup] = useState("");
  const [result, setResult] = useState("");
  const [editor, setEditor] = useState<"new" | Entry | null>(null);
  const [notice, setNotice] = useState("");
  const query = useQuery({ queryKey: ["journal", user, from, to], queryFn: () => storage.list(from, to), refetchOnWindowFocus: true, refetchInterval: 30_000 });
  const entries = (query.data ?? []).filter(e => (!direction || e.direction === direction) && (!setup || e.setup_type === setup) && (!result || e.result === result));
  const stats = summarize(entries);
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) { const day = localDay(new Date(entry.timestamp)); groups.set(day, [...(groups.get(day) ?? []), entry]); }
  const percent = (value: number | null) => value === null ? "—" : `${Math.round(value * 100)}%`;
  function changed(warning = "") { setNotice(warning); void query.refetch(); }
  return (
    <section className="mx-auto grid max-w-5xl gap-4 p-3 sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-2"><div><h1 className="text-2xl font-semibold tracking-tight">Trading Journal</h1><p className="text-sm text-muted-foreground">Plan quickly. Review after the trade.</p></div>
        <div className="flex gap-2"><Button variant="outline" size="lg" disabled={query.isFetching} onClick={() => void query.refetch()}><RefreshCw /> Refresh</Button><Button size="lg" onClick={() => setEditor("new")}><Plus /> New plan</Button></div>
      </header>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[["Entries", String(stats.count)], ["Win rate", percent(stats.winRate)], ["Net R", stats.netR === null ? "—" : `${stats.netR.toFixed(2)} (${stats.recordedR}/${stats.closed})`], ["Plan adherence", percent(stats.adherence)]].map(([label, value]) => <div key={label} className="rounded-md border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-lg font-semibold tabular-nums">{value}</p></div>)}</div>
      <div className="grid grid-cols-2 gap-2 rounded-md border p-3 sm:grid-cols-5">
        <Field label="From"><Input type="date" value={from} onChange={e => setFrom(e.target.value)} /></Field><Field label="Through"><Input type="date" value={to} onChange={e => setTo(e.target.value)} /></Field>
        <Field label="Direction"><select className={field} value={direction} onChange={e => setDirection(e.target.value)}><option value="">All</option>{DIRECTIONS.map(d => <option key={d}>{d}</option>)}</select></Field>
        <Field label="Setup"><select className={field} value={setup} onChange={e => setSetup(e.target.value)}><option value="">All</option>{Object.entries(SETUPS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></Field>
        <Field label="Result"><select className={field} value={result} onChange={e => setResult(e.target.value)}><option value="">All</option>{RESULTS.map(r => <option key={r}>{r}</option>)}</select></Field>
      </div>
      {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
      {query.isError && <p role="alert" className="text-sm text-destructive">{message(query.error)}</p>}
      {query.isPending && <p role="status" className="text-sm">Loading entries…</p>}
      {query.isSuccess && !entries.length && <div className="grid place-items-center gap-2 rounded-md border border-dashed p-8 text-muted-foreground"><BookOpen /><p>No entries in this selection.</p></div>}
      {[...groups].map(([day, rows]) => <div key={day} className="grid gap-2"><h2 className="text-sm font-semibold">{day} · {rows.length} {rows.length === 1 ? "entry" : "entries"}</h2>{rows.map(e => <article key={e.id} className="grid gap-2 rounded-md border p-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><span>{new Date(e.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · {e.instrument} · {e.timeframe}</span><span className="ml-auto">{e.result}{e.realized_r !== null ? ` · ${e.realized_r}R` : ""}</span></div>
        <div className="flex flex-wrap items-center justify-between gap-2"><strong>{e.direction} · {SETUPS[e.setup_type]}</strong><span className="text-xs text-muted-foreground">{Object.values(e.execution_checklist).filter(Boolean).length}/5 checks</span></div>
        {e.note && <p className="whitespace-pre-wrap break-words text-sm">{e.note}</p>}
        <div className="flex flex-wrap items-center gap-2">{e.plan_snapshot_path && <SnapshotView path={e.plan_snapshot_path} storage={storage} label="Plan snapshot" />}{e.result_snapshot_path && <SnapshotView path={e.result_snapshot_path} storage={storage} label="Result snapshot" />}<Button className="ml-auto" size="lg" variant="outline" onClick={() => setEditor(e)}>Review / details</Button></div>
      </article>)}</div>)}
      {editor === "new" && <PlanEditor storage={storage} onClose={() => setEditor(null)} onSaved={changed} />}
      {editor && editor !== "new" && <ReviewEditor key={editor.id} initial={editor} storage={storage} onClose={() => setEditor(null)} onSaved={changed} />}
    </section>
  );
}

function SnapshotView({ path, storage, label }: { path: string; storage: JournalStorage; label: string }) {
  const [open, setOpen] = useState(false);
  const query = useQuery({ queryKey: ["journal-image", path], queryFn: () => storage.signedUrl(path), enabled: open, staleTime: 0, gcTime: 0, refetchInterval: open ? 10 * 60_000 : false });
  return <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button type="button" variant="outline">{label}</Button></DialogTrigger><DialogContent className="sm:max-w-5xl max-h-[90dvh] overflow-auto"><DialogHeader><DialogTitle>{label}</DialogTitle><DialogDescription>Private chart image</DialogDescription></DialogHeader>{query.isError ? <p role="alert">{message(query.error)}</p> : query.data ? <a href={query.data} target="_blank" rel="noreferrer" aria-label="Open full-size snapshot">
    {/* eslint-disable-next-line @next/next/no-img-element -- private signed URL must not use shared optimization cache */}
    <img src={query.data} alt={label} className="max-h-[75dvh] w-full object-contain" /></a> : <p role="status">Loading image…</p>}</DialogContent></Dialog>;
}

function PlanEditor({ storage, onClose, onSaved }: { storage: JournalStorage; onClose: () => void; onSaved: (warning?: string) => void }) {
  const [id] = useState(() => crypto.randomUUID());
  const [timestamp, setTimestamp] = useState(() => localDateTime(new Date()));
  const [instrument, setInstrument] = useState("EURUSD");
  const [timeframe, setTimeframe] = useState<Plan["timeframe"]>("M3");
  const [direction, setDirection] = useState<Direction | "">("");
  const [setup, setSetup] = useState<Setup | "">("");
  const [checks, setChecks] = useState(emptyChecklist);
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [saved, setSaved] = useState<Entry | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  async function submit(event: FormEvent) {
    event.preventDefault(); if (lock.current || !direction || !setup) return;
    lock.current = true; setBusy(true); setError("");
    try {
      const entry = saved ?? await storage.create({ id, timestamp: new Date(timestamp).toISOString(), instrument: instrument.trim().toUpperCase() || "EURUSD", timeframe, direction, setup_type: setup, execution_checklist: checks, note: note.trim() || null });
      setSaved(entry); onSaved();
      if (file) { const result = await storage.attach(entry, "plan", await compressSnapshot(file)); onSaved(result.warning); }
      onClose();
    } catch (error) { setError(message(error)); } finally { lock.current = false; setBusy(false); }
  }
  return <Dialog open onOpenChange={open => { if (!open && !lock.current) onClose(); }}><DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-auto" showCloseButton={!busy}><DialogHeader><DialogTitle>New trade plan</DialogTitle><DialogDescription>Only direction and setup are required.</DialogDescription></DialogHeader><form className="grid gap-3" onSubmit={submit}>
    <fieldset disabled={busy || Boolean(saved)} className="grid gap-3">
      <Field label="Timestamp"><Input type="datetime-local" step="1" value={timestamp} required onChange={e => setTimestamp(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-2"><Field label="Instrument"><Input value={instrument} maxLength={32} onChange={e => setInstrument(e.target.value)} /></Field><Field label="Timeframe"><select className={field} value={timeframe} onChange={e => setTimeframe(e.target.value as Plan["timeframe"])}>{TIMEFRAMES.map(tf => <option key={tf}>{tf}</option>)}</select></Field></div>
      <div className="grid gap-1"><span>Direction</span><Choice values={DIRECTIONS} value={direction} onChange={setDirection} /></div>
      <div className="grid gap-1"><span>Setup</span><Choice values={Object.keys(SETUPS) as Setup[]} value={setup} onChange={setSetup} labels={SETUPS} /></div>
      <div className="grid gap-2"><strong>Execution checklist</strong>{Object.entries(CHECKS).map(([key, label]) => <label className="flex items-center gap-2 py-1" key={key}><input type="checkbox" checked={checks[key as keyof Checklist]} onChange={e => setChecks(old => ({ ...old, [key]: e.target.checked }))} />{label}</label>)}</div>
      <Field label="Note (optional)"><textarea rows={2} className={noteField} maxLength={4000} value={note} onChange={e => setNote(e.target.value)} /></Field>
    </fieldset>
    <SnapshotInput label="Plan snapshot" file={file} onChange={setFile} disabled={busy} />
    {saved && <p role="status" className="text-muted-foreground">Plan saved. You can retry the image or close without it.</p>}{error && <p role="alert" className="text-destructive">{error}</p>}
    <Button size="lg" disabled={busy || !direction || !setup} type="submit">{busy ? "Saving…" : saved ? "Retry snapshot" : "Save plan"}</Button>
  </form></DialogContent></Dialog>;
}

function ReviewEditor({ initial, storage, onClose, onSaved }: { initial: Entry; storage: JournalStorage; onClose: () => void; onSaved: (warning?: string) => void }) {
  const [entry, setEntry] = useState(initial);
  const [result, setResult] = useState<Result>(initial.result);
  const [r, setR] = useState(initial.realized_r === null ? "" : String(initial.realized_r));
  const [followed, setFollowed] = useState(initial.followed_plan === null ? "" : initial.followed_plan ? "yes" : "no");
  const [note, setNote] = useState(initial.review_note ?? "");
  const [files, setFiles] = useState<Record<Slot, File | null>>({ plan: null, result: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  async function run(action: () => Promise<void>) {
    if (lock.current) return; lock.current = true; setBusy(true); setError("");
    try { await action(); } catch (error) { setError(message(error)); onSaved(); } finally { lock.current = false; setBusy(false); }
  }
  function submit(event: FormEvent) {
    event.preventDefault(); void run(async () => {
      const review: Review = { result, realized_r: parseR(r, result), followed_plan: followed ? followed === "yes" : null, review_note: note.trim() || null };
      let current = await storage.review(entry, review);
      setEntry(current); onSaved();
      const warnings: string[] = [];
      for (const slot of ["plan", "result"] as const) {
        const file = files[slot]; if (!file) continue;
        const attached = await storage.attach(current, slot, await compressSnapshot(file));
        current = attached.entry; setEntry(current); setFiles(old => ({ ...old, [slot]: null }));
        if (attached.warning) warnings.push(attached.warning);
        onSaved(warnings.join(" "));
      }
      onClose();
    });
  }
  return <Dialog open onOpenChange={open => { if (!open && !lock.current) onClose(); }}><DialogContent className="sm:max-w-lg max-h-[90dvh] overflow-auto" showCloseButton={!busy}><DialogHeader><DialogTitle>Trade review</DialogTitle><DialogDescription>{entry.direction} · {SETUPS[entry.setup_type]} · {entry.instrument} · {entry.timeframe}</DialogDescription></DialogHeader>
    <div className="grid gap-1 rounded-md border p-3 text-sm"><p>{new Date(entry.timestamp).toLocaleString()}</p>{Object.entries(CHECKS).map(([key, label]) => <p key={key}>{entry.execution_checklist[key as keyof Checklist] ? "✓" : "–"} {label}</p>)}{entry.note && <p className="whitespace-pre-wrap break-words">{entry.note}</p>}</div>
    <form className="grid gap-3" onSubmit={submit}><fieldset disabled={busy} className="grid gap-3">
      <div className="grid gap-1"><span>Result</span><Choice values={RESULTS} value={result} onChange={setResult} /></div>
      <Field label="Realized R (optional)"><Input type="number" step="0.0001" value={r} disabled={result === "PENDING" || result === "SKIPPED"} onChange={e => setR(e.target.value)} /></Field>
      <Field label="Followed plan?"><select className={field} value={followed} onChange={e => setFollowed(e.target.value)}><option value="">Not assessed</option><option value="yes">Yes</option><option value="no">No</option></select></Field>
      <Field label="Review note (optional)"><textarea rows={2} className={noteField} maxLength={4000} value={note} onChange={e => setNote(e.target.value)} /></Field>
      {(["plan", "result"] as const).map(slot => <div key={slot} className="grid gap-2">
        {entry[snapshotColumn(slot)] && <div className="flex flex-wrap gap-2"><SnapshotView path={entry[snapshotColumn(slot)]!} storage={storage} label={`View ${slot} snapshot`} /><Button type="button" variant="destructive" onClick={() => { if (window.confirm(`Remove ${slot} snapshot?`)) void run(async () => { const saved = await storage.detach(entry, slot); setEntry(saved.entry); onSaved(saved.warning); }); }}>Remove image</Button></div>}
        <SnapshotInput label={slot === "plan" ? "Plan snapshot" : "Result snapshot"} file={files[slot]} disabled={busy} onChange={file => setFiles(old => ({ ...old, [slot]: file }))} />
      </div>)}
    </fieldset>{error && <p role="alert" className="text-destructive">{error}</p>}<Button type="submit" size="lg" disabled={busy}>{busy ? "Saving…" : "Save review"}</Button>
    <Button type="button" variant="destructive" disabled={busy} onClick={() => { if (window.confirm("Delete this journal entry and its snapshots?")) void run(async () => { const warning = await storage.remove(entry); onSaved(warning); onClose(); }); }}>Delete entry</Button></form>
  </DialogContent></Dialog>;
}
