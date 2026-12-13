/**
 * Fake of src/features/profiles/reload.ts: Jest cannot reload the app's JavaScript. Each reload
 * asked is kept, in order, until the next test (jest.after-env.ts); a test plays the launch that
 * would follow by itself.
 */
export const reloads: string[] = [];

export const reloadApp = jest.fn(async (reason: string) => {
  reloads.push(reason);
});

export function resetAppReloads(): void {
  reloads.length = 0;
}

/**
 * What a device keeps once wiped and reloaded (src/features/settings/sign-out.ts): only the record
 * of the device's profiles the next run reads (src/features/profiles/relaunch.ts), without a
 * profile, the reload noted, and `notice` (or none) for the welcome screen to tell.
 */
export function expectWipedForNextRun(
  items: ReadonlyMap<string, string>,
  notice?: Record<string, unknown>
): void {
  expect([...items.keys()]).toEqual(["device-profiles"]);
  const record = JSON.parse(items.get("device-profiles")!) as Record<string, unknown>;
  expect(record).toMatchObject({ slots: [], relaunchAt: expect.any(Number) });
  expect(record.notice).toEqual(notice);
  expect(reloads.at(-1)).toBe("signed out");
}
