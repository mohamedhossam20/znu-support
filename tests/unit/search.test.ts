import { describe, expect, it } from "vitest";
import { searchTerm } from "@/lib/search";
import { formatMinutes } from "@/components/dashboard";

describe("searchTerm", () => {
  it("removes characters that would change a PostgREST filter", () => {
    expect(searchTerm("a,b).or(id.eq.1")).toBe("a b or id eq 1");
    expect(searchTerm("100%_\\x")).toBe("100 x");
  });
  it("trims, squeezes and caps the length", () => {
    expect(searchTerm("  قاعة   204 ")).toBe("قاعة 204");
    expect(searchTerm("x".repeat(100))).toHaveLength(60);
    expect(searchTerm(undefined)).toBe("");
  });
});

describe("formatMinutes", () => {
  it("reads in minutes, hours or days", () => {
    expect(formatMinutes(null)).toBe("—");
    expect(formatMinutes(12)).toBe("12 دقيقة");
    expect(formatMinutes(135)).toBe("2 س 15 د");
    expect(formatMinutes(1500)).toBe("1 يوم 1 س");
  });
});
