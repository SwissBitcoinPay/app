/**
 * Same API as reload.ts: the page loaded again on the start (`/`), whatever page showed: the
 * launch routes it (src/app/index.tsx).
 */
export async function reloadApp(_reason: string): Promise<void> {
  window.location.replace("/");
}
