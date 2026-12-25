"use client";

import { useEffect, useState } from "react";

const LABELS: Record<string, string> = {
  OWNER: "Владелец",
  MANAGER: "Менеджер",
  CONSULTANT: "Замерщик",
  INSTALLER: "Специалист по установке",
};

type Me = {
  data?: {
    preview?: unknown;
    user?: { roles?: string[]; heldRoles?: string[]; activeRole?: string | null };
  };
};

/** Header control. Hidden when the person holds one role. */
export function RoleSwitcher() {
  const [held, setHeld] = useState<string[]>([]);
  const [active, setActive] = useState("");

  useEffect(() => {
    let cancelled = false;
    fetch("/api/v1/auth/me")
      .then((response) => response.json())
      .then((payload: Me) => {
        if (cancelled || payload.data?.preview) return;
        const roles = payload.data?.user?.heldRoles ?? [];
        setHeld(roles);
        setActive(payload.data?.user?.activeRole || payload.data?.user?.roles?.[0] || "");
      })
      .catch(() => null);
    return () => {
      cancelled = true;
    };
  }, []);

  if (held.length < 2) return null;

  return (
    <label className="inline-flex min-h-11 items-center">
      <span className="sr-only">Кабинет</span>
      <select
        aria-label="Кабинет"
        className="min-h-11 rounded-md border border-[#d2e3da] bg-white px-2 text-sm font-semibold text-[#002e32]"
        value={active}
        onChange={async (event) => {
          const role = event.target.value;
          const response = await fetch("/api/v1/auth/active-role", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ role }),
          });
          const payload = (await response.json().catch(() => null)) as { data?: { destination?: string } } | null;
          if (!response.ok || !payload?.data?.destination) return;
          window.location.assign(payload.data.destination);
        }}
      >
        {held.map((role) => (
          <option key={role} value={role}>
            {LABELS[role] ?? role}
          </option>
        ))}
      </select>
    </label>
  );
}
