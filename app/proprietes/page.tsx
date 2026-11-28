import JsonLd from "@/components/JsonLd";
import { AllListingsDirectory } from "@/components/ListingLinks";
import { PropertiesClient } from "@/components/PropertiesClient";
import { fetchAllOnlineProperties } from "@/lib/data";
import { getPropertiesCollectionSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

// One read instead of two. The page used to fetch the first 100 live listings
// and then every live listing again (for the link directory), both with all
// columns. The grid's 100 are now taken from the full list, in the same order
// fetchProperties gave: newest first, sponsored listings ahead.
const GRID_LIMIT = 100;

export default async function PropertiesPage() {
  const allOnline = await fetchAllOnlineProperties();
  const properties = allOnline
    .slice(0, GRID_LIMIT)
    .sort((a, b) => Number(b.isSponsored) - Number(a.isSponsored));

  return (
    <>
      <JsonLd schema={getPropertiesCollectionSchema(properties)} />
      <PropertiesClient initialProperties={properties}>
        <AllListingsDirectory properties={allOnline} />
      </PropertiesClient>
    </>
  );
}
