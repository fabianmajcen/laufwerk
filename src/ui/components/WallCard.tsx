// Settings: the wall tablet.
import { useState } from "react";
import { Card } from "./ScreenHeader";
import { connectWall, disconnectWall, useWall } from "../../store/wallStore";
import { PHONE_EMAIL } from "../../lib/wall/shared";

const STATE = {
  off: "Off",
  connecting: "Connecting…",
  live: "Connected",
  offline: "No connection right now. It catches up by itself.",
  error: "Not working",
};

export function WallCard() {
  const { on, state, error, lastAt } = useWall();
  const [email, setEmail] = useState(PHONE_EMAIL);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const field = "mb-2 h-11 w-full rounded-lg bg-page px-3 text-[14px] text-ink placeholder:text-ink-3";

  if (on) {
    return (
      <Card kicker="Wall tablet" title={STATE[state]}>
        {error && <p className="mb-2 text-[12px] text-status-warn">{error}</p>}
        <p className="mb-3 text-[12px] leading-relaxed text-ink-3">
          {lastAt
            ? `Last exchange ${new Date(lastAt).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}. `
            : ""}
          Taps and workouts from the wall arrive while Laufwerk is open, and go out the same way.
        </p>
        <button onClick={() => void disconnectWall()} className="w-full rounded-lg bg-page py-2 text-[13px] text-status-serious">
          Disconnect
        </button>
      </Card>
    );
  }

  return (
    <Card kicker="Wall tablet" title="Connect">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setFailed(null);
          connectWall(email, password)
            .then(() => setPassword(""))
            .catch((x) => setFailed(x instanceof Error ? x.message : String(x)))
            .finally(() => setBusy(false));
        }}
      >
        <p className="mb-2 text-[12px] leading-relaxed text-ink-3">
          Shares your daily goals, what you logged this year, the km total and the workout plans with the tablet, through
          your own Firebase project. No routes, no heart rate, no sleep.
        </p>
        <input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="username" aria-label="Address of the phone login" className={field} />
        <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete="current-password" placeholder="Password of the phone login" aria-label="Password of the phone login" className={field} />
        {failed && <p className="mb-2 text-[12px] text-status-critical">{failed}</p>}
        <button
          disabled={busy || !password}
          className="w-full rounded-lg bg-accent py-2.5 text-[14px] font-medium text-white disabled:opacity-40"
        >
          {busy ? "Connecting…" : "Connect"}
        </button>
      </form>
    </Card>
  );
}
