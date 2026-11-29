import type { Metadata } from "next";
import { RecrutementClient } from "@/components/admin/recrutement/RecrutementClient";
import { urbanist } from "@/components/admin/team/font";
import { COMMERCIAL_OUAGA_SLUG, getAnyJobRole } from "@/lib/job-applications";

export const metadata: Metadata = { title: "Recrutement | Administration Roogo" };

export default async function RecrutementPage({
  searchParams,
}: {
  searchParams: Promise<{ poste?: string }>;
}) {
  const { poste } = await searchParams;
  const role = getAnyJobRole(poste) ?? getAnyJobRole(COMMERCIAL_OUAGA_SLUG)!;
  return (
    <div className={urbanist.className}>
      <RecrutementClient roleSlug={role.slug} />
    </div>
  );
}
