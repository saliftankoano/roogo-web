import { notFound, redirect } from "next/navigation";
import { getViewer } from "@/lib/team-tasks/server";
import { NotInstalled as NotInstalledError, contractFieldsFrom, currentRate, getSale } from "@/lib/ventes-3d/server";
import { BackLink, LoadFailed, MoneyPage, NotInstalled } from "@/components/admin/argent/shell";
import { CurrencyProvider } from "@/components/admin/argent/currency";
import { ContractEditor } from "@/components/admin/argent/ContractEditor";

export const dynamic = "force-dynamic";
export const metadata = { title: "Contrat visite 3D" };

export default async function ContractPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  try {
    const [result, rate] = await Promise.all([getSale(viewer, id), currentRate()]);
    if (!result.ok) notFound();
    const { sale, tranches, contracts } = result.value;
    const latest = contracts[0] ?? null;
    const initial = latest?.fields ?? contractFieldsFrom(sale, { roogoSignatory: viewer.fullName, signingPlace: sale.city ?? "Ouagadougou" });
    return (
      <MoneyPage className="max-w-6xl">
        <BackLink href={`/admin/ventes-3d/${sale.id}`}>{sale.establishment}</BackLink>
        <CurrencyProvider initialRate={rate}>
          <ContractEditor
            sale={sale}
            tranches={tranches.map((t) => ({ position: t.position, percent: t.percent, label: t.trigger === "date" && t.due_date ? `le ${t.due_date}` : t.triggerLabel.toLowerCase(), amount: Number(t.amount_fcfa) }))}
            initial={initial}
            latestVersion={latest?.version ?? null}
          />
        </CurrencyProvider>
      </MoneyPage>
    );
  } catch (error) {
    if (error instanceof NotInstalledError) return <MoneyPage><NotInstalled /></MoneyPage>;
    console.error("[ventes-3d] contract page failed", { message: (error as Error)?.message });
    return <MoneyPage><LoadFailed what="Le contrat" /></MoneyPage>;
  }
}
