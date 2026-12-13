/** A term safe to put inside a PostgREST or()/ilike filter: no pattern or syntax characters. */
export function searchTerm(raw: unknown, max = 60): string {
  if (typeof raw !== "string") return "";
  return raw.replace(/[%_\\,()*:."'`]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}
