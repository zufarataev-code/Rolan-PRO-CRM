import { loadPublicCabinet } from "@/features/client-cabinet/public";

import { CabinetChrome, CabinetContactLine, CabinetView } from "@/features/client-cabinet/cabinet-view";
import "@/features/client-cabinet/cabinet.css";

export const dynamic = "force-dynamic";

function CabinetMessage({ text }: { text: string }) {
  return (
    <CabinetChrome>
      <div className="cab-wrap">
        <div className="cab-hero">
          <div className="cab-kicker">Rolan Pro</div>
          <h1>Client cabinet</h1>
        </div>
        <CabinetContactLine />
        <div className="cab-body"><p className="cab-card">{text}</p></div>
      </div>
    </CabinetChrome>
  );
}

export default async function CabinetTokenPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const loaded = await loadPublicCabinet(token);
  if (loaded.reason === "off") return <CabinetMessage text="This cabinet is not open yet. Please contact Rolan Pro." />;
  if (!loaded.view) return <CabinetMessage text="This link is not valid or has expired. Please ask Rolan Pro for a new one." />;
  return <CabinetView view={loaded.view} />;
}
