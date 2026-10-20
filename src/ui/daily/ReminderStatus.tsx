// The "reminders cannot appear" banner. The permission state itself lives in
// lib/reminderStatus.ts.
import { remindersBlocked, useReminderStatus } from "../../lib/reminderStatus";

/** Shown wherever a reminder is set but cannot appear. Renders nothing when
 *  all is well, or off-device. */
export function ReminderBanner({ needed }: { needed: boolean }) {
  const { status, fix } = useReminderStatus();
  if (!needed || !remindersBlocked(status)) return null;
  const canAsk = status!.permission === "prompt" || status!.permission === "prompt-with-rationale";
  return (
    <div className="mx-4 mb-3 flex items-center gap-3 rounded-2xl border border-status-warn/40 bg-card p-3">
      <p className="flex-1 text-[12px] leading-snug text-ink-2">
        {canAsk
          ? "Reminders need permission to show notifications."
          : "Notifications are switched off for Laufwerk, so reminders cannot appear."}
      </p>
      <button
        onClick={() => void fix()}
        className="shrink-0 rounded-lg bg-page px-3 py-1.5 text-[12px] font-medium text-accent"
      >
        {canAsk ? "Allow" : "Settings"}
      </button>
    </div>
  );
}
