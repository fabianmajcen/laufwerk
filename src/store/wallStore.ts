// Whether the wall tablet is connected, for Settings. The work is in
// lib/wall/sync.ts, loaded only when it is switched on.
import { create } from "zustand";
import { persist } from "zustand/middleware";

interface WallState {
  /** he signed this phone in */
  on: boolean;
  state: "off" | "connecting" | "live" | "offline" | "error";
  error: string | null;
  /** last time everything was exchanged */
  lastAt: number | null;
}

export const useWall = create<WallState>()(
  persist((): WallState => ({ on: false, state: "off", error: null, lastAt: null }), {
    name: "laufwerk-wall",
    partialize: (s) => ({ on: s.on, lastAt: s.lastAt }),
  }),
);

export async function connectWall(email: string, password: string): Promise<void> {
  const { signIn } = await import("../lib/wall/sync");
  await signIn(email, password);
}

export async function disconnectWall(): Promise<void> {
  const { signOutWall } = await import("../lib/wall/sync");
  await signOutWall();
}

export function startWall(): void {
  if (!useWall.getState().on) return;
  void import("../lib/wall/sync")
    .then((m) => m.start())
    .catch((e) => useWall.setState({ state: "error", error: e instanceof Error ? e.message : String(e) }));
}
