// Remembers an invite link in this tab, while its owner logs in or signs up first.

const place = "lowkey-invite";
/** For browsers that don't allow storing anything. Lost when the page is refreshed. */
let kept: string | null = null;

export function rememberInvite(token: string) {
  kept = token;
  try {
    sessionStorage.setItem(place, token);
  } catch {}
}

export function pendingInvite(): string | null {
  try {
    return sessionStorage.getItem(place) ?? kept;
  } catch {
    return kept;
  }
}

/** Call when it was used, turned down, or doesn't work. */
export function forgetInvite() {
  kept = null;
  try {
    sessionStorage.removeItem(place);
  } catch {}
}

/** Where to go after logging in or signing up. */
export const afterLogin = () => (pendingInvite() ? "/join" : "/chats");
