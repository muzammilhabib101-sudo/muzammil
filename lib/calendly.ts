import { siteConfig } from "@/lib/site";

/*
 * Minimal Calendly API v2 client for the agent (server-only).
 * Docs: https://developer.calendly.com/api-docs
 *
 * Needs a Personal Access Token with users:read, event_types:read,
 * availability:read and scheduled_events:write. Booking through the API
 * (POST /invitees) only works on paid Calendly plans; Free returns 403.
 */

// Overridable only so the agent can be tested against a local mock server.
const API_BASE = (process.env.CALENDLY_API_BASE || "https://api.calendly.com").replace(/\/+$/, "");

const token = () => process.env.CALENDLY_TOKEN?.trim() || "";

// Set after a 403 (e.g. Free plan), so the agent stops offering live booking for a while.
let unavailableUntil = 0;

/** True when live booking should be offered: a token is set and Calendly hasn't refused us recently. */
export const isCalendlyConfigured = () => token() !== "" && Date.now() >= unavailableUntil;

export function pauseLiveBooking(ms = 60 * 60 * 1000) {
  unavailableUntil = Date.now() + ms;
}

export class CalendlyError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "CalendlyError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new CalendlyError(res.status, `Calendly ${res.status} on ${path}: ${body.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

type RawEventType = {
  uri: string;
  name: string;
  duration: number;
  scheduling_url: string;
  locations?: Array<{ kind: string }> | null;
};

export type EventType = {
  uri: string;
  name: string;
  duration: number;
  schedulingUrl: string;
  /** Location kind sent when booking, if the event type has one. */
  locationKind?: string;
};

// Locations that need extra details from the invitee (e.g. their phone number),
// which the agent doesn't collect. Booking those falls back to the link.
const INVITEE_INPUT_LOCATIONS = new Set(["ask_invitee", "outbound_call"]);

function toEventType(raw: RawEventType): EventType {
  return {
    uri: raw.uri,
    name: raw.name,
    duration: raw.duration,
    schedulingUrl: raw.scheduling_url,
    locationKind: raw.locations?.[0]?.kind,
  };
}

async function loadEventType(): Promise<EventType> {
  const configured = process.env.CALENDLY_EVENT_TYPE_URI?.trim();
  if (configured) {
    const id = configured.split("/").pop();
    const { resource } = await request<{ resource: RawEventType }>(`/event_types/${id}`);
    return toEventType(resource);
  }

  const { resource: me } = await request<{ resource: { uri: string } }>("/users/me");
  const { collection } = await request<{ collection: RawEventType[] }>(
    `/event_types?${new URLSearchParams({ user: me.uri, active: "true", count: "100" })}`,
  );
  const match = collection.find((e) => e.duration === siteConfig.introCall.minutes) ?? collection[0];
  if (!match) throw new CalendlyError(404, "No active Calendly event types found.");
  return toEventType(match);
}

let eventType: Promise<EventType> | null = null;

/** The intro-call event type (CALENDLY_EVENT_TYPE_URI, or the first 30-minute one). Cached. */
export function getEventType(): Promise<EventType> {
  eventType ??= loadEventType().catch((error) => {
    eventType = null;
    throw error;
  });
  return eventType;
}

/** Open slots between two instants (Calendly allows up to 31 days per call). */
export async function listAvailableTimes(start: Date, end: Date): Promise<Array<{ startUtc: string }>> {
  const { uri } = await getEventType();
  const params = new URLSearchParams({ event_type: uri, start_time: start.toISOString(), end_time: end.toISOString() });
  const { collection } = await request<{ collection: Array<{ status: string; start_time: string }> }>(
    `/event_type_available_times?${params}`,
  );
  return collection
    .filter((slot) => slot.status === "available")
    .map((slot) => ({ startUtc: new Date(slot.start_time).toISOString() }));
}

export async function isSlotAvailable(start: Date): Promise<boolean> {
  const slots = await listAvailableTimes(start, new Date(start.getTime() + 60 * 60 * 1000));
  return slots.some((slot) => slot.startUtc === start.toISOString());
}

export type Booking = { uri: string; cancelUrl: string; rescheduleUrl: string };

/** Books the slot. Calendly sends its usual confirmation emails and calendar invites. */
export async function createInvitee(input: {
  start: Date;
  name: string;
  email: string;
  timezone: string;
}): Promise<Booking> {
  const { uri, locationKind } = await getEventType();
  if (locationKind && INVITEE_INPUT_LOCATIONS.has(locationKind)) {
    throw new CalendlyError(422, `Event type location "${locationKind}" needs invitee details.`);
  }
  const { resource } = await request<{ resource: { uri: string; cancel_url: string; reschedule_url: string } }>(
    "/invitees",
    {
      method: "POST",
      body: JSON.stringify({
        event_type: uri,
        start_time: input.start.toISOString(),
        invitee: { name: input.name, email: input.email, timezone: input.timezone },
        ...(locationKind && { location: { kind: locationKind } }),
      }),
    },
  );
  return { uri: resource.uri, cancelUrl: resource.cancel_url, rescheduleUrl: resource.reschedule_url };
}
