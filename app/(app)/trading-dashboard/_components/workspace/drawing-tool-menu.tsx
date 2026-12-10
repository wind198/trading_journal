"use client";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Pencil, Ruler, Check, MousePointer2 } from "lucide-react";
import { TOOLS, MARKER_TOOLS, getDrawingToolDefinition } from "./drawing-tool-catalog";
import type { FavoriteTools } from "../../_lib/workspace/favorite-tools";
import type { DrawingMode } from "../../_lib/workspace/drawing-control";
import type { PaneId } from "../../_lib/workspace/workspace-layout";

export function DrawingToolMenu({
  paneId,
  mode,
  onMode,
  favorites,
  onToggleFavorites,
  onEditFavorites,
  disabled,
}: {
  paneId: PaneId;
  mode: DrawingMode;
  onMode: (mode: DrawingMode) => void;
  favorites: FavoriteTools;
  onToggleFavorites: () => void;
  onEditFavorites: () => void;
  disabled?: boolean;
}) {
  const active = mode.kind !== "idle";
  const definition = mode.kind === "draw" ? getDrawingToolDefinition(mode.tool) : undefined;
  const label =
    mode.kind === "measure"
      ? "Measure"
      : mode.kind === "draw"
        ? (definition?.label ?? "Marker")
        : "Drawing tools";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant={active ? "default" : "ghost"}
          size="icon-sm"
          className="size-9"
          disabled={disabled}
          aria-label={label + " — " + paneId.toUpperCase()}
          title={label + " — " + paneId.toUpperCase()}
        >
          {mode.kind === "measure" ? (
            <Ruler />
          ) : mode.kind === "draw" ? (
            (() => {
              const Icon = definition?.icon ?? Pencil;
              return <Icon />;
            })()
          ) : (
            <Pencil />
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="workspace-drawing-menu max-h-[min(70dvh,28rem)] overflow-y-auto overscroll-contain"
      >
        <DropdownMenuItem onSelect={onToggleFavorites}>
          {favorites.visible ? "Hide favorites" : "Show favorites"}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onEditFavorites}>Customize</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Draw on {paneId.toUpperCase()}</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => onMode({ kind: "idle" })}>
          <MousePointer2 />
          Cursor / cancel
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onMode({ kind: "measure" })}>
          <Ruler />
          Measure{mode.kind === "measure" && <Check className="ml-auto" />}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {TOOLS.map(({ tool, label, icon: Icon }) => (
          <DropdownMenuItem key={tool} onSelect={() => onMode({ kind: "draw", tool })}>
            <Icon />
            {label}
            {mode.kind === "draw" && mode.tool === tool && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Markers</DropdownMenuLabel>
        {MARKER_TOOLS.map(({ tool, label, icon: Icon }) => (
          <DropdownMenuItem key={tool} onSelect={() => onMode({ kind: "draw", tool })}>
            <Icon />
            {label}
            {mode.kind === "draw" && mode.tool === tool && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
