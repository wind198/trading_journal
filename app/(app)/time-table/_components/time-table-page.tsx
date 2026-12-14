"use client";

import { createClient } from "@/lib/supabase/client";
import { openCloudTimeTable, TimeTableConflict } from "../_lib/cloud-storage";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DAYS,
  NAME_LIMIT,
  NOTES_LIMIT,
  STORAGE_KEY,
  TITLE_LIMIT,
  itemError,
  parseState,
  removeTable,
  saveTable,
  sortedItems,
  validName,
  type Day,
  type Item,
  type State,
} from "../_lib/time-table";

type Editor =
  | { kind: "table"; name: string; rename: boolean }
  | { kind: "item"; item: Item }
  | { kind: "delete-table" }
  | { kind: "delete-item"; item: Item };

const fieldClass =
  "h-9 min-w-0 rounded-md border border-input bg-background px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50";

export function TimeTablePage() {
  const [state, setState] = useState<State | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [canImport, setCanImport] = useState(false);
  const [hasLocal, setHasLocal] = useState(false);
  const storage = useRef<Awaited<ReturnType<typeof openCloudTimeTable>> | null>(null);
  const locked = useRef(false);
  const editing = useRef(false);
  const pending = useRef<State | null>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const newTableButton = useRef<HTMLButtonElement>(null);
  const addItemButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let disposed = false;
    async function refresh() {
      if (locked.current || editing.current || pending.current) return;
      locked.current = true;
      setBusy(true);
      try {
        const cloud = await openCloudTimeTable(createClient());
        if (disposed) return;
        storage.current = cloud;
        setState(cloud.state);
        setCanImport(!cloud.exists);
        try {
          setHasLocal(parseState(window.localStorage.getItem(STORAGE_KEY)).tables.length > 0);
        } catch { setHasLocal(false); }
        setError("");
      } catch {
        if (!disposed) setError("Unable to load cloud timetables. Refresh to retry.");
      } finally {
        locked.current = false;
        if (!disposed) setBusy(false);
      }
    }
    const timer = window.setTimeout(() => void refresh(), 0);
    window.addEventListener("focus", refresh);
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 30_000);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  const table = state?.tables.find(({ id }) => id === state.activeId);

  async function commit(next: State) {
    if (locked.current || !storage.current) return;
    locked.current = true;
    pending.current = next;
    setUnsaved(true);
    setBusy(true);
    try {
      await storage.current.save(next);
      setState(next);
      setCanImport(false);
      setEditor(null);
      editing.current = false;
      pending.current = null;
      setUnsaved(false);
      setError("");
    } catch (error) {
      setError(error instanceof TimeTableConflict
        ? "Another device changed your timetable. Reload the page to get the latest version before editing again."
        : "Unable to save to Supabase. Retry the same change or reload the page.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function importLocal() {
    if (!canImport || locked.current) return;
    try {
      const local = parseState(window.localStorage.getItem(STORAGE_KEY));
      if (local.tables.length && window.confirm("Import this browser’s timetables into your signed-in account?")) {
        void commit(local);
      }
    } catch { setError("Invalid local timetable data. No cloud data was changed."); }
  }

  function open(event: MouseEvent<HTMLButtonElement>, next: Editor) {
    if (locked.current || pending.current) return;
    editing.current = true;
    opener.current = event.currentTarget;
    setError("");
    setEditor(next);
  }

  function updateItem(changes: Partial<Item>) {
    if (editor?.kind === "item") {
      setEditor({ ...editor, item: { ...editor.item, ...changes } });
      setError("");
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || !state || locked.current) return;
    if (pending.current) { void commit(pending.current); return; }

    if (editor.kind === "table") {
      const name = editor.name.trim();
      if (!validName(name)) {
        setError("Enter a timetable name of 1–100 characters.");
        return;
      }
      commit(
        saveTable(
          state,
          editor.rename && table
            ? { ...table, name }
            : { id: crypto.randomUUID(), name, items: [] },
        ),
      );
      return;
    }
    if (!table) return;

    switch (editor.kind) {
      case "item": {
        const item = {
          ...editor.item,
          title: editor.item.title.trim(),
        };
        const validationError = itemError(item);
        if (validationError) {
          setError(validationError);
          return;
        }
        const items = item.id
          ? table.items.map((entry) => (entry.id === item.id ? item : entry))
          : [...table.items, { ...item, id: crypto.randomUUID() }];
        commit(saveTable(state, { ...table, items }));
        break;
      }
      case "delete-table":
        commit(removeTable(state, table.id));
        break;
      case "delete-item":
        commit(
          saveTable(state, {
            ...table,
            items: table.items.filter(({ id }) => id !== editor.item.id),
          }),
        );
        break;
    }
  }

  const deleting = editor?.kind === "delete-table" || editor?.kind === "delete-item";
  const dialogTitle =
    editor?.kind === "table"
      ? editor.rename
        ? "Rename timetable"
        : "New timetable"
      : editor?.kind === "item"
        ? editor.item.id
          ? "Edit activity"
          : "Add activity"
        : editor?.kind === "delete-table"
          ? "Delete timetable"
          : "Delete activity";

  return (
    <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6 sm:px-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Time Table</h1>
        <p className="text-sm text-muted-foreground">Plan recurring activities.</p>
      </header>

      <div className="flex flex-wrap items-end gap-2">
        <div className="grid w-full min-w-0 gap-2 sm:w-64">
          <Label htmlFor="timetable-select">Timetable</Label>
          <select
            id="timetable-select"
            className={fieldClass}
            value={state?.activeId ?? ""}
            disabled={!table || busy || unsaved}
            onChange={(event) => {
              if (state) commit({ ...state, activeId: event.target.value });
            }}
          >
            {!table && <option value="">No timetables</option>}
            {state?.tables.map(({ id, name }) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </div>
        <Button
          ref={newTableButton}
          className="h-9"
          variant="outline"
          disabled={!state || busy || unsaved}
          onClick={(event) => open(event, { kind: "table", rename: false, name: "" })}
        >
          <Plus /> New timetable
        </Button>
      </div>

      <p role="status" className="text-sm text-muted-foreground">
        {busy ? "Syncing with Supabase…" : state ? "Cloud timetables" : "Not loaded"}
      </p>
      {canImport && hasLocal && (
        <Button variant="outline" disabled={busy || unsaved} onClick={importLocal}>
          Import timetables from this browser
        </Button>
      )}
      {!editor && error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {!editor && error && unsaved && (
        <Button variant="outline" disabled={busy} onClick={() => { if (pending.current) void commit(pending.current); }}>Retry save</Button>
      )}
      {!state && !error && (
        <p role="status" className="text-sm text-muted-foreground">
          Loading timetables…
        </p>
      )}
      {state && !table && (
        <p className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">
          Create a timetable to start planning recurring activities.
        </p>
      )}
      {table && (
        <section
          aria-labelledby="selected-timetable"
          className="min-w-0 rounded-md border bg-card text-card-foreground"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b p-4">
            <div className="min-w-0 flex-1">
              <h2 id="selected-timetable" className="text-lg font-semibold wrap-anywhere">
                {table.name}
              </h2>
              <p className="text-sm text-muted-foreground">
                {table.items.length} {table.items.length === 1 ? "activity" : "activities"} ·
                24-hour schedule
              </p>
            </div>
            <div className="flex gap-1">
              <Button
                size="icon"
                variant="ghost"
                disabled={busy || unsaved}
                aria-label="Rename timetable"
                title="Rename timetable"
                onClick={(event) => open(event, { kind: "table", rename: true, name: table.name })}
              >
                <Pencil />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                disabled={busy || unsaved}
                aria-label="Delete timetable"
                title="Delete timetable"
                onClick={(event) => open(event, { kind: "delete-table" })}
              >
                <Trash2 />
              </Button>
            </div>
          </div>

          {table.items.length ? (
            <ul aria-label="Activities" className="divide-y">
              {sortedItems(table.items).map((item) => (
                <li
                  key={item.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 p-4 sm:grid-cols-[8rem_minmax(0,1fr)_auto]"
                >
                  <div className="text-sm">
                    <p className="text-xs text-muted-foreground">{item.day}</p>
                    <p className="tabular-nums">
                      <time>{item.start}</time> – <time>{item.end}</time>
                    </p>
                  </div>
                  <div className="col-span-2 row-start-2 min-w-0 text-sm wrap-anywhere sm:col-span-1 sm:row-start-1 sm:col-start-2">
                    <p className="font-medium">{item.title}</p>
                    {item.notes && (
                      <p className="whitespace-pre-wrap text-muted-foreground">{item.notes}</p>
                    )}
                  </div>
                  <div className="col-start-2 row-start-1 flex gap-1 sm:col-start-3">
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={busy || unsaved}
                      aria-label={`Edit ${item.title}`}
                      title="Edit activity"
                      onClick={(event) => open(event, { kind: "item", item })}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      disabled={busy || unsaved}
                      aria-label={`Delete ${item.title}`}
                      title="Delete activity"
                      onClick={(event) => open(event, { kind: "delete-item", item })}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="p-4 text-sm text-muted-foreground">No activities yet.</p>
          )}

          <div className="border-t p-4">
            <Button
              ref={addItemButton}
              disabled={busy || unsaved}
              className="h-9"
              onClick={(event) =>
                open(event, {
                  kind: "item",
                  item: {
                    id: "",
                    title: "",
                    day: "Every day",
                    start: "09:00",
                    end: "10:00",
                    notes: "",
                  },
                })
              }
            >
              <Plus /> Add item
            </Button>
          </div>
        </section>
      )}

      <Dialog
        open={editor !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen && !locked.current && !pending.current) {
            editing.current = false;
            setEditor(null);
            setError("");
          }
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const target = opener.current?.isConnected
              ? opener.current
              : (addItemButton.current ?? newTableButton.current);
            target?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{dialogTitle}</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {editor?.kind === "delete-table"
                ? `Delete “${table?.name}” and all its activities?`
                : editor?.kind === "delete-item"
                  ? `Delete “${editor.item.title}” from this timetable?`
                  : editor?.kind === "item"
                    ? "Choose when this activity repeats."
                    : "Enter a name for this schedule."}
            </DialogDescription>
          </DialogHeader>

          <form noValidate onSubmit={submit} className="grid gap-4">
            <fieldset disabled={busy || unsaved} className="grid gap-4">
            {editor?.kind === "table" && (
              <div className="grid gap-2">
                <Label htmlFor="timetable-name">Name</Label>
                <Input
                  id="timetable-name"
                  required
                  maxLength={NAME_LIMIT}
                  value={editor.name}
                  onChange={(event) => {
                    setEditor({ ...editor, name: event.target.value });
                    setError("");
                  }}
                />
              </div>
            )}
            {editor?.kind === "item" && (
              <>
                <div className="grid gap-2">
                  <Label htmlFor="activity-title">Activity</Label>
                  <Input
                    id="activity-title"
                    required
                    maxLength={TITLE_LIMIT}
                    value={editor.item.title}
                    onChange={(event) => updateItem({ title: event.target.value })}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="activity-day">Day</Label>
                  <select
                    id="activity-day"
                    className={fieldClass}
                    value={editor.item.day}
                    onChange={(event) => updateItem({ day: event.target.value as Day })}
                  >
                    {DAYS.map((day) => (
                      <option key={day}>{day}</option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid min-w-0 gap-2">
                    <Label htmlFor="activity-start">Start</Label>
                    <Input
                      id="activity-start"
                      type="time"
                      required
                      value={editor.item.start}
                      onChange={(event) => updateItem({ start: event.target.value })}
                    />
                  </div>
                  <div className="grid min-w-0 gap-2">
                    <Label htmlFor="activity-end">End</Label>
                    <Input
                      id="activity-end"
                      type="time"
                      required
                      value={editor.item.end}
                      onChange={(event) => updateItem({ end: event.target.value })}
                    />
                  </div>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="activity-notes">Notes</Label>
                  <textarea
                    id="activity-notes"
                    className={`${fieldClass} min-h-16 py-2`}
                    maxLength={NOTES_LIMIT}
                    value={editor.item.notes}
                    onChange={(event) => updateItem({ notes: event.target.value })}
                  />
                </div>
              </>
            )}

            </fieldset>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <DialogClose asChild>
                <Button variant="outline" type="button" disabled={busy || unsaved}>
                  Cancel
                </Button>
              </DialogClose>
              <Button variant={deleting ? "destructive" : "default"} type="submit" disabled={busy}>
                {busy ? "Saving…" : unsaved ? "Retry save" : deleting ? "Delete" : "Save"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
