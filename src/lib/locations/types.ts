export const BUILDING_TYPES = ["administrative", "educational"] as const;
export type BuildingType = (typeof BUILDING_TYPES)[number];

export const LOCATION_TYPES = ["lecture_hall", "auditorium", "lab", "room", "office", "workstation"] as const;
export type LocationType = (typeof LOCATION_TYPES)[number];

export const BUILDING_TYPE_LABELS: Record<BuildingType, string> = {
  administrative: "إداري",
  educational: "تعليمي",
};

export const LOCATION_TYPE_LABELS: Record<LocationType, string> = {
  lecture_hall: "قاعة محاضرات",
  auditorium: "مدرج",
  lab: "معمل",
  room: "غرفة",
  office: "مكتب",
  workstation: "محطة عمل (كمبيوتر)",
};

/** Location types offered first for each building type (Planning §6.1, §6.2). */
export const TYPES_BY_BUILDING: Record<BuildingType, LocationType[]> = {
  educational: ["lecture_hall", "auditorium", "lab", "room", "office", "workstation"],
  administrative: ["workstation", "office", "room", "lab", "lecture_hall", "auditorium"],
};

export type Building = {
  id: string;
  code: string;
  name: string;
  type: BuildingType;
  orgUnitId: string;
  isActive: boolean;
};

export type Floor = { id: string; buildingId: string; name: string; level: number; isActive: boolean };

export type AdminLocation = {
  id: string;
  floorId: string;
  floorName: string;
  name: string;
  type: LocationType;
  isActive: boolean;
  code: string;
  token: string;
  workstationUserId: string;
  workstationUserName: string;
};

/**
 * One location per line: "name" or "name | code". Numbered rooms use their existing
 * number as the code; a line without a code gets the next free number (decision 2026-12-12).
 */
export function parseLocationLines(lines: string): { name: string; code: string }[] {
  return lines
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [name, code = ""] = l.split("|").map((p) => p.trim());
      return { name, code: code.toUpperCase() };
    });
}
