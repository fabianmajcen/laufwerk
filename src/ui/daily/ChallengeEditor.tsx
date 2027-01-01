// Add or edit one daily challenge: name, daily amount and unit, and a colour.
// Presets open here pre-filled. Reminders are not set per goal: the morning and
// the evening one (Settings) have all of them.
import { useState } from "react";
import { Sheet, SheetButton } from "../components/Sheet";
import { addChallenge, archiveChallenge, updateChallenge, type ChallengeDraft } from "../../lib/db/daily";
import { CHALLENGE_COLORS, CHALLENGE_PRESETS, UNIT_OPTIONS, addSteps, challengeCss, isCheckOnly, isTimed, unitWord } from "../../lib/daily/presets";
import { requestReminderPermission } from "../../lib/reminders";
import type { ChallengeRow } from "../../lib/db/schema";
import { tapFeedback } from "../../lib/haptics";
import { useSettings } from "../../store/settingsStore";

export type EditorTarget =
  | { mode: "add"; draft: ChallengeDraft; presetId?: string }
  | { mode: "edit"; challenge: ChallengeRow };

export function ChallengeEditor({ target, onClose }: { target: EditorTarget; onClose: () => void }) {
  const initial: ChallengeDraft = target.mode === "add" ? target.draft : target.challenge;
  const [name, setName] = useState(initial.name);
  const [amount, setAmount] = useState(String(initial.target));
  const [unit, setUnit] = useState(initial.unit);
  const [unitLabel, setUnitLabel] = useState(initial.unitLabel ?? "");
  const remindersOn = useSettings((s) => s.reminders.morning || s.reminders.evening);
  const [color, setColor] = useState(initial.color);
  // empty = follow the target ("+10 +20" for 50); only what he types is stored
  const [stepA, setStepA] = useState(initial.steps?.[0] ? String(initial.steps[0]) : "");
  const [stepB, setStepB] = useState(initial.steps?.[1] ? String(initial.steps[1]) : "");
  const [busy, setBusy] = useState(false);

  const target_ = Math.round(Number(amount));
  const valid = name.trim().length > 0 && Number.isFinite(target_) && target_ >= 1;

  const counted = !isCheckOnly({ unit, target: target_ });
  const autoSteps = valid ? addSteps({ unit, target: target_ }) : [];
  const typedSteps = [stepA || autoSteps[0], stepB || autoSteps[1]].map(Number).filter((n) => Number.isInteger(n) && n > 0);
  const ownSteps =
    counted && (stepA || stepB) ? [...new Set(typedSteps)].sort((a, b) => a - b) : undefined;

  const save = async () => {
    if (!valid || busy) return;
    setBusy(true);
    const draft: ChallengeDraft = {
      name: name.trim(),
      unit,
      unitLabel: unit === "custom" ? unitLabel.trim() || undefined : undefined,
      target: target_,
      steps: ownSteps,
      color,
    };
    if (target.mode === "add") await addChallenge(draft, target.presetId);
    else await updateChallenge(target.challenge.id, draft);
    tapFeedback();
    // Ask for the notification permission at the moment it is obviously
    // needed, so the system prompt arrives with its reason on screen. A
    // refusal is surfaced by the banner on the daily screen and in Settings.
    if (target.mode === "add" && remindersOn) await requestReminderPermission();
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
              : `The goal is met at ${target_} ${unitWord({ unit, unitLabel }, target_)}. Anything on top still counts.`
            : "Pick a name and an amount of at least 1."}
        </p>
      </Field>

      {counted && (
        <Field label="+ buttons">
          <div className="flex items-center gap-2">
            {[
              { v: stepA, set: setStepA, auto: autoSteps[0], label: "First + button" },
              { v: stepB, set: setStepB, auto: autoSteps[1], label: "Second + button" },
            ].map((s) => (
              <label key={s.label} className="flex h-11 w-[84px] items-center rounded-xl bg-page px-3 text-[16px] font-semibold">
                <span className="text-ink-3">+</span>
                <input
                  value={s.v}
                  onChange={(e) => s.set(e.target.value.replace(/[^\d]/g, "").replace(/^0+/, "").slice(0, 4))}
                  inputMode="numeric"
                  placeholder={s.auto ? String(s.auto) : ""}
                  aria-label={s.label}
                  className="tnum h-full w-0 min-w-0 flex-1 bg-transparent pl-1 text-ink placeholder:text-ink-3"
                />
              </label>
            ))}
            <span className="text-[12px] leading-snug text-ink-3">
              {isTimed({ unit }) ? "For time without the timer. Tap the goal to find them." : "Here, in the reminder and on the + widget."}
            </span>
          </div>
        </Field>
      )}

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
