import { redirect } from "next/navigation";
import { getViewer } from "@/lib/team-tasks/server";
import { rateHistory } from "@/lib/ventes-3d/server";
import { LoadFailed, MoneyPage, NotInstalled } from "@/components/admin/argent/shell";
import { RateEditor } from "@/components/admin/argent/RateEditor";

export const dynamic = "force-dynamic";
export const metadata = { title: "Taux USD" };

export default async function RatePage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/");
  try {
    const data = await rateHistory(viewer);
    if (!data.ready) return <MoneyPage className="max-w-2xl"><NotInstalled /></MoneyPage>;
    return (
      <MoneyPage className="max-w-2xl">
        <RateEditor rate={data.rate} history={data.history} />
      </MoneyPage>
    );
  } catch (error) {
    console.error("[taux-usd] page failed", { message: (error as Error)?.message });
    return <MoneyPage className="max-w-2xl"><LoadFailed what="Le taux" /></MoneyPage>;
  }
}
