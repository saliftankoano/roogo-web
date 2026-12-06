// Follower counts for the grouped social card on Accueil (PRD « Accueil
// argent d'abord »): the latest reading of each network and the gain over the
// last 30 days, from team_goal_readings (written nightly and by Studio >
// Statistiques). Read-only.

import { supabaseAdmin } from "@/lib/supabase-admin";

export const FOLLOWER_METRICS = ["tiktok_followers", "facebook_followers", "instagram_followers", "youtube_subscribers"] as const;
export type FollowerMetric = (typeof FOLLOWER_METRICS)[number];

export type NetworkCount = { metric: FollowerMetric; value: number | null; gain30: number | null; measuredOn: string | null };
export type FollowersSummary = { networks: NetworkCount[]; total: number; gain30: number };

export async function followersSummary(now = new Date()): Promise<FollowersSummary | null> {
  const since = new Date(now.getTime() - 40 * 86_400_000).toISOString().slice(0, 10);
  const { data, error } = await supabaseAdmin
    .from("team_goal_readings")
    .select("metric, value, measured_on")
    .in("metric", FOLLOWER_METRICS as unknown as string[])
    .gte("measured_on", since)
    .order("measured_on", { ascending: false })
    .limit(400);
  if (error) {
    console.error("[accueil] follower readings failed", { code: error.code, message: error.message });
    return null;
  }
  const rows = (data ?? []) as { metric: FollowerMetric; value: number; measured_on: string }[];
  const target = new Date(now.getTime() - 30 * 86_400_000).toISOString().slice(0, 10);
  const networks = FOLLOWER_METRICS.map((metric): NetworkCount => {
    const own = rows.filter((r) => r.metric === metric);
    const latest = own[0];
    if (!latest) return { metric, value: null, gain30: null, measuredOn: null };
    // Oldest reading on or after 30 days ago (rows are newest first).
    const base = [...own].reverse().find((r) => r.measured_on >= target);
    return {
      metric,
      value: Number(latest.value),
      gain30: base && base.measured_on < latest.measured_on ? Number(latest.value) - Number(base.value) : null,
      measuredOn: latest.measured_on,
    };
  });
  const known = networks.filter((n) => n.value !== null);
  return {
    networks,
    total: known.reduce((a, n) => a + (n.value ?? 0), 0),
    gain30: known.reduce((a, n) => a + (n.gain30 ?? 0), 0),
  };
}
