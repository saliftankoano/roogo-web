// Production wiring shared by both entry points: service-role Supabase
// client, real fetch and the JSON logger. Supabase injects SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY into every Edge Function.

import { createClient } from "npm:@supabase/supabase-js@2.86.0";
import { type Store, supabaseStore } from "./store.ts";

let cached: Store | null = null;

export function productionStore(): Store {
  if (cached) return cached;
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY missing");
  cached = supabaseStore(
    createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }),
  );
  return cached;
}

export const env = (name: string) => Deno.env.get(name);

/** EdgeRuntime.waitUntil when running on Supabase; a detached promise elsewhere. */
export function waitUntil(p: Promise<unknown>): void {
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt && typeof rt.waitUntil === "function") rt.waitUntil(p);
  else p.catch(() => {});
}
