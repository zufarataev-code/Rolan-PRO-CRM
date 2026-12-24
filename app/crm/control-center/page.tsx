/** The control center, inside the one shell. The page itself stays where it is and is shown here. */
export default function CrmControlCenterPage() {
  return (
    <iframe
      title="Центр управления"
      src="/legacy-crm/control-center?embed=1"
      className="block h-[calc(100dvh-var(--crm-header-offset,3.75rem)-var(--crm-dock-height,0px))] w-full border-0 bg-transparent"
    />
  );
}
