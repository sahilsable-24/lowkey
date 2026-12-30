// Remembers who is in each group. Someone new needs a genuine invitation from a person
// this browser already knows there, or the server may have added them.

import { remembered, type Row } from "./friend-keys";
import { isGenuine, type JoinProof } from "./invitations";

type Person = {
  id: string;
  receive_public: string;
  sign_public: string;
  proof: JoinProof | null;
};
export type Group = {
  id: string;
  members: (Person & { joined_at: string })[];
  former_members: (Person & { left_at: string })[];
};
type Seen = {
  /** Every invitation they used, so none can be shown again after they left. */
  proofs: string[];
  joined: string;
  gone: boolean;
};
type People = Record<string, Seen>;

const isLater = (one: string, other: string) => new Date(one) > new Date(other);
const proofOf = ({ proof }: Person) => (proof ? [proof.signature] : []);

function merge(one: Seen | undefined, two: Seen): Seen {
  if (!one) return two;
  const latest = isLater(one.joined, two.joined) ? one : two;
  return { ...latest, proofs: [...new Set([...one.proofs, ...two.proofs])] };
}

/** In one go, so that two tabs can't overwrite each other. Gives what was known before. */
async function remember(myId: string, groupId: string, news: People, onlyIfNew = false) {
  const about = `people ${groupId}`;
  const row: Row | undefined = await remembered("readwrite", (store) => {
    const found = store.get([myId, about]);
    found.addEventListener("success", () => {
      const before: Row | undefined = found.result;
      if (before && onlyIfNew) return;
      const people: People = before ? JSON.parse(before.value) : {};
      for (const [id, seen] of Object.entries(news)) people[id] = merge(people[id], seen);
      store.put({ myId, about, value: JSON.stringify(people) } satisfies Row);
    });
    return found;
  });
  return row && (JSON.parse(row.value) as People);
}

/**
 * For when I leave. If I come back, I can't check who came while I was away, so that is
 * like the first time. Never because of something the server says, or it could make me
 * forget just before it slips someone in.
 */
export async function forgetPeople(myId: string, groupId: string): Promise<void> {
  await remembered("readwrite", (store) => store.delete([myId, `people ${groupId}`]));
}

/**
 * The ids of members who nobody seems to have invited. The first time this browser sees a
 * group, it has to believe the server.
 */
export async function findStrangers(
  me: { id: string; sign_public: string },
  group: Group,
): Promise<string[]> {
  const members = group.members.filter(({ id }) => id !== me.id);
  const former = group.former_members.filter(({ id }) => id !== me.id);
  const everyone: People = {};
  for (const one of former) {
    everyone[one.id] = { proofs: proofOf(one), joined: one.left_at, gone: true };
  }
  for (const one of members) {
    everyone[one.id] = { proofs: proofOf(one), joined: one.joined_at, gone: false };
  }
  const known = await remember(me.id, group.id, everyone, true);
  if (!known) return [];

  const news: People = {};
  /** Unknown, or came back after leaving. */
  let unproven: Person[] = [];
  for (const one of former) {
    const seen = known[one.id];
    if (!seen) unproven.push(one);
    // An answer from before they came back could be late.
    else if (!seen.gone && isLater(one.left_at, seen.joined)) {
      news[one.id] = { ...seen, gone: true };
    }
  }
  for (const one of members) {
    const seen = known[one.id];
    if (!seen || seen.gone) unproven.push(one);
    else if (one.proof && !seen.proofs.includes(one.proof.signature)) {
      news[one.id] = everyone[one.id];
    }
  }

  const signers = new Map([...members, ...former, me].map((one) => [one.id, one]));
  const mayInvite = (id: string) =>
    id === me.id || (known[id] ? !known[id].gone : id in news) || id in news;
  // Someone new may have invited the next one, so look again after each that is genuine.
  for (let found = true; found; ) {
    found = false;
    for (const one of unproven) {
      const { proof } = one;
      if (!proof || known[one.id]?.proofs.includes(proof.signature)) continue;
      const inviter = signers.get(proof.invited_by);
      if (!inviter || !mayInvite(inviter.id)) continue;
      if (!(await isGenuine(proof, group.id, inviter, one))) continue;
      news[one.id] = everyone[one.id];
      unproven = unproven.filter((other) => other !== one);
      found = true;
      break;
    }
  }
  if (Object.keys(news).length > 0) await remember(me.id, group.id, news);
  const current = new Set(members.map(({ id }) => id));
  return unproven.map(({ id }) => id).filter((id) => current.has(id));
}
