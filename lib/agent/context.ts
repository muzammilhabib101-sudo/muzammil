import { stripControlChars } from "@/lib/rate-limit";

/** Per-request facts the agent's tools need. */
export type AgentContext = {
  /** Client IP, used for per-visitor rate limits. */
  ip: string;
  /** Visitor's IANA timezone from their browser, when known. */
  visitorTimeZone?: string;
};

/** Calendly / Cal.com link for instant booking. Optional; https only. */
export function bookingUrl(): string | null {
  const url = process.env.BOOKING_URL?.trim();
  return url && /^https:\/\//i.test(url) ? url : null;
}

/** Single-line value safe for email headers and subjects. */
export function oneLine(value: string): string {
  return stripControlChars(value).replace(/[\r\n]+/g, " ").trim();
}

/** Multi-line free text with control characters removed; undefined when empty. */
export function cleanText(value: string | undefined): string | undefined {
  return value ? stripControlChars(value).trim() || undefined : undefined;
}

export const firstName = (fullName: string) => fullName.trim().split(/\s+/)[0];
