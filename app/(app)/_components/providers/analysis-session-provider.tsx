"use client";
import {
  createContext,
  useContext,
  useState,
  type ReactNode,
  type Dispatch,
  type SetStateAction,
} from "react";
import type { Timeframe } from "@/lib/market-analysis/contracts";
import { defaultPov, type AnalysisView, type PovConfig } from "@/lib/market-analysis/pov";
export interface AnalysisSession {
  pov: Record<Timeframe, PovConfig>;
  view: AnalysisView;
  expanded: Timeframe | null;
}
const initial = (): AnalysisSession => ({
  pov: { M3: defaultPov(), M15: defaultPov() },
  view: "trend",
  expanded: null,
});
const Context = createContext<{
  session: AnalysisSession;
  setSession: Dispatch<SetStateAction<AnalysisSession>>;
} | null>(null);
/** Retains display preferences only; market data is owned by QueryProvider. */
export function AnalysisSessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState(initial);
  return <Context.Provider value={{ session, setSession }}>{children}</Context.Provider>;
}
export function useAnalysisSession() {
  const context = useContext(Context);
  if (!context) throw Error("Analysis session provider missing");
  return context;
}
