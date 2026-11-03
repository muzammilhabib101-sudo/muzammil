import { Icon } from "@/components/ui/Icon";
import { siteConfig } from "@/lib/site";
import styles from "../Chat.module.css";
import {
  type CardActions,
  CardHead,
  DeniedNote,
  ErrorCard,
  Pending,
  rateLimitedText,
  ReviewCard,
  SuccessCard,
  type ToolPart,
} from "./shared";

const ownerFirst = siteConfig.name.split(" ")[0];

/** `draftProjectPlan`: the proposal, with a shortcut to send it as a lead. */
export function ProposalCard({ part, onAction, disabled }: { part: ToolPart<"draftProjectPlan"> } & CardActions) {
  if (part.state === "output-error") return <ErrorCard>The plan couldn’t be drafted. Please try again.</ErrorCard>;
  if (part.state !== "output-available") return <Pending label="Drafting a plan for your project…" />;

  const { output } = part;
  if (output.status !== "ok") {
    return <ErrorCard>{output.status === "rate-limited" ? rateLimitedText : "The plan couldn’t be drafted. Please try again."}</ErrorCard>;
  }

  const { plan } = output;
  return (
    <div className={styles.card}>
      <CardHead
        icon="sparkle"
        title={plan.title}
        meta={`Draft plan · ${plan.timelineWeeks.min}–${plan.timelineWeeks.max} weeks (estimate)`}
      />
      <p className={styles.projectText}>{plan.summary}</p>

      <div>
        <p className={styles.cardSection}>Building blocks</p>
        <ul className={styles.planComponents}>
          {plan.components.map((c) => (
            <li key={c.name}>
              <strong>{c.name}</strong> {c.purpose}
            </li>
          ))}
        </ul>
      </div>

      <div>
        <p className={styles.cardSection}>Milestones</p>
        <ol className={styles.milestones}>
          {plan.milestones.map((m) => (
            <li key={m.name}>
              <p className={styles.milestoneName}>
                {m.name}
                <span>~{m.weeks} wk</span>
              </p>
              <p className={styles.milestoneText}>{m.deliverables.join(" · ")}</p>
            </li>
          ))}
        </ol>
      </div>

      {plan.stack.length > 0 && (
        <ul className={styles.projectTags} aria-label="Suggested stack">
          {plan.stack.map((tech) => (
            <li key={tech}>{tech}</li>
          ))}
        </ul>
      )}
      {plan.risks.length > 0 && (
        <p className={styles.cardHint}>
          <strong>To clarify:</strong> {plan.risks.join(" · ")}
        </p>
      )}

      <div className={styles.cardActions}>
        <button
          type="button"
          className={styles.cardPrimary}
          disabled={disabled}
          onClick={() => onAction(`Please send this plan and my project details to ${ownerFirst}.`)}
        >
          <Icon name="send" size={14} />
          Send to {ownerFirst}
        </button>
      </div>
    </div>
  );
}

/** `submitLead`: the visitor reviews their own details (never the private fit check). */
export function LeadCard({ part, onApprovalResponse, disabled }: { part: ToolPart<"submitLead"> } & CardActions) {
  switch (part.state) {
    case "input-streaming":
      return <Pending label="Preparing your project summary…" />;
    case "input-available":
    case "approval-responded":
      return <Pending label={`Sending to ${ownerFirst}…`} />;
    case "output-denied":
      return <DeniedNote>Not sent.</DeniedNote>;
    case "output-error":
      return <ErrorCard>Something went wrong sending your details.</ErrorCard>;
    case "output-available":
      return part.output.status === "sent" ? (
        <SuccessCard
          title={`Sent to ${ownerFirst}`}
          meta={`${part.output.planAttached ? "Your plan is attached. " : ""}Check your inbox for a confirmation.`}
        />
      ) : (
        <ErrorCard>
          {part.output.status === "rate-limited" ? rateLimitedText : "Your details couldn’t be sent right now."}
        </ErrorCard>
      );
    case "approval-requested": {
      if (part.approval.isAutomatic) return <Pending label="Preparing your project summary…" />;
      const { name, email, company, goal, scope, timeline, budget, includePlan } = part.input;
      return (
        <ReviewCard
          icon="send"
          title={`Send your project to ${ownerFirst}`}
          sendLabel="Send"
          approvalId={part.approval.id}
          onApprovalResponse={onApprovalResponse}
          disabled={disabled}
          rows={[
            { label: "Name", value: name },
            { label: "Email", value: email },
            ...(company ? [{ label: "Company", value: company }] : []),
            { label: "Goal", value: goal },
            { label: "Scope", value: scope },
            { label: "Timeline", value: timeline },
            { label: "Budget", value: budget },
            ...(includePlan ? [{ label: "Plan", value: "Drafted plan attached" }] : []),
          ]}
        />
      );
    }
  }
}
