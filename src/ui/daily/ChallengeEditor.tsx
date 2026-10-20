// Add or edit one daily challenge: name, daily amount and unit, an optional
// reminder time, and a colour. Presets open here pre-filled rather than being
// added on tap, so the reminder a preset brings along is visible before it is
// set.
import { useState } from "react";
import { Sheet, SheetButton } from "../components/Sheet";
import { addChallenge, archiveChallenge, updateChallenge, type ChallengeDraft } from "../../lib/db/daily";
import { CHALLENGE_COLORS, CHALLENGE_PRESETS, UNIT_OPTIONS, challengeCss, unitWord } from "../../lib/daily/presets";
import { requestReminderPermission } from "../../lib/reminders";
import type { ChallengeRow } from "../../lib/db/schema";
import { tapFeedback } from "../../lib/haptics";

export type EditorTarget =
  | { mode: "add"; draft: ChallengeDraft; presetId?: string }
  | { mode: "edit"; challenge: ChallengeRow };

export function ChallengeEditor({ target, onClose }: { target: EditorTarget; onClose: () => void }) {
  const initial: ChallengeDraft = target.mode === "add" ? target.draft : target.challenge;
  const [name, setName] = useState(initial.name);
  const [amount, setAmount] = useState(String(initial.target));
  const [unit, setUnit] = useState(initial.unit);
  const [unitLabel, setUnitLabel] = useState(initial.unitLabel ?? "");
  const [remind, setRemind] = useState(initial.remindAt != null);
  const [time, setTime] = useState(initial.remindAt ?? "07:30");
  const [color, setColor] = useState(initial.color);
  const [busy, setBusy] = useState(false);

  const target_ = Math.round(Number(amount));
  const valid = name.trim().length > 0 && Number.isFinite(target_) && target_ >= 1 && /^\d{1,2}:\d{2}$/.test(time);

  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    const draft: ChallengeDraft = {
      name: name.trim(),
      unit,
      unitLabel: unit === "custom" ? unitLabel.trim() || undefined : undefined,
      target: target_,
      color,
      remindAt: remind ? time : null,
    };
    if (target.mode === "add") await addChallenge(draft, target.presetId);
    else await updateChallenge(target.challenge.id, draft);
    tapFeedback();
    // Ask for the notification permission at the moment it is obviously
    // needed, so the system prompt arrives with its reason on screen. A
    // refusal is surfaced by the banner on the daily screen and in Settings.
    if (remind) await requestReminderPermission();
    onClose();
  };

  return (
    <Sheet
      title={target.mode === "add" ? "New daily challenge" : "Edit challenge"}
      subtitle={target.mode === "add" ? "Something small you want to do every day." : undefined}
      onClose={onClose}
    >
      <Field label="Name">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Push-ups"
          maxLength={40}
          // only a blank form needs the keyboard straight away
          autoFocus={target.mode === "add" && !initial.name}
          className="h-12 w-full rounded-xl bg-page px-3 text-[15px] text-ink placeholder:text-ink-3"
        />
      </Field>

      <Field label="Every day">
        <div className="flex items-center gap-2">
          <input
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ""))}
            inputMode="numeric"
            aria-label="Amount per day"
            className="tnum h-11 w-[72px] shrink-0 rounded-xl bg-page px-2 text-center text-[16px] font-semibold text-ink"
          />
          <div className="flex min-w-0 flex-1 gap-1" role="radiogroup" aria-label="Unit">
            {UNIT_OPTIONS.map((u) => (
              <button
                key={u.unit}
                role="radio"
                aria-checked={unit === u.unit}
                onClick={() => setUnit(u.unit)}
                className={`h-11 min-w-0 flex-1 rounded-lg text-[13px] ${
                  unit === u.unit ? "bg-elevated font-medium text-ink" : "bg-page text-ink-3"
                }`}
              >
                {u.label}
              </button>
            ))}
          </div>
        </div>
        {unit === "custom" && (
          <input
            value={unitLabel}
            onChange={(e) => setUnitLabel(e.target.value)}
            placeholder="Unit, e.g. pages or km"
            maxLength={16}
            className="mt-2 h-11 w-full rounded-xl bg-page px-3 text-[14px] text-ink placeholder:text-ink-3"
          />
        )}
        <p className="mt-1.5 text-[12px] text-ink-3">
          {valid
            ? unit === "times" && target_ === 1
              ? "Once a day: one tap and it is done."
              : `Done at ${target_} ${unitWord({ unit, unitLabel }, target_)}. Log it all at once or in parts.`
            : "Pick a name and an amount of at least 1."}
        </p>
      </Field>

      <Field label="Reminder">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setRemind((v) => !v)}
            aria-pressed={remind}
            className="flex h-11 flex-1 items-center justify-between gap-3 rounded-xl bg-page px-3 text-left active:opacity-70"
          >
            <span className="text-[14px] text-ink-2">{remind ? "Notify me at" : "No reminder"}</span>
            <span
              aria-hidden
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${remind ? "bg-accent" : "bg-grid"}`}
            >
              <span
                className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${remind ? "left-[22px]" : "left-0.5"}`}
              />
            </span>
          </button>
          {remind && (
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              aria-label="Reminder time"
              className="tnum h-11 w-[104px] shrink-0 rounded-xl bg-page px-2 text-center text-[16px] font-semibold text-ink"
            />
          )}
        </div>
        {remind && (
          <p className="mt-1.5 text-[12px] text-ink-3">
            Only if it is still open then. The notification has a Done button, so you can log it from there.
          </p>
        )}
      </Field>

      <Field label="Colour">
        {/* padded so the selection ring is not clipped by the scrolling sheet */}
        <div className="flex gap-2.5 p-1" role="radiogroup" aria-label="Colour">
          {CHALLENGE_COLORS.map((c) => (
            <button
              key={c.key}
              role="radio"
              aria-checked={color === c.key}
              aria-label={c.key}
              onClick={() => setColor(c.key)}
              className={`h-9 w-9 rounded-full ${color === c.key ? "ring-2 ring-ink ring-offset-2 ring-offset-card" : ""}`}
              style={{ background: challengeCss(c.key) }}
            />
          ))}
        </div>
      </Field>

      <div className="mt-2 flex flex-col gap-2">
        <button
          onClick={() => void save()}
          disabled={!valid || busy}
          className="h-12 w-full rounded-xl bg-accent text-[15px] font-medium text-white active:opacity-80 disabled:opacity-40"
        >
          {target.mode === "add" ? "Add challenge" : "Save"}
        </button>
        {target.mode === "edit" && (
          <SheetButton
            tone="danger"
            onClick={() => {
              const preset = CHALLENGE_PRESETS.some((p) => p.id === target.challenge.id);
              const msg = preset
                ? `Remove "${target.challenge.name}"? Adding it again later brings its history and streak back.`
                : `Remove "${target.challenge.name}"? Its logged days stay in the JSON backup.`;
              if (!confirm(msg)) return;
              void archiveChallenge(target.challenge.id);
              onClose();
            }}
          >
            Remove challenge
          </SheetButton>
        )}
      </div>
    </Sheet>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mb-1">
      <div className="kicker mb-1.5">{label}</div>
      {children}
    </div>
  );
}
