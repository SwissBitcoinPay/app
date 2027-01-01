import { Directory, File, Paths } from "expo-file-system";

/**
 * What the explorer told of an account's deposits (read-deposits.ts), as stored on this device: one
 * JSON file per account in the documents directory, like the changes of relays
 * (src/lib/registry/moves-store.ts). Same API on the web: read-deposits-store.web.ts.
 * Never rename the directory: installed apps keep their records there (device-wipe.ts removes it).
 */
export const READ_DEPOSITS_DIR_NAME = "read-deposits";

const fileName = (account: string) => `${account}.json`;

/** The record of `account` as written, null when none. Rejects on a failure. */
export async function loadReadDeposits(account: string): Promise<string | null> {
  const file = new File(new Directory(Paths.document, READ_DEPOSITS_DIR_NAME), fileName(account));
  return file.exists ? file.text() : null;
}

export async function saveReadDeposits(account: string, serialized: string): Promise<void> {
  const directory = new Directory(Paths.document, READ_DEPOSITS_DIR_NAME);
  directory.create({ intermediates: true, idempotent: true });
  // Written next to the target, then moved over it: never a truncated file.
  const draft = new File(directory, `${fileName(account)}.tmp`);
  draft.writeSync(serialized);
  draft.moveSync(new File(directory, fileName(account)), { overwrite: true });
}
