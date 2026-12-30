import "fake-indexeddb/auto";
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { acceptInvitation, newInvitation, type JoinProof } from "../lib/crypto/invitations";
import { createKeys, newRecoveryKey } from "../lib/crypto/keys";
import { findStrangers, forgetPeople, type Group } from "../lib/crypto/known-people";
import { derivePasswordSecrets, kdfRounds, newSalt } from "../lib/crypto/password-secrets";

async function person() {
  const { unlockKey } = await derivePasswordSecrets("Quiet-room-7", newSalt(), kdfRounds);
  const { mine } = await createKeys(unlockKey, newRecoveryKey());
  const id = crypto.randomUUID();
  const { receive_public, sign_public } = mine;
  return { me: { id, keys: mine }, card: { id, receive_public, sign_public } };
}
type Person = Awaited<ReturnType<typeof person>>;

let sahil: Person, asha: Person, ravi: Person, meera: Person;
before(async () => {
  [sahil, asha, ravi, meera] = await Promise.all([1, 2, 3, 4].map(person));
});

/** What the server passes on after `who` joined with a link from `inviter`. */
async function joined(groupId: string, inviter: Person, who: Person): Promise<JoinProof> {
  const invitation = await newInvitation(groupId, inviter.me);
  const { secret, sign_public, signature } = invitation;
  return {
    invited_by: inviter.card.id,
    invite_public: sign_public,
    invite_signature: signature,
    ...(await acceptInvitation(secret, sign_public, groupId, who.me)),
  };
}

const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 12, minute)).toISOString();
const member = (one: Person, proof: JoinProof | null = null, minute = 0) => ({
  ...one.card,
  proof,
  joined_at: at(minute),
});
const left = (one: Person, minute: number, proof: JoinProof | null = null) => ({
  ...one.card,
  proof,
  left_at: at(minute),
});
type Members = Group["members"];
type Former = Group["former_members"];

/** What Asha's browser says, in a group that it first saw with only Sahil and her. */
async function newGroup() {
  const id = crypto.randomUUID();
  const see = (members: Members, former_members: Former = []) =>
    findStrangers(asha.card, {
      id,
      members: [member(sahil), member(asha), ...members],
      former_members,
    });
  assert.deepEqual(await see([]), []);
  return { id, see };
}

test("someone with a genuine invitation is welcome", async () => {
  const { id, see } = await newGroup();
  const proof = await joined(id, sahil, ravi);
  assert.deepEqual(await see([member(ravi, proof, 1)]), []);
  assert.deepEqual(await see([member(ravi, proof, 1)]), []);
});

test("someone the server added is noticed, every time", async () => {
  const { see } = await newGroup();
  for (let time = 0; time < 2; time += 1) {
    assert.deepEqual(await see([member(ravi, null, 1)]), [ravi.card.id]);
  }
});

test("a forged invitation is noticed", async () => {
  const { id, see } = await newGroup();
  const real = await joined(id, sahil, ravi);
  const fakes: Record<string, JoinProof> = {
    "for someone else": await joined(id, sahil, meera),
    "for another group": await joined(crypto.randomUUID(), sahil, ravi),
    "made by a stranger": await joined(id, meera, ravi),
    "in someone's name": { ...(await joined(id, meera, ravi)), invited_by: sahil.card.id },
    "by the newcomer": await joined(id, ravi, ravi),
    "with another join": { ...real, signature: (await joined(id, sahil, ravi)).signature },
  };
  for (const [what, proof] of Object.entries(fakes)) {
    assert.deepEqual(await see([member(ravi, proof, 1)]), [ravi.card.id], what);
  }
  assert.deepEqual(await see([member(ravi, real, 1)]), []);
});

test("swapped keys do not fit the invitation", async () => {
  const { id, see } = await newGroup();
  const proof = await joined(id, sahil, ravi);
  const { receive_public } = meera.card;
  const swapped = { ...member(ravi, proof, 1), receive_public };
  assert.deepEqual(await see([swapped]), [ravi.card.id]);
});

test("newcomers can invite others, also if they left again", async () => {
  const { id, see } = await newGroup();
  const first = await joined(id, sahil, ravi);
  const second = await joined(id, ravi, meera);
  assert.deepEqual(await see([member(meera, second, 2)], [left(ravi, 3, first)]), []);

  const other = await newGroup();
  const byStranger = await joined(other.id, ravi, meera);
  const both = [member(ravi, null, 1), member(meera, byStranger, 2)];
  const strangers = await other.see(both);
  assert.deepEqual(strangers.sort(), [ravi.card.id, meera.card.id].sort());
});

test("coming back takes a new invitation", async () => {
  const { id, see } = await newGroup();
  const first = await joined(id, sahil, ravi);
  assert.deepEqual(await see([member(ravi, first, 1)]), []);
  assert.deepEqual(await see([], [left(ravi, 2, first)]), []);
  assert.deepEqual(await see([member(ravi, first, 3)]), [ravi.card.id]);
  const again = await joined(id, sahil, ravi);
  assert.deepEqual(await see([member(ravi, again, 3)]), []);
});

test("after leaving myself I start afresh", async () => {
  const { id, see } = await newGroup();
  // Invited by someone who left before I came back, so I never hear of them.
  const proof = await joined(id, ravi, meera);
  assert.deepEqual(await see([member(meera, proof, 1)]), [meera.card.id]);
  await forgetPeople(asha.card.id, id);
  assert.deepEqual(await see([member(meera, proof, 1)]), []);
});

test("half a link does not work", async () => {
  const id = crypto.randomUUID();
  const { secret, sign_public } = await newInvitation(id, sahil.me);
  const other = await newInvitation(id, sahil.me);
  for (const wrong of [secret.slice(0, 20), other.secret, ""]) {
    await assert.rejects(acceptInvitation(wrong, sign_public, id, ravi.me));
  }
});
