import assert from "node:assert/strict";
import { before, test } from "node:test";
import {
  lockChatSecret,
  lockMessage,
  newChatSecret,
  openChatKey,
  openMessage,
  toChatKey,
} from "../lib/crypto/messages";
import { createKeys, newRecoveryKey, recoveryUnlockKey, unlockKeys } from "../lib/crypto/keys";
import { derivePasswordSecrets, kdfRounds, newSalt } from "../lib/crypto/password-secrets";

const info = { conversationId: crypto.randomUUID(), keyNumber: 1 };
const elsewhere = { ...info, conversationId: crypto.randomUUID() };

async function person() {
  const { unlockKey } = await derivePasswordSecrets("Quiet-room-7", newSalt(), kdfRounds);
  const { mine } = await createKeys(unlockKey, newRecoveryKey());
  const id = crypto.randomUUID();
  return {
    me: { id, keys: mine },
    card: { id, receive_public: mine.receive_public, sign_public: mine.sign_public },
  };
}
type Person = Awaited<ReturnType<typeof person>>;

let sahil: Person, asha: Person, stranger: Person;
let secret: Uint8Array<ArrayBuffer>, chatKey: CryptoKey;

before(async () => {
  [sahil, asha, stranger] = await Promise.all([person(), person(), person()]);
  secret = newChatSecret();
  chatKey = await toChatKey(secret);
});

/** The same text with one character different. */
function damage(text: string): string {
  return text.slice(0, 20) + (text[20] === "A" ? "B" : "A") + text.slice(21);
}

test("the login code never changes for the same password", async () => {
  // Checked against a separate Python calculation. If this fails, nobody can log in.
  const salt = "AAECAwQFBgcICQoLDA0ODw";
  const { loginCode } = await derivePasswordSecrets("Correct-horse-7", salt, kdfRounds);
  assert.equal(loginCode, "8eVMSKgWyrF23w7tRijHq_eUEl6ti8QEu-bBMvmHvS0");
  await assert.rejects(derivePasswordSecrets("x", salt, kdfRounds - 1));
});

test("private keys open with the password or the recovery key, and nothing else", async () => {
  const { unlockKey } = await derivePasswordSecrets("Quiet-room-7", newSalt(), kdfRounds);
  const recovery = newRecoveryKey();
  const { forServer: keys } = await createKeys(unlockKey, recovery);
  const typed = await recoveryUnlockKey(recovery.toLowerCase().replaceAll("-", " "));

  await unlockKeys(keys, keys.locked_by_password, unlockKey);
  await unlockKeys(keys, keys.locked_by_recovery, typed);
  await assert.rejects(unlockKeys(keys, keys.locked_by_password, typed));
  await assert.rejects(unlockKeys(keys, damage(keys.locked_by_password), unlockKey));
  const swapped = { ...keys, receive_public: stranger.card.receive_public };
  await assert.rejects(unlockKeys(swapped, keys.locked_by_password, unlockKey));
});

test("a message travels from one person to the other", async () => {
  const copy = await lockChatSecret(secret, info, asha.card, sahil.me);
  const opened = await openChatKey(copy, info, sahil.card, asha.me);
  for (const text of ["dinner. somewhere quiet", "x", "नमस्ते 👋🏽", "a".repeat(4000)]) {
    const sent = await lockMessage(text, chatKey, info, sahil.me, crypto.randomUUID());
    assert.ok(!JSON.stringify(sent).includes(text) || text === "x");
    assert.equal(await openMessage(sent, opened, info, sahil.card), text);
  }
});

test("the largest message fits what the server accepts", async () => {
  const sent = await lockMessage("👋".repeat(4000), chatKey, info, sahil.me, crypto.randomUUID());
  assert.ok(sent.ciphertext.length <= 22000, `${sent.ciphertext.length}`);
});

test("the same text never looks the same twice", async () => {
  const id = crypto.randomUUID();
  const one = await lockMessage("hi", chatKey, info, sahil.me, id);
  const two = await lockMessage("hi", chatKey, info, sahil.me, id);
  assert.notEqual(one.ciphertext, two.ciphertext);
});

test("a chat key copy can't be opened, changed, moved or faked by others", async () => {
  const copy = await lockChatSecret(secret, info, asha.card, sahil.me);
  const open = (c = copy, i = info, author = sahil.card, me = asha.me) =>
    openChatKey(c, i, author, me);
  await open();
  await assert.rejects(open(copy, info, sahil.card, stranger.me), "someone else's");
  await assert.rejects(open({ ...copy, locked_key: damage(copy.locked_key) }), "changed");
  await assert.rejects(open(copy, elsewhere), "moved to another chat");
  await assert.rejects(open(copy, { ...info, keyNumber: 2 }), "renumbered");
  await assert.rejects(open(copy, info, stranger.card), "wrong author");
  const fake = await lockChatSecret(secret, info, asha.card, stranger.me);
  await assert.rejects(open(fake), "made by a stranger");
});

test("a message can't be changed, moved or faked", async () => {
  const sent = await lockMessage("hi", chatKey, info, sahil.me, crypto.randomUUID());
  const open = (m = sent, i = info, sender = sahil.card, key = chatKey) =>
    openMessage(m, key, i, sender);
  assert.equal(await open(), "hi");
  await assert.rejects(open({ ...sent, ciphertext: damage(sent.ciphertext + "A".repeat(9)) }));
  await assert.rejects(open({ ...sent, nonce: "A".repeat(16) }), "changed nonce");
  await assert.rejects(open({ ...sent, client_id: crypto.randomUUID() }), "replayed as new");
  await assert.rejects(open(sent, elsewhere), "moved to another chat");
  await assert.rejects(open(sent, info, asha.card), "shown as someone else's");
  await assert.rejects(open(sent, info, sahil.card, await toChatKey(newChatSecret())));
  // Asha has the chat key too, but still can't write as Sahil.
  const forged = await lockMessage(
    "I owe you money",
    chatKey,
    info,
    { ...asha.me, id: sahil.me.id },
    crypto.randomUUID(),
  );
  await assert.rejects(open(forged), "forged by another member");
});
