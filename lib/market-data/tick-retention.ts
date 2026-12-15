export const TICK_HISTORY_EXPIRED = "TICK_HISTORY_EXPIRED";
export class TickHistoryExpired extends Error {
  constructor() { super(TICK_HISTORY_EXPIRED); this.name = "TickHistoryExpired"; }
}
export function isTickHistoryExpired(error: unknown): boolean {
  return error instanceof Error && error.message === TICK_HISTORY_EXPIRED;
}
export async function requireTickResponse(response: Response) {
  if (response.ok) return;
  if (response.status === 422) {
    const body = await response.json().catch(() => null);
    if (body?.code === TICK_HISTORY_EXPIRED) throw new TickHistoryExpired();
  }
  throw new Error("Tick volume unavailable");
}
export const retryTickQuery = (failureCount: number, error: unknown) => !isTickHistoryExpired(error) && failureCount < 1;
