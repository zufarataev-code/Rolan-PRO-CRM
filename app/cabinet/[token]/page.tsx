import { loadPublicCabinet } from "@/features/client-cabinet/public";

import { CabinetView } from "@/features/client-cabinet/cabinet-view";
import "@/features/client-cabinet/cabinet.css";

export const dynamic = "force-dynamic";

export default async function CabinetTokenPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const loaded = await loadPublicCabinet(token);
  if (loaded.reason === "off") {
    return (
      <div className="cab"><div className="cab-wrap"><h1>Client cabinet</h1><p className="cab-card">This cabinet is not open yet. Please contact Rolan Pro.</p></div></div>
    );
  }
  if (!loaded.view) {
    return (
      <div className="cab"><div className="cab-wrap"><h1>Client cabinet</h1><p className="cab-card">This link is not valid or has expired. Please ask Rolan Pro for a new one.</p></div></div>
    );
  }
  return <CabinetView view={loaded.view} />;
}
