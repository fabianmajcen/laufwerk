// The gong at the end of a goal timer, for the browser. On the phone the native
// side plays the same file (GoalTimer.java), because a WebView with the screen
// off is throttled and would be late or silent.
let el: HTMLAudioElement | null = null;

/** Call inside the Start tap: a page may only make sound later if it was
 *  allowed to once in a gesture. */
export function primeGong(): void {
  el ??= new Audio("/gong.wav");
  el.load();
}

export function playGong(): void {
  primeGong();
  el!.currentTime = 0;
  void el!.play().catch((e) => console.warn("[timer] gong blocked", e));
}
