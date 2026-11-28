import { GovOrgChartExplorer } from "@/components/GovOrgChartExplorer";
import { getInitialGovDataset } from "@/lib/gov-data-loader";

export default function HomePage() {
  const dataset = getInitialGovDataset();

  return (
    <GovOrgChartExplorer
      initialData={dataset.nodes}
      initialSourceMode={dataset.sourceMode}
      initialSyncedAt={dataset.syncedAt}
    />
  );
}
