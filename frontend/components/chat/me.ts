"use client";

import { createContext, useContext } from "react";
import type { components } from "@/lib/api/types";
import type { MyKeys } from "@/lib/crypto/keys";

/** The logged-in person, with the unlocked keys from this device. */
export type Me = components["schemas"]["UserPrivate"] & { keys: MyKeys };

export const MeContext = createContext<Me | undefined>(undefined);

export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe is only for the chat pages");
  return me;
}
