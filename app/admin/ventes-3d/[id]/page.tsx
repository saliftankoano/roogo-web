import { notFound, redirect } from "next/navigation";
import { getTeamPeople, getViewer } from "@/lib/team-tasks/server";
import { NotInstalled as NotInstalledError, currentRate, getSale } from "@/lib/ventes-3d/server";
import { BackLink, LoadFailed, MoneyPage, NotInstalled } from "@/components/admin/argent/shell";
import { CurrencyProvider } from "@/components/admin/argent/currency";
import { SaleDetailView } from "@/components/admin/argent/SaleDetailView";

export const dynamic = "force-dynamic";
export const metadata = { title: "Vente 3D" };

export default async function SalePage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  try {
    const [result, rate, people] = await Promise.all([getSale(viewer, id), currentRate(), getTeamPeople(viewer).catch(() => [])]);
    if (!result.ok) notFound();
    return (
      <MoneyPage className="max-w-3xl">
        <BackLink href="/admin/ventes-3d">Ventes 3D</BackLink>
        <CurrencyProvider initialRate={rate}>
          <SaleDetailView detail={result.value} isFounder={viewer.isFounder} people={people.map((p) => ({ id: p.id, name: p.fullName }))} />
        </CurrencyProvider>
      </MoneyPage>
    );
  } catch (error) {
    if (error instanceof NotInstalledError) return <MoneyPage><NotInstalled /></MoneyPage>;
    console.error("[ventes-3d] detail page failed", { message: (error as Error)?.message });
    return <MoneyPage><LoadFailed what="Cette vente" /></MoneyPage>;
  }
}
