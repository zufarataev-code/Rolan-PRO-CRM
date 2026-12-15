/** Installer geofence. Enforcement is off until the owner turns INSTALLER_GEOFENCE_ENABLED on. */

export const GEOFENCE_MILES = 1;
export const DEFAULT_SHIFT_OPEN_HOURS = [7, 8] as const;
/** Off. Buttons are not blocked until this is turned on after sites have coordinates. */
export const INSTALLER_GEOFENCE_ENABLED = false;

export type LatLng = { lat: number; lng: number };

export function haversineMiles(from: LatLng, to: LatLng): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(to.lat - from.lat);
  const dLng = rad(to.lng - from.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(dLng / 2) ** 2;
  return 3958.7613 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function withinGeofence(from: LatLng, to: LatLng, miles = GEOFENCE_MILES): boolean {
  return haversineMiles(from, to) <= miles + 1e-6;
}

export function shiftMayOpen(localHour: number, hours: readonly number[] = DEFAULT_SHIFT_OPEN_HOURS): boolean {
  return hours.includes(localHour);
}

export function workMinutes(startedAt: Date, endedAt: Date): number {
  return Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 60_000));
}

export type GeofenceInput = {
  enabled: boolean;
  installer: LatLng | null;
  site: LatLng | null;
  localHour: number | null;
  openHours?: readonly number[];
  ownerOverride?: boolean;
};

export function geofenceDecision(input: GeofenceInput): { allowed: boolean; reason: string | null; override: boolean; miles: number | null } {
  if (!input.enabled) return { allowed: true, reason: null, override: false, miles: null };
  if (input.localHour != null && !shiftMayOpen(input.localHour, input.openHours)) {
    return { allowed: false, reason: "shift_not_open", override: false, miles: null };
  }
  if (!input.installer || !input.site) return { allowed: false, reason: "site_not_geocoded", override: false, miles: null };
  const miles = haversineMiles(input.installer, input.site);
  if (miles <= GEOFENCE_MILES + 1e-6) return { allowed: true, reason: null, override: false, miles };
  if (input.ownerOverride) return { allowed: true, reason: null, override: true, miles };
  return { allowed: false, reason: "outside_geofence", override: false, miles };
}
