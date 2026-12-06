import { redirect } from "next/navigation";
import { getTeamPeople, getViewer } from "@/lib/team-tasks/server";
import { BackLink, MoneyPage } from "@/components/admin/argent/shell";
import { CurrencyProvider } from "@/components/admin/argent/currency";
import { NewSaleForm } from "@/components/admin/argent/NewSaleForm";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nouvelle vente 3D" };

export default async function NewSalePage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/");
  const people = await getTeamPeople(viewer).catch(() => []);
  return (
    <MoneyPage className="max-w-3xl">
      <BackLink href="/admin/ventes-3d">Ventes 3D</BackLink>
      <CurrencyProvider>
        <NewSaleForm people={people.map((p) => ({ id: p.id, name: p.fullName }))} me={viewer.id} />
      </CurrencyProvider>
    </MoneyPage>
  );
}
