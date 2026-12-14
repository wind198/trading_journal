"use client";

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
  const opener = useRef<HTMLButtonElement>(null);
  const newTableButton = useRef<HTMLButtonElement>(null);
  const addItemButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // Defer browser storage access until after hydration.
    const timer = window.setTimeout(() => {
      try {
        setState(parseState(window.localStorage.getItem(STORAGE_KEY)));
      } catch {
        setError("Unable to load saved timetables. Check browser storage and reload.");
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const table = state?.tables.find(({ id }) => id === state.activeId);

  function commit(next: State) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setState(next);
      setEditor(null);
      setError("");
    } catch {
      setError("Unable to save. Check browser storage and try again.");
    }
  }

  function open(event: MouseEvent<HTMLButtonElement>, next: Editor) {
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
    if (!editor || !state) return;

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
            disabled={!table}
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
          disabled={!state}
          onClick={(event) => open(event, { kind: "table", rename: false, name: "" })}
        >
          <Plus /> New timetable
        </Button>
      </div>

      {!editor && error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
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
                aria-label="Rename timetable"
                title="Rename timetable"
                onClick={(event) => open(event, { kind: "table", rename: true, name: table.name })}
              >
                <Pencil />
              </Button>
              <Button
                size="icon"
                variant="ghost"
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
                      aria-label={`Edit ${item.title}`}
                      title="Edit activity"
                      onClick={(event) => open(event, { kind: "item", item })}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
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
          if (!isOpen) {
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

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <DialogClose asChild>
                <Button variant="outline" type="button">
                  Cancel
                </Button>
              </DialogClose>
              <Button variant={deleting ? "destructive" : "default"} type="submit">
                {deleting ? "Delete" : "Save"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
