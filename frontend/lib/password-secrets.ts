// Turns a password into two values: a code we log in with, and a key that unlocks the
// user's private keys. The password and the unlock key never leave the browser.

import { fromText, toBytes, toText } from "./encoding";

export const kdfRounds = 600_000;

export function newSalt(): string {
  return toText(crypto.getRandomValues(new Uint8Array(16)));
}

/** Each label gives an unrelated result, so the login code says nothing about the key. */
export const labelled = (label: string) => ({
  name: "HKDF",
  hash: "SHA-256",
  salt: new Uint8Array(),
  info: toBytes(label),
});

export async function derivePasswordSecrets(
  password: string,
  salt: string,
  rounds: number,
): Promise<{ loginCode: string; unlockKey: CryptoKey }> {
  // A dishonest server could ask for very few rounds to make the password easy to guess.
  if (rounds < kdfRounds) throw new Error("Refusing weak password settings");

  // The same letters can be typed in different ways on different devices, such as accents.
  const typed = toBytes(password.normalize("NFKC"));
  const material = await crypto.subtle.importKey("raw", typed, "PBKDF2", false, [
    "deriveBits",
  ]);
  // The slow part.
  const secret = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: fromText(salt), iterations: rounds },
    material,
    256,
  );
  const root = await crypto.subtle.importKey("raw", secret, "HKDF", false, [
    "deriveBits",
    "deriveKey",
  ]);
  const code = await crypto.subtle.deriveBits(
    labelled("lowkey login code v1"),
    root,
    256,
  );
  const unlockKey = await crypto.subtle.deriveKey(
    labelled("lowkey unlock key v1"),
    root,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  return { loginCode: toText(code), unlockKey };
}
