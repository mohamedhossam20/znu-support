import "server-only";
import { headers } from "next/headers";

/**
 * Client IP as set by our own nginx (X-Real-IP). nginx overwrites the header,
 * so the browser cannot spoof it in production. Returns null if not an IP.
 */
export async function clientIp(): Promise<string | null> {
  const h = await headers();
  const raw = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0] ?? "";
  const ip = raw.trim();
  return /^[0-9a-fA-F:.]{3,45}$/.test(ip) ? ip : null;
}
