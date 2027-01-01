// The automatic backup. Once a week, before every update, and after a new
// version first starts, his own data goes into a file under Documents/Laufwerk.
// That folder is outside the app on purpose: it stays when the app is updated,
// cleared or removed. What it does not survive is losing the phone, so Settings
// also offers to send a copy somewhere else.
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { App as CapApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { Directory, Encoding, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { isEmpty, ownData } from "./db/restore";
import { isoDate } from "./format";
import { APP_VERSION } from "./updater";

export const backupsAvailable = Capacitor.isNativePlatform();
export const BACKUP_FOLDER = "Laufwerk";
const EVERY_MS = 7 * 86400000;
const KEEP = 12;

interface BackupState {
  lastAt: number | null;
  /** app version of the last backup */
  version: string | null;
  /** why the last try failed; null once one works */
  error: string | null;
}

export const useBackup = create<BackupState>()(
  persist((): BackupState => ({ lastAt: null, version: null, error: null }), { name: "laufwerk-backup" }),
);

let running: Promise<boolean> | null = null;

/** Writes a backup and reads it back. False when there is nothing to save. */
export function backupNow(): Promise<boolean> {
  running ??= write().finally(() => (running = null));
  return running;
}

async function write(): Promise<boolean> {
  try {
    const data = await ownData();
    if (isEmpty(data)) return false;
    const json = JSON.stringify(data);
    const day = isoDate(new Date());
    try {
      await save(`laufwerk-backup-${day}.json`, json);
    } catch {
      // a file of that name from before a reinstall belongs to the old install,
      // and Android does not let this one write over it
      const time = new Date().toTimeString().slice(0, 8).replaceAll(":", "");
      await save(`laufwerk-backup-${day}-${time}.json`, json);
    }
    useBackup.setState({ lastAt: Date.now(), version: APP_VERSION, error: null });
    await dropOld().catch((e) => console.warn("[backup] cleaning up failed", e));
    return true;
  } catch (e) {
    useBackup.setState({ error: e instanceof Error ? e.message : String(e) });
    throw e;
  }
}

async function save(name: string, json: string): Promise<void> {
  const path = `${BACKUP_FOLDER}/${name}`;
  await Filesystem.writeFile({ path, data: json, directory: Directory.Documents, encoding: Encoding.UTF8, recursive: true });
  // a backup nobody has read is a hope, not a backup
  const back = await Filesystem.readFile({ path, directory: Directory.Documents, encoding: Encoding.UTF8 });
  if (back.data !== json) throw new Error("The backup file did not read back correctly.");
}

/** Keeps the newest ones, and any older one that holds more than the newest:
 *  if data ever goes missing, the files from before must not age out. */
async function dropOld(): Promise<void> {
  const { files } = await Filesystem.readdir({ path: BACKUP_FOLDER, directory: Directory.Documents });
  const mine = files
    .filter((f) => f.type === "file" && /^laufwerk-backup-.*\.json$/.test(f.name))
    .sort((a, b) => b.name.localeCompare(a.name));
  for (const f of mine.slice(KEEP)) {
    if (f.size > mine[0].size) continue;
    await Filesystem.deleteFile({ path: `${BACKUP_FOLDER}/${f.name}`, directory: Directory.Documents });
  }
}

function backupIfDue(): void {
  const { lastAt, version } = useBackup.getState();
  if (lastAt != null && Date.now() - lastAt < EVERY_MS && Date.now() >= lastAt && version === APP_VERSION) return;
  void backupNow().catch((e) => console.warn("[backup] failed", e));
}

/** Once at start and on every return to the app. */
export function startBackups(): () => void {
  if (!backupsAvailable) return () => {};
  // after the taps made while the app was closed are in the database
  const first = setTimeout(backupIfDue, 8000);
  const sub = CapApp.addListener("appStateChange", ({ isActive }) => {
    if (isActive) backupIfDue();
  });
  return () => {
    clearTimeout(first);
    void sub.then((s) => s.remove()).catch(() => {});
  };
}

/** Hands a copy to another app (Drive, mail), or downloads it in the browser. */
export async function sendCopy(): Promise<void> {
  const data = await ownData();
  if (isEmpty(data)) throw new Error("Nothing logged yet, so there is nothing to send.");
  const json = JSON.stringify(data);
  const name = `laufwerk-backup-${isoDate(new Date())}.json`;
  if (backupsAvailable) {
    const file = await Filesystem.writeFile({ path: name, data: json, directory: Directory.Cache, encoding: Encoding.UTF8 });
    await Share.share({ title: name, url: file.uri, dialogTitle: "Send a backup" });
    return;
  }
  const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
