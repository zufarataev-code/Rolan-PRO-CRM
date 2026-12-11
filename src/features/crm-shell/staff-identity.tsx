import { useState } from "react";

export function staffInitials(name: string) {
  return name.trim().split(/\s+/u).filter(Boolean).slice(0, 2).map(part => Array.from(part)[0]).join("").toUpperCase() || "?";
}

export function StaffIdentity({ name, role, photo }: { name: string; role: "owner" | "manager"; photo?: string | null }) {
  const displayName = name.trim() || "Сотрудник";
  const roleLabel = role === "owner" ? "Владелец" : "Менеджер";
  const [brokenPhoto, setBrokenPhoto] = useState<string | null>(null);
  return (
    <div className="rp-crm-staff" role="group" aria-label={`${displayName} · ${roleLabel}`} title={`${displayName} · ${roleLabel}`}>
      <span className="rp-crm-staff-portrait" aria-hidden="true">
        {staffInitials(name)}
        {photo && photo !== brokenPhoto ? (
          // This is the existing private employee photo (small raster data URL), not a remote image.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt="" onError={() => setBrokenPhoto(photo)} />
        ) : null}
      </span>
      <span className="rp-crm-staff-label">
        <b>{displayName}</b>
        <small>{roleLabel}</small>
      </span>
    </div>
  );
}
