export type StatusOption = { value: string; label: string };

export const HORSE_STATUSES: StatusOption[] = [
  { value: "active", label: "Activo" },
  { value: "inactive", label: "Inactivo" },
  { value: "archived", label: "Archivado" },
];

export const RIDER_STATUSES: StatusOption[] = HORSE_STATUSES;

export const TRACKED_STATUSES = ["active", "inactive"];

export function isTracked(status: string | null | undefined) {
  return TRACKED_STATUSES.includes(status ?? "active");
}
