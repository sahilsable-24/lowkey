// Keeps the unlocked keys on this device between visits, until logging out.

import { browserTable } from "./browser-storage";
import type { MyKeys } from "./keys";

const accountChannel = "lowkey-account";
type Row = { userId: string; keys: MyKeys };

const run = browserTable("lowkey", "keys", "userId");

/** Replaces whoever was on this device before. */
export async function saveDeviceKeys(userId: string, keys: MyKeys): Promise<void> {
  await run("readwrite", (store) => {
    store.clear();
    return store.put({ userId, keys } satisfies Row);
  });
  const channel = new BroadcastChannel(accountChannel);
  channel.postMessage("changed");
  channel.close();
}

export async function loadDeviceKeys(userId: string): Promise<MyKeys | undefined> {
  const row: Row | undefined = await run("readonly", (store) => store.get(userId));
  return row?.keys;
}

/** Who is logged in on this browser. */
export async function deviceOwner(): Promise<string | undefined> {
  const [userId] = await run("readonly", (store) => store.getAllKeys());
  return userId as string | undefined;
}

export async function clearDeviceKeys(): Promise<void> {
  await run("readwrite", (store) => store.clear());
}

/** False once someone else has logged in on this browser, or everyone has logged out. */
export async function isStillMe(userId: string): Promise<boolean> {
  return (await loadDeviceKeys(userId)) !== undefined;
}

/** Calls back when another tab logs in. Returns a function that stops listening. */
export function onAccountChange(callback: () => void): () => void {
  const channel = new BroadcastChannel(accountChannel);
  channel.onmessage = callback;
  return () => channel.close();
}
