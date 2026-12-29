import assert from "node:assert/strict";
import { before, test } from "node:test";
import { createKeys, newRecoveryKey, recoveryUnlockKey } from "../lib/crypto/keys";
import { safetyCode } from "../lib/crypto/safety-code";

async function person() {
  const recovery = newRecoveryKey();
  const { mine } = await createKeys(await recoveryUnlockKey(recovery), recovery);
  const id = crypto.randomUUID();
  return {
    me: { id, keys: mine },
    card: { id, receive_public: mine.receive_public, sign_public: mine.sign_public },
  };
}
type Person = Awaited<ReturnType<typeof person>>;

let sahil: Person, asha: Person, stranger: Person;
before(async () => {
  [sahil, asha, stranger] = await Promise.all([person(), person(), person()]);
});

test("both people see the same code of 60 digits", async () => {
  const code = await safetyCode(sahil.me, asha.card);
  assert.deepEqual(code, await safetyCode(asha.me, sahil.card));
  assert.deepEqual(code, await safetyCode(sahil.me, asha.card));
  assert.equal(code.length, 12);
  for (const group of code) assert.match(group, /^\d{5}$/);
});

test("every friend has another code", async () => {
  const one = await safetyCode(sahil.me, asha.card);
  const other = await safetyCode(sahil.me, stranger.card);
  assert.notDeepEqual(one, other);
});

test("swapping any key of either person changes what the other sees", async () => {
  const code = await safetyCode(sahil.me, asha.card);
  for (const key of ["receive_public", "sign_public"] as const) {
    const fake = { [key]: stranger.card[key] };
    assert.notDeepEqual(await safetyCode(sahil.me, { ...asha.card, ...fake }), code);
    assert.notDeepEqual(await safetyCode(asha.me, { ...sahil.card, ...fake }), code);
  }
  const otherId = { ...asha.card, id: stranger.card.id };
  assert.notDeepEqual(await safetyCode(sahil.me, otherId), code);
});

test("someone in the middle can't show both the same code", async () => {
  // Each is told that the stranger's keys belong to the other.
  const { receive_public, sign_public } = stranger.card;
  const fake = { receive_public, sign_public };
  assert.notDeepEqual(
    await safetyCode(sahil.me, { ...asha.card, ...fake }),
    await safetyCode(asha.me, { ...sahil.card, ...fake }),
  );
});

test("the code never changes for the same keys", async () => {
  // Checked against a separate Python calculation. If this fails, codes that two people
  // compared earlier no longer match, and two versions of the app would disagree.
  const keys = { ...sahil.me.keys, receive_public: "receive-a", sign_public: "sign-a" };
  const friend = { id: "b", receive_public: "receive-b", sign_public: "sign-b" };
  const code = await safetyCode({ id: "a", keys }, friend);
  assert.equal(code.join(" "), "13675 44685 00433 44456 35033 38359 49574 34771 33382 72330 49239 63580");
});
