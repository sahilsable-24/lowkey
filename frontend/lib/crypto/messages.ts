// Locks and unlocks chat keys and messages. Everything here runs in the browser; the
// server only sees the results.

import type { components } from "../api/types";
import { fromText, toBytes, toText } from "./encoding";
import type { MyKeys } from "./keys";
import { labelled } from "./password-secrets";

type Schemas = components["schemas"];
type LockedCopy = Schemas["LockedCopy"];
export type Me = { id: string; keys: MyKeys };
type Recipient = Pick<Schemas["Member"], "id" | "receive_public">;
type Author = Pick<Schemas["Member"], "id" | "sign_public">;

/** Which key this is. Covered by every lock and signature, so nothing can be moved. */
export type ChatKeyInfo = { conversationId: string; keyNumber: number };

const signing = { name: "ECDSA", hash: "SHA-256" };
const curve = (name: "ECDH" | "ECDSA") => ({ name, namedCurve: "P-256" });

/** The secret for one chat. Give each member a copy, then keep only the CryptoKey. */
export function newChatSecret(): Uint8Array<ArrayBuffer> {
  return crypto.getRandomValues(new Uint8Array(32));
}

export function toChatKey(secret: BufferSource): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", secret, "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);
}

async function encrypt(key: CryptoKey, content: BufferSource, context: string) {
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const settings = { name: "AES-GCM", iv: nonce, additionalData: toBytes(context) };
  return { nonce, locked: await crypto.subtle.encrypt(settings, key, content) };
}

function decrypt(
  key: CryptoKey,
  nonce: BufferSource,
  locked: BufferSource,
  context: string,
) {
  const settings = { name: "AES-GCM", iv: nonce, additionalData: toBytes(context) };
  return crypto.subtle.decrypt(settings, key, locked);
}

export async function signWith(key: CryptoKey, content: string): Promise<string> {
  return toText(await crypto.subtle.sign(signing, key, toBytes(content)));
}

const sign = (me: Me, content: string) => signWith(me.keys.signPrivate, content);

/** Throws unless `author` really signed exactly this. */
export async function verify(
  author: Pick<Author, "sign_public">,
  signature: string,
  content: string,
) {
  const key = await crypto.subtle.importKey(
    "raw",
    fromText(author.sign_public),
    curve("ECDSA"),
    false,
    ["verify"],
  );
  const genuine = await crypto.subtle.verify(
    signing,
    key,
    fromText(signature),
    toBytes(content),
  );
  if (!genuine) throw new Error("Signature doesn't match");
}

function copyContext(
  info: ChatKeyInfo,
  authorId: string,
  recipient: Recipient,
  ephemeralPublic: string,
): string {
  return [
    "lowkey chat key v1",
    info.conversationId,
    info.keyNumber,
    authorId,
    recipient.id,
    recipient.receive_public,
    ephemeralPublic,
  ].join("|");
}

/** A key only the two sides can work out: one private key and the other's public key. */
async function sharedKey(ownPrivate: CryptoKey, otherPublic: string, context: string) {
  const other = await crypto.subtle.importKey(
    "raw",
    fromText(otherPublic),
    curve("ECDH"),
    false,
    [],
  );
  const shared = await crypto.subtle.deriveBits(
    { name: "ECDH", public: other },
    ownPrivate,
    256,
  );
  const root = await crypto.subtle.importKey("raw", shared, "HKDF", false, [
    "deriveKey",
  ]);
  return crypto.subtle.deriveKey(
    labelled(context),
    root,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** Locks a chat secret so that only `recipient` can open it. */
export async function lockChatSecret(
  secret: BufferSource,
  info: ChatKeyInfo,
  recipient: Recipient,
  me: Me,
): Promise<LockedCopy> {
  // A throwaway pair for this one copy.
  const pair = await crypto.subtle.generateKey(curve("ECDH"), false, ["deriveBits"]);
  const ephemeralPublic = toText(
    await crypto.subtle.exportKey("raw", pair.publicKey),
  );
  const context = copyContext(info, me.id, recipient, ephemeralPublic);
  const key = await sharedKey(pair.privateKey, recipient.receive_public, context);
  const { nonce, locked } = await encrypt(key, secret, context);
  const lockedKey = toText(new Uint8Array([...nonce, ...new Uint8Array(locked)]));
  return {
    user_id: recipient.id,
    ephemeral_public: ephemeralPublic,
    locked_key: lockedKey,
    signature: await sign(me, `${context}|${lockedKey}`),
  };
}

/** Opens my copy. Throws if it isn't mine, was changed, or `author` didn't make it. */
export async function openChatKey(
  copy: Omit<LockedCopy, "user_id">,
  info: ChatKeyInfo,
  author: Author,
  me: Me,
): Promise<CryptoKey> {
  const mine = { id: me.id, receive_public: me.keys.receive_public };
  const context = copyContext(info, author.id, mine, copy.ephemeral_public);
  await verify(author, copy.signature, `${context}|${copy.locked_key}`);
  const key = await sharedKey(me.keys.receivePrivate, copy.ephemeral_public, context);
  const bytes = fromText(copy.locked_key);
  return toChatKey(await decrypt(key, bytes.slice(0, 12), bytes.slice(12), context));
}

function messageContext(info: ChatKeyInfo, senderId: string, clientId: string) {
  return [
    "lowkey message v1",
    info.conversationId,
    info.keyNumber,
    senderId,
    clientId,
  ].join("|");
}

/** Pass the same `clientId` when retrying, so the message is only saved once. */
export async function lockMessage(
  text: string,
  chatKey: CryptoKey,
  info: ChatKeyInfo,
  me: Me,
  clientId: string,
): Promise<Schemas["NewMessage"]> {
  const context = messageContext(info, me.id, clientId);
  const { nonce, locked } = await encrypt(chatKey, toBytes(text), context);
  const nonceText = toText(nonce);
  const ciphertext = toText(locked);
  return {
    client_id: clientId,
    key_number: info.keyNumber,
    nonce: nonceText,
    ciphertext,
    signature: await sign(me, `${context}|${nonceText}|${ciphertext}`),
  };
}

/** Throws if the message was changed, moved, or not written by `sender`. */
export async function openMessage(
  message: Omit<Schemas["NewMessage"], "key_number">,
  chatKey: CryptoKey,
  info: ChatKeyInfo,
  sender: Author,
): Promise<string> {
  const context = messageContext(info, sender.id, message.client_id);
  const { nonce, ciphertext } = message;
  await verify(sender, message.signature, `${context}|${nonce}|${ciphertext}`);
  const content = await decrypt(
    chatKey,
    fromText(nonce),
    fromText(ciphertext),
    context,
  );
  return new TextDecoder().decode(content);
}
