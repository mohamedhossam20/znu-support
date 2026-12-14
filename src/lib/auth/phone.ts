/** Egyptian mobile, stored as 01XXXXXXXXX (spaces, dashes and +20 accepted when typed). */
export function normalizePhone(raw: string): string {
  let v = raw.replace(/[\s-]/g, "");
  if (v.startsWith("+20")) v = `0${v.slice(3)}`;
  else if (v.startsWith("0020")) v = `0${v.slice(4)}`;
  return v;
}

export const EGYPT_MOBILE = /^01[0125][0-9]{8}$/;
