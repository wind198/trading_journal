"use client";

import { useEffect, useRef, useState } from "react";
import { shouldBypassClientAuthOnLocalhost } from "@/lib/auth/local-dev-bypass";
import { parseTree, scenarioStorageKey, type ScenarioNode } from "@/lib/market-analysis/scenarios";
import { createClient } from "@/lib/supabase/client";
import {
  openCloudScenarioTree,
  ScenarioConflict,
} from "@/lib/market-analysis/scenario-tree-storage";

type SaveTree = (nodes: ScenarioNode[]) => Promise<void>;

function localTree() {
  const raw = localStorage.getItem(scenarioStorageKey);
  return raw ? parseTree(raw) : [];
}

async function openTree(): Promise<{ nodes: ScenarioNode[]; save: SaveTree }> {
  if (shouldBypassClientAuthOnLocalhost()) {
    return {
      nodes: localTree(),
      save: async (nodes) =>
        localStorage.setItem(scenarioStorageKey, JSON.stringify({ version: 1, nodes })),
    };
  }

  const supabase = createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) throw authError ?? new Error("Sign in to load scenarios.");

  return openCloudScenarioTree(supabase, user.id);
}

export function useScenarioTree() {
  const [nodes, setNodes] = useState<ScenarioNode[]>([]);
  const [ready, setReady] = useState(false);
  const [hasBrowserTree, setHasBrowserTree] = useState(false);
  const [issue, setIssue] = useState<"load" | "save" | "conflict" | null>(null);
  const [loadAttempt, retryLoad] = useState(0);
  const session = useRef<{
    save: SaveTree;
    saved: ScenarioNode[];
    pending: ScenarioNode[];
    failed: ScenarioNode[] | null;
    saving: boolean;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void openTree().then(
      (tree) => {
        if (cancelled) return;
        session.current = {
          save: tree.save,
          saved: tree.nodes,
          pending: tree.nodes,
          failed: null,
          saving: false,
        };
        setNodes(tree.nodes);
        setReady(true);
        try {
          setHasBrowserTree(!shouldBypassClientAuthOnLocalhost() && localTree().length > 0);
        } catch {
          // A corrupt legacy tree stays in the browser.
        }
      },
      () => {
        if (!cancelled) setIssue("load");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [loadAttempt]);

  const flush = async () => {
    const active = session.current;
    if (!active || active.saving) return;
    active.saving = true;
    try {
      while (active.failed || active.pending !== active.saved) {
        const snapshot = active.failed ?? active.pending;
        active.failed = snapshot;
        await active.save(snapshot);
        active.failed = null;
        active.saved = snapshot;
      }
      setIssue(null);
    } catch (error) {
      setIssue(error instanceof ScenarioConflict ? "conflict" : "save");
    } finally {
      active.saving = false;
    }
  };

  useEffect(() => {
    const active = session.current;
    if (!ready || !active || nodes === active.pending) return;
    active.pending = nodes;
    if (!active.failed) void flush();
  }, [nodes, ready]);

  useEffect(() => {
    const preserveEdits = (event: BeforeUnloadEvent) => {
      const active = session.current;
      if (active && active.pending !== active.saved) event.preventDefault();
    };
    window.addEventListener("beforeunload", preserveEdits);
    return () => window.removeEventListener("beforeunload", preserveEdits);
  }, []);

  return {
    nodes,
    setNodes,
    ready,
    issue,
    hasBrowserTree,
    importBrowserTree: () => setNodes(localTree()),
    retry: () => {
      if (issue === "load") {
        setIssue(null);
        retryLoad((attempt) => attempt + 1);
      } else {
        void flush();
      }
    },
  };
}
