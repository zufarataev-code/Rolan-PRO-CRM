"use client";

import { useState } from "react";

export function EmployeeAvatar({ name, photo, size = 38 }: { name: string; photo?: string | null; size?: number }) {
  const [failedSrc, setFailedSrc] = useState<string>();
  // Photo data comes from the existing staff card. No third-party URLs are loaded.
  const src = photo && photo.length <= 150000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(photo) && photo !== failedSrc ? photo : null;
  const initials = name.trim().split(/\s+/u).slice(0, 2).map(part => Array.from(part)[0]).join("").toUpperCase();
  return (
    <span aria-hidden="true" style={{ width: size, height: size, display: "inline-grid", placeItems: "center", flex: "none", overflow: "hidden", borderRadius: "50%", border: "1px solid #73b9a8", background: "var(--muted, #0b4c46)", color: "var(--foreground, #e9fff4)", fontWeight: 700 }}>
      {src ? <img src={src} alt="" width={size} height={size} decoding="async" style={{ width: "100%", height: "100%", objectFit: "cover" }} onError={() => setFailedSrc(src)} /> : initials || "•"}
    </span>
  );
}
