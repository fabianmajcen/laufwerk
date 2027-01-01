// Opening the connection, the same way on both sides.
import { initializeApp, type FirebaseApp } from "firebase/app";
import { browserLocalPersistence, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth, type Auth } from "firebase/auth";
import { connectDatabaseEmulator, getDatabase, type Database } from "firebase/database";
import { FIREBASE_CONFIG } from "./shared";

export interface Wall {
  app: FirebaseApp;
  auth: Auth;
  db: Database;
}

/** Only on the dev server, and only when asked for: the local test database. */
const emulated = () => import.meta.env.DEV && localStorage.getItem("wall-emulator") === "1";

let wall: Wall | null = null;

export function openWall(): Wall {
  if (wall) return wall;
  const test = emulated();
  const app = initializeApp(
    test
      ? { apiKey: "test", projectId: "demo-laufwerk", databaseURL: "http://127.0.0.1:9000?ns=demo-laufwerk-default-rtdb" }
      : FIREBASE_CONFIG,
  );
  // no popups and no redirect sign-in, which keeps half the library out
  const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  const db = getDatabase(app);
  if (test) {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectDatabaseEmulator(db, "127.0.0.1", 9000);
  }
  wall = { app, auth, db };
  return wall;
}

/** Firebase's codes in plain words. */
export function signInError(e: unknown): string {
  const code = (e as { code?: string })?.code ?? "";
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(code)) return "Wrong address or password.";
  if (/too-many-requests/.test(code)) return "Too many tries. Wait a few minutes.";
  if (/network-request-failed/.test(code)) return "No connection.";
  return e instanceof Error ? e.message : String(e);
}
