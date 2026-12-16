/**
 * What a place's QR code holds (QR-01): a plain code, never a link, so a phone camera or any
 * other app outside the system has nothing to open. Only the scanner inside the system reads it.
 */
const PREFIX = "ZNU:";
const TOKEN = "[\\w-]{16,64}";
const CODE = new RegExp(`^${PREFIX}(${TOKEN})$`);
/** Labels printed before QR-01 hold a link. The link is closed, but the scanner still reads them. */
const OLD_LINK = new RegExp(`^https?://[^/\\s]+/r/(${TOKEN})$`);

export const qrText = (token: string) => `${PREFIX}${token}`;

/** The place's token, or null for a code that is not ours. */
export function tokenFromQr(text: string): string | null {
  return (CODE.exec(text) ?? OLD_LINK.exec(text))?.[1] ?? null;
}
