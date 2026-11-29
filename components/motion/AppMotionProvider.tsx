"use client";

import { MotionConfig, PresenceContext, motion, useReducedMotion } from "framer-motion";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { roogoMotion } from "@/lib/motion";

const noopSubscribe = () => () => {};

/** False on the server and while the server's HTML is being hydrated, true afterwards. */
function useHydrated() {
  return useSyncExternalStore(noopSubscribe, () => true, () => false);
}

/**
 * Entrance animations must not hide the page a visitor just received.
 *
 * Framer Motion writes each element's `initial` state into the server's HTML,
 * so every `initial={{ opacity: 0 }}` on the site arrived invisible and stayed
 * that way until all the JavaScript had loaded and run: about 10 s for the
 * listings on a phone in Ouagadougou (estimated 2026-11-28), although the
 * listings were already in the page.
 *
 * Until hydration is done, this tells Framer Motion to start elements in their
 * finished state (the same switch `<AnimatePresence initial={false}>` uses),
 * so the server's HTML is readable as it arrives. Afterwards the switch is
 * off: everything that mounts later, and every page reached by a click, plays
 * its entrance exactly as before.
 */
function FirstPaintVisible({ children }: { children: ReactNode }) {
  const hydrated = useHydrated();
  const presence = useMemo(
    () => ({
      id: "roogo-first-paint",
      isPresent: true,
      register: () => () => {},
      initial: hydrated ? undefined : (false as const),
    }),
    [hydrated],
  );
  return <PresenceContext.Provider value={presence}>{children}</PresenceContext.Provider>;
}

function RouteEntrance({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const reduceMotion = useReducedMotion();
  const hydrated = useHydrated();
  const hasMounted = useRef(false);
  const shouldAnimate = hasMounted.current && !reduceMotion;

  useEffect(() => {
    hasMounted.current = true;
  }, []);

  return (
    <motion.div
      key={pathname}
      data-roogo-route={pathname}
      // First visit: a short CSS fade that starts with the first paint and
      // needs no JavaScript (see .roogo-first-paint in globals.css).
      className={hydrated ? undefined : "roogo-first-paint"}
      initial={shouldAnimate ? { opacity: 0.72 } : false}
      animate={{ opacity: 1 }}
      transition={roogoMotion.standard}
    >
      {children}
    </motion.div>
  );
}

export function AppMotionProvider({ children }: { children: ReactNode }) {
  return (
    <MotionConfig
      reducedMotion="user"
      transition={roogoMotion.standard}
    >
      <FirstPaintVisible>
        <RouteEntrance>{children}</RouteEntrance>
      </FirstPaintVisible>
    </MotionConfig>
  );
}
