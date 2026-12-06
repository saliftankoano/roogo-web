import { redirect } from "next/navigation";
import { getViewer } from "@/lib/team-tasks/server";
import { NotInstalled as NotInstalledError, listSales, moneySummary } from "@/lib/ventes-3d/server";
import { LoadFailed, MoneyPage, NotInstalled } from "@/components/admin/argent/shell";
import { CurrencyProvider } from "@/components/admin/argent/currency";
import { SalesList } from "@/components/admin/argent/SalesList";

export const dynamic = "force-dynamic";
export const metadata = { title: "Ventes 3D" };

export default async function Ventes3DPage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/");
  try {
    const [sales, summary] = await Promise.all([listSales(viewer), moneySummary("annee")]);
    return (
      <MoneyPage>
        <CurrencyProvider initialRate={summary.rate}>
          <SalesList sales={sales} yearCollected={summary.collectedFromSales} yearLabel={summary.periodLabel} />
        </CurrencyProvider>
      </MoneyPage>
    );
  } catch (error) {
    if (error instanceof NotInstalledError) return <MoneyPage><NotInstalled /></MoneyPage>;
    console.error("[ventes-3d] list page failed", { message: (error as Error)?.message });
    return <MoneyPage><LoadFailed what="La liste des ventes 3D" /></MoneyPage>;
  }
}
