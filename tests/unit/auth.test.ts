import { describe, expect, it } from "vitest";
import { usernameBase } from "@/lib/auth/username";
import { generatePassword, passwordSchema } from "@/lib/auth/password";
import { hashToken, newToken } from "@/lib/auth/tokens";

describe("usernameBase", () => {
  it("uses first initial and transliterated last name", () => {
    expect(usernameBase("كريم طه")).toBe("k.th");
    expect(usernameBase("رانيا مصطفى")).toBe("r.mstfa");
  });
  it("drops titles and the definite article", () => {
    expect(usernameBase("م. أحمد الشناوي")).toBe("a.shnawy");
    expect(usernameBase("د. محمود العوضي")).toBe("m.awdy");
  });
  it("joins compound 'عبد' last names", () => {
    expect(usernameBase("هاني عبد الفتاح")).toBe("h.abdelftah");
    expect(usernameBase("سارة عبدالله")).toBe("s.abdellh");
  });
  it("keeps latin names", () => {
    expect(usernameBase("Mohamed Hossam")).toBe("m.hossam");
  });
  it("falls back for empty or unusable names", () => {
    expect(usernameBase("   ")).toBe("user.znu");
    expect(usernameBase("123")).toBe("user.znu");
  });
  it("only produces allowed characters", () => {
    expect(usernameBase("أُسامة   الجَمّال")).toMatch(/^[a-z][a-z0-9.]+$/);
  });
});

describe("passwords", () => {
  it("generated passwords meet the policy", () => {
    for (let i = 0; i < 200; i++) {
      expect(passwordSchema.safeParse(generatePassword()).success).toBe(true);
    }
  });
  it("rejects weak passwords", () => {
    for (const weak of ["short1!", "alllowercase1!", "ALLUPPER1!", "NoDigits!!", "NoSymbol123"]) {
      expect(passwordSchema.safeParse(weak).success).toBe(false);
    }
  });
});

describe("tokens", () => {
  it("stores only a hash that matches the token", () => {
    const { token, hash } = newToken();
    expect(token.length).toBeGreaterThanOrEqual(43);
    expect(hash).toBe(hashToken(token));
    expect(hash).not.toContain(token);
  });
});

describe("normalizePhone (REG-02)", () => {
  it("accepts the usual ways of typing an Egyptian mobile", async () => {
    const { normalizePhone, EGYPT_MOBILE } = await import("@/lib/auth/phone");
    for (const typed of ["01012345678", "010 1234 5678", "010-1234-5678", "+201012345678", "00201012345678"]) {
      expect(normalizePhone(typed)).toBe("01012345678");
    }
    expect(EGYPT_MOBILE.test("01512345678")).toBe(true);
    for (const bad of ["0101234567", "01312345678", "0221234567", "1012345678"]) {
      expect(EGYPT_MOBILE.test(normalizePhone(bad))).toBe(false);
    }
  });
});
