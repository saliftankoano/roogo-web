"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useUser } from "@clerk/nextjs";
import {
  type EffectiveStaffLevel,
  type StaffCapability,
  capabilitiesForAccess,
  parseStaffGrants,
  resolveStaffLevel,
} from "@/lib/staff-access";

export type StaffAccess = {
  level: EffectiveStaffLevel | null;
  can: (capability: StaffCapability) => boolean;
  canAny: (capabilities: readonly StaffCapability[]) => boolean;
};

function buildAccess(
  level: EffectiveStaffLevel | null,
  grants: readonly StaffCapability[] = [],
): StaffAccess {
  const held = new Set(capabilitiesForAccess(level, grants));
  return {
    level,
    can: (capability) => held.has(capability),
    canAny: (capabilities) => capabilities.some((c) => held.has(c)),
  };
}

const StaffAccessContext = createContext<StaffAccess | null>(null);

/**
 * The admin layout works the level out on the server (where the rollout switch
 * lives) and hands it down, so the navigation and buttons never disagree with
 * what the API routes will allow.
 */
export function StaffAccessProvider({
  level,
  grants = [],
  children,
}: {
  level: EffectiveStaffLevel | null;
  grants?: StaffCapability[];
  children: ReactNode;
}) {
  const grantsKey = grants.join(",");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const access = useMemo(() => buildAccess(level, grants), [level, grantsKey]);
  return (
    <StaffAccessContext.Provider value={access}>
      {children}
    </StaffAccessContext.Provider>
  );
}

/**
 * Outside the admin layout (the public navbar shown to a signed-in staff
 * member) there is no server answer, so fall back to the Clerk metadata with
 * the rollout switch off. The API routes still enforce the real level.
 */
export function useStaffAccess(): StaffAccess {
  const provided = useContext(StaffAccessContext);
  const { user } = useUser();
  const metadata = user?.publicMetadata;
  const fallbackLevel = useMemo(
    () =>
      resolveStaffLevel(
        {
          userType: String(metadata?.userType ?? metadata?.user_type ?? ""),
          staffLevel: String(metadata?.staffLevel ?? ""),
        },
        { enforced: false },
      ),
    [metadata?.userType, metadata?.user_type, metadata?.staffLevel],
  );
  const fallbackGrants = parseStaffGrants(metadata?.staffGrants).join(",");
  const fallback = useMemo(
    () => buildAccess(fallbackLevel, fallbackGrants ? (fallbackGrants.split(",") as StaffCapability[]) : []),
    [fallbackLevel, fallbackGrants],
  );
  return provided ?? fallback;
}
