import QRCode from "qrcode";

const INK = "#18401b";
const QUIET = 2; // plus the label's own white space around the code
const HOLE = 0.125; // radius of the logo's place, as a share of the code's width

/**
 * The QR code of a printed label, with the university logo in its centre. Level H can rebuild up
 * to 30% of the code; the logo's place takes about 5% of it, so phones still read it.
 */
export function qrWithLogo(text: string): string {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: "H" });
  const n = modules.size;
  const centre = n / 2;
  const hole = n * HOLE;
  let path = "";
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const outside = Math.hypot(x + 0.5 - centre, y + 0.5 - centre) > hole + 0.4;
      if (modules.get(y, x) && outside) path += `M${x} ${y}h1v1h-1z`;
    }
  }
  const logo = hole * 1.82;
  const at = centre - logo / 2;
  const box = n + QUIET * 2;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-QUIET} ${-QUIET} ${box} ${box}" shape-rendering="crispEdges">` +
    `<rect x="${-QUIET}" y="${-QUIET}" width="${box}" height="${box}" fill="#fff"/><path d="${path}" fill="${INK}"/>` +
    `<image href="/logo.png" x="${at}" y="${at}" width="${logo}" height="${logo}"/></svg>`
  );
}

/** Text height in mm: as large as `max`, smaller for a long text so it stays on the sheet. */
export function fitText(text: string, max: number, min: number): number {
  const LINE = 240; // usable width of the sheet, mm
  const CHAR = 0.5; // width of an average letter, as a share of its height
  return Math.max(min, Math.min(max, Math.floor((LINE / (CHAR * Math.max(text.length, 1))) * 10) / 10));
}
