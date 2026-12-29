import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { test } from "node:test";
import { clearDeviceKeys } from "../lib/crypto/device-keys";
import { rememberedKeys } from "../lib/crypto/friend-keys";

const real = { receive_public: "receive", sign_public: "sign" };
/** A new friend each time, so the tests can't get in each other's way. */
const friend = () => ({ id: crypto.randomUUID(), ...real });

test("the same keys are fine, however often they are seen", async () => {
  const asha = friend();
  for (let visit = 0; visit < 3; visit++) {
    assert.deepEqual(await rememberedKeys("me", asha), { ...real, changed: false });
  }
});

test("a swapped key is noticed, never used, and never replaces the real one", async () => {
  const asha = friend();
  await rememberedKeys("me", asha);
  for (const fake of [{ receive_public: "fake" }, { sign_public: "fake" }]) {
    for (let visit = 0; visit < 2; visit++) {
      const seen = await rememberedKeys("me", { ...asha, ...fake });
      assert.deepEqual(seen, { ...real, changed: true });
    }
  }
  // The server puts the real ones back.
  assert.deepEqual(await rememberedKeys("me", asha), { ...real, changed: false });
});

test("friends are remembered after logging out", async () => {
  const asha = friend();
  await rememberedKeys("me", asha);
  await clearDeviceKeys();
  const seen = await rememberedKeys("me", { ...asha, receive_public: "fake" });
  assert.equal(seen.changed, true);
});

test("each account on this browser has its own memory", async () => {
  const asha = friend();
  await rememberedKeys("me", { ...asha, receive_public: "other" });
  assert.equal((await rememberedKeys("someone else", asha)).changed, false);
});

test("if two tabs look at the same moment, only one is first", async () => {
  const asha = friend();
  const seen = await Promise.all(
    ["one", "two"].map((receive_public) =>
      rememberedKeys("me", { ...asha, receive_public }),
    ),
  );
  assert.equal(seen[0].receive_public, seen[1].receive_public);
  assert.deepEqual(seen.map(({ changed }) => changed).sort(), [false, true]);
});
