"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { api, tryAgain } from "@/lib/api/client";
import { openLiveConnection } from "@/lib/api/live";
import { clearDeviceKeys, loadDeviceKeys } from "@/lib/crypto/device-keys";

export function Welcome() {
  const router = useRouter();
  const [name, setName] = useState<string>();
  const [error, setError] = useState<string>();
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let ignore = false;
    async function load() {
      const { data, response } = await api.GET("/me");
      if (ignore) return;
      if (response.status === 401) {
        await clearDeviceKeys();
        return router.replace("/login");
      }
      if (!data) return setError(tryAgain);
      // Browsers sometimes clear stored data. The password can unlock the keys again.
      const keys = await loadDeviceKeys(data.id);
      if (ignore) return;
      if (keys) setName(data.display_name);
      else router.replace("/login?unlock");
    }
    load().catch(() => {
      if (!ignore) setError(tryAgain);
    });
    return () => {
      ignore = true;
    };
  }, [router]);

  const ready = name !== undefined;
  useEffect(() => {
    if (!ready) return;
    // Also runs when this login is ended from another tab.
    const live = openLiveConnection(async () => {
      await clearDeviceKeys().catch(() => {});
      router.replace("/login");
    });
    return live.close;
  }, [ready, router]);

  async function logOut() {
    setError(undefined);
    setLeaving(true);
    try {
      const { response } = await api.POST("/auth/logout");
      if (response.ok) {
        await clearDeviceKeys();
        return router.replace("/login");
      }
    } catch {
      // Handled below, together with refusals from the backend.
    }
    setLeaving(false);
    setError(tryAgain);
  }

  return (
    <div className="m-auto flex flex-col items-center gap-8 text-center">
      {name && (
        <>
          <div>
            <h1 className="text-title">You&apos;re in, {name}</h1>
            <p className="mt-3 text-muted">Your chats will live here.</p>
          </div>
          <Button variant="secondary" disabled={leaving} onClick={logOut}>
            {leaving ? "Logging out" : "Log out"}
          </Button>
        </>
      )}
      {error && (
        <p role="alert" className="text-label text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
