// The user's own keys. One pair receives chat keys, the other signs messages. The server
// stores the private halves only in locked form.

import type { components } from "../api/types";
import { fromText, toBytes, toText } from "./encoding";
import { labelled } from "./password-secrets";

type NewKeys = components["schemas"]["NewKeys"];
type PublicKeys = Pick<NewKeys, "receive_public" | "sign_public">;

/** Usable by this browser, but the browser refuses to reveal the private keys again. */
export type MyKeys = PublicKeys & {
  receivePrivate: CryptoKey;
  signPrivate: CryptoKey;
};

const receiveType = { name: "ECDH", namedCurve: "P-256" };
const signType = { name: "ECDSA", namedCurve: "P-256" };

// No I, L, O or U, which are easy to misread.
const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** 160 random bits as eight groups of four, such as "7K2M-...". */
export function newRecoveryKey(): string {
  const random = crypto.getRandomValues(new Uint8Array(32));
  // 256 is a multiple of 32, so every character is equally likely.
  const text = Array.from(random, (byte) => alphabet[byte % 32]).join("");
  return text.match(/.{4}/g)!.join("-");
}

/** Forgives small letters, spaces and missing dashes. */
export async function recoveryUnlockKey(recoveryKey: string): Promise<CryptoKey> {
  const text = recoveryKey.toUpperCase().replace(/[^0-9A-Z]/g, "");
  const root = await crypto.subtle.importKey("raw", toBytes(text), "HKDF", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    labelled("lowkey recovery key v1"),
    root,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

// Ties the locked keys to their public halves: if the server swaps one, unlocking fails.
function lockSettings(keys: PublicKeys, nonce: Uint8Array<ArrayBuffer>) {
  const label = `lowkey keys v1|${keys.receive_public}|${keys.sign_public}`;
  return { name: "AES-GCM", iv: nonce, additionalData: toBytes(label) };
}

async function lock(content: string, publicKeys: PublicKeys, key: CryptoKey) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const locked = await crypto.subtle.encrypt(
    lockSettings(publicKeys, nonce),
    key,
    toBytes(content),
  );
  return toText(new Uint8Array([...nonce, ...new Uint8Array(locked)]));
}

/** Throws if the key is wrong or anything was changed. */
export async function unlockKeys(
  publicKeys: PublicKeys,
  locked: string,
  key: CryptoKey,
): Promise<MyKeys> {
  const bytes = fromText(locked);
  const content = await crypto.subtle.decrypt(
    lockSettings(publicKeys, bytes.slice(0, 12)),
    key,
    bytes.slice(12),
  );
  const { receive, sign } = JSON.parse(new TextDecoder().decode(content));
  return {
    receive_public: publicKeys.receive_public,
    sign_public: publicKeys.sign_public,
    receivePrivate: await crypto.subtle.importKey(
      "pkcs8",
      fromText(receive),
      receiveType,
      false,
      ["deriveBits"],
    ),
    signPrivate: await crypto.subtle.importKey(
      "pkcs8",
      fromText(sign),
      signType,
      false,
      ["sign"],
    ),
  };
}

/** Makes a new user's keys. `forServer` is safe to send; `mine` stays on this device. */
export async function createKeys(
  unlockKey: CryptoKey,
  recoveryKey: string,
): Promise<{ forServer: NewKeys; mine: MyKeys }> {
  const { subtle } = crypto;
  const receive = await subtle.generateKey(receiveType, true, ["deriveBits"]);
  const sign = await subtle.generateKey(signType, true, ["sign", "verify"]);
  const publicKeys = {
    receive_public: toText(await subtle.exportKey("raw", receive.publicKey)),
    sign_public: toText(await subtle.exportKey("raw", sign.publicKey)),
  };
  const content = JSON.stringify({
    receive: toText(await subtle.exportKey("pkcs8", receive.privateKey)),
    sign: toText(await subtle.exportKey("pkcs8", sign.privateKey)),
  });
  const recovery = await recoveryUnlockKey(recoveryKey);
  const forServer = {
    ...publicKeys,
    locked_by_password: await lock(content, publicKeys, unlockKey),
    locked_by_recovery: await lock(content, publicKeys, recovery),
  };
  // Open both before anyone relies on them, so a broken lock can't cost someone their messages.
  await unlockKeys(publicKeys, forServer.locked_by_recovery, recovery);
  const mine = await unlockKeys(publicKeys, forServer.locked_by_password, unlockKey);
  return { forServer, mine };
}
