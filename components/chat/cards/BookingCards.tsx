import { Icon, type IconName } from "@/components/ui/Icon";
import { siteConfig } from "@/lib/site";
import { browserTimeZone, formatInZone, zonedTimeToUtc } from "@/lib/timezone";
import styles from "../Chat.module.css";
import {
  type CardActions,
  CardHead,
  DeniedNote,
  ErrorCard,
  Pending,
  rateLimitedText,
  ReviewCard,
  type ReviewRow,
  SuccessCard,
  type ToolPart,
} from "./shared";

const ownerFirst = siteConfig.name.split(" ")[0];

/** "Your time" plus "Muzammil's time" rows, the latter only when the zones differ. */
function timeRows(start: Date, timezone: string): ReviewRow[] {
  const rows: ReviewRow[] = [{ label: "Your time", value: formatInZone(start, timezone), caption: timezone }];
  if (timezone !== siteConfig.timezone) {
    rows.push({
      label: `${ownerFirst}’s time`,
      value: formatInZone(start, siteConfig.timezone),
      caption: siteConfig.timezoneLabel,
    });
  }
  return rows;
}

function ContactLink({ icon, href, label }: { icon: IconName; href: string; label: string }) {
  const external = href.startsWith("http");
  return (
    <li>
      <a href={href} {...(external && { target: "_blank", rel: "noopener noreferrer" })}>
        <Icon name={icon} size={15} />
        {label}
      </a>
    </li>
  );
}

/** `getBookingOptions`: booking link, live booking or in-chat request, and contact channels. */
export function BookingOptionsCard({ part, onAction, disabled }: { part: ToolPart<"getBookingOptions"> } & CardActions) {
  if (part.state === "output-error") return null;
  if (part.state !== "output-available") return <Pending label="Loading booking options…" />;

  const { call, bookingUrl, canBookInChat, canRequestInChat, responseTime, contact, ownerTimeZone } = part.output;
  const localZone = browserTimeZone();
  const inChat = canBookInChat
    ? { label: "See free times", icon: "calendar" as const, message: `Show me ${ownerFirst}'s free times.` }
    : canRequestInChat
      ? { label: "Request in chat", icon: "send" as const, message: "I'd like you to send a booking request for me." }
      : null;

  return (
    <div className={styles.card}>
      <CardHead icon="calendar" title={call.name} meta={`Video or phone · replies ${responseTime}`} />

      <div className={styles.cardActions}>
        {inChat && (
          <button type="button" className={styles.cardPrimary} onClick={() => onAction(inChat.message)} disabled={disabled}>
            <Icon name={inChat.icon} size={14} />
            {inChat.label}
          </button>
        )}
        {bookingUrl && (
          <a
            className={inChat ? styles.cardSecondary : styles.cardPrimary}
            href={bookingUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="calendar" size={15} />
            {inChat ? "Open booking page" : "Pick a time"}
          </a>
        )}
      </div>

      {bookingUrl && localZone && localZone !== ownerTimeZone && (
        <p className={styles.cardHint}>
          Booking pages show times in your local timezone ({localZone}), so they may differ from {ownerFirst}’s time in{" "}
          {siteConfig.timezoneLabel}. That’s expected.
        </p>
      )}

      <ul className={styles.contactList} aria-label="Other ways to get in touch">
        <ContactLink icon="mail" href={`mailto:${contact.email}`} label={contact.email} />
        <ContactLink icon="whatsapp" href={contact.whatsapp} label="WhatsApp" />
        <ContactLink icon="phone" href={contact.phoneHref} label={contact.phone} />
        <ContactLink icon="linkedin" href={contact.linkedin} label="LinkedIn" />
      </ul>
    </div>
  );
}

/** `checkAvailability`: real free slots, grouped by day in the visitor's timezone. */
export function SlotsCard({ part, onAction, disabled }: { part: ToolPart<"checkAvailability"> } & CardActions) {
  if (part.state === "output-error") return null;
  if (part.state !== "output-available") return <Pending label={`Checking ${ownerFirst}’s calendar…`} />;

  const { output } = part;
  if (!output.available) {
    return output.bookingUrl ? (
      <div className={styles.card}>
        <CardHead icon="calendar" title="Live booking isn’t available right now" meta="You can still pick a time here:" />
        <a className={styles.cardPrimary} href={output.bookingUrl} target="_blank" rel="noopener noreferrer">
          <Icon name="calendar" size={15} />
          Open booking page
        </a>
      </div>
    ) : null;
  }

  const day = new Intl.DateTimeFormat("en-US", { timeZone: output.timezone, weekday: "short", month: "short", day: "numeric" });
  const time = new Intl.DateTimeFormat("en-US", { timeZone: output.timezone, hour: "numeric", minute: "2-digit" });
  const days = new Map<string, typeof output.slots>();
  for (const slot of output.slots) {
    const key = day.format(new Date(slot.startUtc));
    days.set(key, [...(days.get(key) ?? []), slot]);
  }

  return (
    <div className={styles.card}>
      <CardHead
        icon="calendar"
        title={output.slots.length ? "Pick a time for your intro call" : "No free times in that range"}
        meta={`Shown in your time · ${output.timezone}`}
      />
      {[...days].map(([label, slots]) => (
        <div key={label} className={styles.slotDay}>
          <p className={styles.slotDayLabel}>{label}</p>
          <div className={styles.slotGrid}>
            {slots.map((slot) => (
              <button
                key={slot.startUtc}
                type="button"
                className={styles.slot}
                disabled={disabled}
                title={`${ownerFirst}’s time: ${slot.ownerLabel}`}
                onClick={() => onAction(`I'd like the ${slot.visitorLabel} slot.`)}
              >
                {time.format(new Date(slot.startUtc))}
              </button>
            ))}
          </div>
        </div>
      ))}
      <a className={styles.cardLink} href={output.moreTimesUrl} target="_blank" rel="noopener noreferrer">
        More times on the booking page
        <Icon name="arrowRight" size={14} />
      </a>
    </div>
  );
}

/** `bookMeeting`: review the chosen slot, then the live booking result. */
export function MeetingCard({ part, onApprovalResponse, disabled }: { part: ToolPart<"bookMeeting"> } & CardActions) {
  switch (part.state) {
    case "input-streaming":
      return <Pending label="Preparing your booking…" />;
    case "input-available":
    case "approval-responded":
      return <Pending label="Booking your call…" />;
    case "output-denied":
      return <DeniedNote>Not booked.</DeniedNote>;
    case "output-error":
      return <ErrorCard>Something went wrong booking that time.</ErrorCard>;
    case "output-available": {
      const { output } = part;
      if (output.status === "booked") {
        return (
          <SuccessCard title="You’re booked!" meta="Calendly is emailing you the invite and meeting link.">
            <dl className={styles.cardDetails}>
              <div className={styles.cardDetailRow}>
                <dt>Your time</dt>
                <dd>
                  {output.visitorTime}
                  <span className={styles.cardCaption}>{output.timezone}</span>
                </dd>
              </div>
              <div className={styles.cardDetailRow}>
                <dt>{ownerFirst}’s time</dt>
                <dd>{output.ownerTime}</dd>
              </div>
            </dl>
            <div className={styles.cardActions}>
              <a className={styles.cardSecondary} href={output.rescheduleUrl} target="_blank" rel="noopener noreferrer">
                Reschedule
              </a>
              <a className={styles.cardSecondary} href={output.cancelUrl} target="_blank" rel="noopener noreferrer">
                Cancel
              </a>
            </div>
          </SuccessCard>
        );
      }
      return (
        <ErrorCard>
          {output.status === "slot-taken"
            ? "That time was just taken. Please pick another one."
            : output.status === "rate-limited"
              ? rateLimitedText
              : "Live booking isn’t available right now."}
        </ErrorCard>
      );
    }
    case "approval-requested": {
      if (part.approval.isAutomatic) return <Pending label="Preparing your booking…" />;
      const { name, email, startUtc, timezone } = part.input;
      return (
        <ReviewCard
          icon="calendar"
          title="Confirm your intro call"
          sendLabel="Book this time"
          approvalId={part.approval.id}
          onApprovalResponse={onApprovalResponse}
          disabled={disabled}
          rows={[
            { label: "Name", value: name },
            { label: "Email", value: email },
            ...timeRows(new Date(startUtc), timezone),
            { label: "Length", value: `${siteConfig.introCall.minutes} minutes · free` },
          ]}
        />
      );
    }
  }
}

/** `requestAppointment`: emailed request (fallback when live booking is off). */
export function AppointmentCard({ part, onApprovalResponse, disabled }: { part: ToolPart<"requestAppointment"> } & CardActions) {
  switch (part.state) {
    case "input-streaming":
      return <Pending label="Preparing your request…" />;
    case "input-available":
    case "approval-responded":
      return <Pending label="Sending your request…" />;
    case "output-denied":
      return <DeniedNote>Request not sent.</DeniedNote>;
    case "output-error":
      return <ErrorCard>Something went wrong sending your request.</ErrorCard>;
    case "output-available":
      return part.output.status === "sent" ? (
        <SuccessCard title="Request sent" meta="Check your inbox for a confirmation email." />
      ) : (
        <ErrorCard>{part.output.status === "rate-limited" ? rateLimitedText : "Your request couldn’t be sent right now."}</ErrorCard>
      );
    case "approval-requested": {
      if (part.approval.isAutomatic) return <Pending label="Preparing your request…" />;
      const { name, email, date, time, timezone, notes } = part.input;
      const start = zonedTimeToUtc(date, time, timezone);
      return (
        <ReviewCard
          icon="calendar"
          title="Review your intro call request"
          sendLabel="Send request"
          approvalId={part.approval.id}
          onApprovalResponse={onApprovalResponse}
          disabled={disabled}
          rows={[
            { label: "Name", value: name },
            { label: "Email", value: email },
            ...(start ? timeRows(start, timezone) : [{ label: "Your time", value: `${date} ${time}`, caption: timezone }]),
            ...(notes ? [{ label: "Notes", value: notes }] : []),
          ]}
        />
      );
    }
  }
}
