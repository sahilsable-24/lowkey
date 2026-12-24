// Keeps the unlocked keys on this device between visits, until logging out.

import type { MyKeys } from "./keys";

const table = "keys";
type Row = { userId: string; keys: MyKeys };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("lowkey", 1);
    request.onupgradeneeded = () =>
      request.result.createObjectStore(table, { keyPath: "userId" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(table, mode);
      const request = action(transaction.objectStore(table));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

/** Replaces whoever was on this device before. */
export async function saveDeviceKeys(userId: string, keys: MyKeys): Promise<void> {
  await run("readwrite", (store) => {
    store.clear();
    return store.put({ userId, keys } satisfies Row);
  });
}

export async function loadDeviceKeys(userId: string): Promise<MyKeys | undefined> {
  const row: Row | undefined = await run("readonly", (store) => store.get(userId));
  return row?.keys;
}

export async function clearDeviceKeys(): Promise<void> {
  await run("readwrite", (store) => store.clear());
}
