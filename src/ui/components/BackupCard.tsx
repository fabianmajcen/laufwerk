// Settings: where his own data is safe, and how to get it back.
import { useRef, useState } from "react";
import { Card } from "./ScreenHeader";
import { BACKUP_FOLDER, backupNow, backupsAvailable, sendCopy, useBackup } from "../../lib/backup";
import { restoreOwnData } from "../../lib/db/restore";

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function BackupCard() {
  const { lastAt, error } = useBackup();
  const file = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const btn = "mb-2 w-full rounded-lg bg-page py-2.5 text-[13px] text-ink-2 active:opacity-70";

  const restore = async (f: File | undefined) => {
    if (!f) return;
    try {
      const json = await f.text();
      if (backupsAvailable) await backupNow(); // how it was before, in case
      const n = await restoreOwnData(json);
      setNote({ ok: true, text: `Restored ${n.goals} daily goals with ${n.days} logged days${n.sessions ? ` and ${n.sessions} workouts` : ""}.` });
    } catch (e) {
      setNote({ ok: false, text: `Restore failed, nothing was changed. ${msg(e)}` });
    }
  };

  return (
    <Card kicker="Data" title="Backup">
      {backupsAvailable && (
        <>
          <p className="mb-1 text-[13px] text-ink-2">
            {lastAt
              ? `Last backup ${new Date(lastAt).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`
              : "No backup yet. The first one is made once something is logged."}
          </p>
          {error && <p className="mb-1 text-[12px] text-status-warn">The last try failed: {error}</p>}
          <p className="mb-3 text-[12px] leading-relaxed text-ink-3">
            Saved every week and before each update, in Documents/{BACKUP_FOLDER} on this phone. It stays there even if the
            app is removed. If the phone is lost it is gone too, so send a copy to your Drive now and then.
          </p>
          <button
            onClick={() =>
              void backupNow()
                .then((did) => setNote({ ok: true, text: did ? "Saved and checked." : "Nothing logged yet, so nothing to save." }))
                .catch((e) => setNote({ ok: false, text: `Backup failed: ${msg(e)}` }))
            }
            className={btn}
          >
            Back up now
          </button>
        </>
      )}
      <button
        onClick={() => void sendCopy().catch((e) => /cancel/i.test(msg(e)) || setNote({ ok: false, text: msg(e) }))}
        className={btn}
      >
        {backupsAvailable ? "Send a copy" : "Download a backup"}
      </button>
      <button onClick={() => file.current?.click()} className={btn}>
        Restore from a file
      </button>
      <input
        ref={file}
        type="file"
        aria-label="Backup file"
        className="hidden"
        onChange={(e) => {
          void restore(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {note && <p className={`text-[12px] ${note.ok ? "text-status-good" : "text-status-warn"}`}>{note.text}</p>}
      <p className="mt-1 text-[11px] leading-relaxed text-ink-3">
        Workouts, daily goals, the schedule and your settings. Restoring adds what is missing and never removes anything
        newer. In the file picker, open your phone's storage from the menu, then Documents, {BACKUP_FOLDER}. Garmin data is
        not in it, that syncs again by itself.
      </p>
    </Card>
  );
}

/** On Today: a backup that silently stopped is the one thing worse than none. */
export function BackupBanner() {
  const { error } = useBackup();
  const [busy, setBusy] = useState(false);
  if (!backupsAvailable || !error) return null;
  return (
    <div className="mx-4 mb-3 flex items-center gap-3 rounded-2xl border border-status-warn/40 bg-card p-3">
      <p className="flex-1 text-[12px] leading-snug text-ink-2">The weekly backup failed. {error}</p>
      <button
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void backupNow().catch(() => {}).finally(() => setBusy(false));
        }}
        className="shrink-0 rounded-lg bg-page px-3 py-1.5 text-[12px] font-medium text-accent disabled:opacity-40"
      >
        Try again
      </button>
    </div>
  );
}
