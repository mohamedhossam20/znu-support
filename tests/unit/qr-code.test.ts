import { describe, expect, it } from "vitest";
import { qrText, tokenFromQr } from "@/lib/qr-code";

const TOKEN = "abcDEF012345_-abcDEF0123";

describe("QR code of a place (QR-01)", () => {
  it("is read back by the scanner and holds no link", () => {
    expect(tokenFromQr(qrText(TOKEN))).toBe(TOKEN);
    expect(qrText(TOKEN)).not.toMatch(/https?:|www\.|\//);
  });

  it("reads labels printed earlier with a link", () => {
    expect(tokenFromQr(`https://support.example.test/r/${TOKEN}`)).toBe(TOKEN);
  });

  it("refuses codes that are not ours", () => {
    for (const other of ["", TOKEN, "ZNU:short", `ZNU:${TOKEN}/../x`, ` ZNU:${TOKEN}`, "https://example.test/", `https://example.test/x/r/${TOKEN}`]) {
      expect(tokenFromQr(other)).toBeNull();
    }
  });
});
