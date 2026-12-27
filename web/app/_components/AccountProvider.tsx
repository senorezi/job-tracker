"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";
import type { Me } from "@/app/api/me/route";
import { ME_API } from "@/lib/routes";
import { useJson } from "./useJson";

type Account = { me: Me | null; error: string | null; reload: () => void };

const AccountContext = createContext<Account>({ me: null, error: null, reload: () => {} });

/** Asks once who's signed in, for the header and every page: the pages themselves are the same for everyone. */
export function AccountProvider({ children }: { children: ReactNode }) {
  const { body: me, error, retry: reload } = useJson<Me>(ME_API);
  const signedIn = Boolean(me?.user);

  useEffect(() => {
    // The Back button can bring back a page as it was before signing in or out. One that
    // showed something private starts over, so it's gone at once if you've signed out.
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      if (signedIn) window.location.reload();
      else reload();
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, [signedIn, reload]);

  return <AccountContext value={{ me, error, reload }}>{children}</AccountContext>;
}

export const useAccount = () => useContext(AccountContext);
