import createClient from "openapi-fetch";
import type { paths } from "./types";

export const tryAgain =
  "Something went wrong. Check your connection and try again.";

// A 401 from these is a real answer, not a sign that the login needs renewing.
const noRenewal = /^\/api\/auth\//;

let renewal: Promise<boolean> | undefined;

/**
 * Swap the renewal token for a fresh login. Resolves to false if the user has to log in
 * again, and throws if the backend can't be reached, which must not log anyone out.
 */
async function renew(): Promise<boolean> {
  const send = () => fetch("/api/auth/refresh", { method: "POST" });
  // Tabs share one renewal token, so let them take turns where the browser supports it.
  const response = await (navigator.locks
    ? navigator.locks.request("lowkey-renew-login", send)
    : send());

  if (response.ok) return true;
  if (response.status === 401) return false;
  if (response.status === 409) {
    // Another tab has just renewed. Give its new cookies a moment to arrive.
    await new Promise((resolve) => setTimeout(resolve, 500));
    return true;
  }
  throw new Error(`Renewing the login failed with ${response.status}`);
}

/** Calls made at the same time share one renewal. */
export function renewLogin(): Promise<boolean> {
  renewal ??= renew().finally(() => {
    renewal = undefined;
  });
  return renewal;
}

/** Sends a request and, if the login has expired, renews it and tries once more. */
async function fetchWithRenewal(request: Request): Promise<Response> {
  const retry = request.clone();
  const response = await fetch(request);
  if (response.status !== 401 || noRenewal.test(new URL(request.url).pathname)) {
    return response;
  }
  return (await renewLogin()) ? fetch(retry) : response;
}

/** Calls the backend. Paths, inputs and replies are checked against its own API spec. */
export const api = createClient<paths>({
  baseUrl: "/api",
  fetch: fetchWithRenewal,
});
