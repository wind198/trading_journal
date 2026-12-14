"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { IMAGE_TYPES, MAX_IMAGE } from "../_lib/storage";

export function SnapshotInput({ label, file, onChange, disabled }: { label: string; file: File | null; onChange: (file: File | null) => void; disabled: boolean }) {
  const id = useId();
  const preview = useRef<HTMLImageElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    if (preview.current) preview.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);
  function choose(value?: File) {
    if (!value || disabled) return;
    if (!IMAGE_TYPES.includes(value.type) || !value.size || value.size > MAX_IMAGE) { setError("Choose a PNG, JPEG or WebP up to 5 MB"); return; }
    setError("");
    onChange(value);
  }
  return (
    <div className="grid gap-2 rounded-md border border-dashed p-3" tabIndex={disabled ? -1 : 0} aria-label={`${label}: paste or drop an image here`}
      onPaste={event => { const image = Array.from(event.clipboardData.files).find(f => f.type.startsWith("image/")); if (image) { event.preventDefault(); choose(image); } }}
      onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); choose(event.dataTransfer.files[0]); }}>
      <label htmlFor={id} className="text-sm font-medium">{label} (optional)</label>
      <input id={id} type="file" accept={IMAGE_TYPES.join(",")} disabled={disabled} onChange={event => { choose(event.target.files?.[0]); event.target.value = ""; }} className="max-w-full text-sm" />
      <p className="text-xs text-muted-foreground">Paste or drop a screenshot here, or choose a file.</p>
      {file && <div className="grid gap-1">
        {/* eslint-disable-next-line @next/next/no-img-element -- local object URL, no remote optimization */}
        <img ref={preview} alt="Selected snapshot preview" className="max-h-44 w-full rounded object-contain" />
        <Button type="button" variant="ghost" disabled={disabled} onClick={() => onChange(null)}>Clear selection</Button>
      </div>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
