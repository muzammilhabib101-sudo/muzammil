import { tool } from "ai";
import { z } from "zod";
import { type AgentContext, bookingUrl, oneLine } from "@/lib/agent/context";
import {
  CalendlyError,
  createInvitee,
  getEventType,
  isCalendlyConfigured,
  isSlotAvailable,
  listAvailableTimes,
  pauseLiveBooking,
} from "@/lib/calendly";
import { rateLimited } from "@/lib/rate-limit";
import { siteConfig } from "@/lib/site";
import { formatInZone, isValidTimeZone, nowInZone, zonedTimeToUtc } from "@/lib/timezone";

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_SLOTS = 12;
const MAX_SLOTS_PER_DAY = 3;

/** Calendly allows 100 API bookings a day per account, so keep each visitor modest. */
const BOOKING_LIMIT = { max: 3, windowMs: 60 * 60 * 1000 };
const AVAILABILITY_LIMIT = { max: 20, windowMs: 10 * 60 * 1000 };

function fallbackReason(error: unknown) {
  if (error instanceof CalendlyError && error.status === 403) {
    console.error("[chat] Calendly refused the request (403). Live booking needs a paid Calendly plan; pausing it for an hour.");
    pauseLiveBooking();
    return "plan-required" as const;
  }
  if (error instanceof CalendlyError && error.status === 429) return "busy" as const;
  return "error" as const;
}

export function createCalendlyTools({ ip, visitorTimeZone }: AgentContext) {
  const defaultZone = visitorTimeZone ?? siteConfig.timezone;

  return {
    checkAvailability: tool({
      description: `Look up ${siteConfig.name}'s real free slots for the ${siteConfig.introCall.name.toLowerCase()} on his calendar. Call it when the visitor wants to book and live booking is available. The UI shows the slots as buttons in the visitor's own time, so don't list them in your reply.`,
      inputSchema: z.object({
        fromDate: z
          .string()
          .optional()
          .describe("First day to search, YYYY-MM-DD in the visitor's timezone. Omit to start from today."),
        days: z.number().int().min(1).max(7).optional().describe("How many days to search (1–7). Default 7."),
        timezone: z
          .string()
          .optional()
          .describe("IANA timezone to show times in, only if the visitor named one different from their browser's."),
      }),
      execute: async ({ fromDate, days = 7, timezone }) => {
        const zone = timezone && isValidTimeZone(timezone) ? timezone : defaultZone;
        const fallback = { bookingUrl: bookingUrl() };
        if (!isCalendlyConfigured()) return { available: false as const, reason: "not-configured" as const, ...fallback };
        if (rateLimited(`slots:${ip}`, AVAILABILITY_LIMIT)) return { available: false as const, reason: "busy" as const, ...fallback };

        const now = Date.now() + 60_000;
        const from = zonedTimeToUtc(fromDate ?? nowInZone(zone).date, "00:00", zone)?.getTime() ?? now;
        const start = new Date(Math.max(from, now));
        const end = new Date(start.getTime() + days * DAY_MS);

        try {
          const [slots, eventType] = await Promise.all([listAvailableTimes(start, end), getEventType()]);

          // A few options per day reads better than twelve slots on one morning.
          const perDay = new Map<string, number>();
          const picked = slots.filter(({ startUtc }) => {
            const day = nowInZone(zone, new Date(startUtc)).date;
            const count = perDay.get(day) ?? 0;
            perDay.set(day, count + 1);
            return count < MAX_SLOTS_PER_DAY;
          });

          return {
            available: true as const,
            timezone: zone,
            ownerTimeZone: siteConfig.timezone,
            moreTimesUrl: eventType.schedulingUrl,
            slots: picked.slice(0, MAX_SLOTS).map(({ startUtc }) => ({
              startUtc,
              visitorLabel: formatInZone(new Date(startUtc), zone),
              ownerLabel: formatInZone(new Date(startUtc), siteConfig.timezone),
            })),
          };
        } catch (error) {
          console.error("[chat] Calendly availability lookup failed:", error);
          return { available: false as const, reason: fallbackReason(error), ...fallback };
        }
      },
    }),

    bookMeeting: tool({
      description: `Book the ${siteConfig.introCall.name.toLowerCase()} on ${siteConfig.name}'s calendar for a slot returned by checkAvailability. Only call it once you have the visitor's full name and email and they picked a slot. The visitor reviews and confirms in the UI before it's booked. Calendly then emails them the invite and meeting link.`,
      inputSchema: z
        .object({
          name: z.string().min(2).max(80).describe("The visitor's full name."),
          email: z.email().max(254).describe("The visitor's email address."),
          startUtc: z.string().describe("The chosen slot's startUtc, copied exactly from checkAvailability."),
          timezone: z.string().describe("The visitor's IANA timezone (the one the slots were shown in)."),
        })
        .refine((input) => isValidTimeZone(input.timezone), { message: "Invalid IANA timezone." })
        .refine((input) => Date.parse(input.startUtc) > Date.now(), {
          message: "That slot is invalid or in the past. Call checkAvailability again.",
        }),
      execute: async (input) => {
        if (!isCalendlyConfigured()) return { status: "unavailable" as const, bookingUrl: bookingUrl() };
        if (rateLimited(`book:${ip}`, BOOKING_LIMIT)) return { status: "rate-limited" as const };

        const start = new Date(input.startUtc);
        const times = {
          visitorTime: formatInZone(start, input.timezone),
          ownerTime: formatInZone(start, siteConfig.timezone),
          timezone: input.timezone,
        };

        try {
          // Slots go stale while the visitor chats; confirm before booking.
          if (!(await isSlotAvailable(start))) {
            return { status: "slot-taken" as const, note: "That time was just taken. Call checkAvailability again." };
          }
          const booking = await createInvitee({
            start,
            name: oneLine(input.name),
            email: oneLine(input.email),
            timezone: input.timezone,
          });
          return {
            status: "booked" as const,
            ...times,
            rescheduleUrl: booking.rescheduleUrl,
            cancelUrl: booking.cancelUrl,
            note: "Booked. Calendly is emailing the visitor the calendar invite and meeting link.",
          };
        } catch (error) {
          console.error("[chat] Calendly booking failed:", error);
          if (error instanceof CalendlyError && (error.status === 404 || error.status === 400)) {
            return { status: "slot-taken" as const, note: "That time is no longer available. Call checkAvailability again." };
          }
          const reason = fallbackReason(error);
          return {
            status: reason === "plan-required" ? ("unavailable" as const) : reason === "busy" ? ("busy" as const) : ("failed" as const),
            bookingUrl: bookingUrl(),
            note: "Live booking failed. Offer the booking link or requestAppointment instead.",
          };
        }
      },
    }),
  };
}
