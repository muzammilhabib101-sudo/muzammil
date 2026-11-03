import type { ChatAddToolApproveResponseFunction } from "ai";
import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";
import type { PortfolioAgentUIMessage } from "@/lib/agent/agent";
import { cn } from "@/lib/utils";
import styles from "../Chat.module.css";

export type Part = PortfolioAgentUIMessage["parts"][number];
export type ToolPart<NAME extends string> = Extract<Part, { type: `tool-${NAME}` }>;

/** Props every tool card receives from ChatPanel. */
export type CardActions = {
  /** Sends a message as the visitor (e.g. a slot or button choice). */
  onAction: (text: string) => void;
  onApprovalResponse: ChatAddToolApproveResponseFunction;
  /** True while the agent is busy, to avoid double submits. */
  disabled: boolean;
};

export function Pending({ label }: { label: string }) {
  return (
    <div className={cn(styles.card, styles.cardPending)} role="status">
      <span className={styles.spinner} aria-hidden="true" />
      {label}
    </div>
  );
}

export function CardHead({ icon, title, meta }: { icon: IconName; title: ReactNode; meta?: ReactNode }) {
  return (
    <div className={styles.cardHead}>
      <span className={styles.cardIcon} aria-hidden="true">
        <Icon name={icon} size={18} />
      </span>
      <div>
        <p className={styles.cardTitle}>{title}</p>
        {meta && <p className={styles.cardMeta}>{meta}</p>}
      </div>
    </div>
  );
}

export function SuccessCard({ title, meta, children }: { title: string; meta?: ReactNode; children?: ReactNode }) {
  return (
    <div className={cn(styles.card, styles.cardSuccessStack)} role="status">
      <div className={styles.cardSuccess}>
        <span className={styles.cardIcon} aria-hidden="true">
          <Icon name="check" size={18} />
        </span>
        <div>
          <p className={styles.cardTitle}>{title}</p>
          {meta && <p className={styles.cardMeta}>{meta}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}

export function ErrorCard({ children }: { children: ReactNode }) {
  return (
    <div className={cn(styles.card, styles.cardError)} role="alert">
      {children}
    </div>
  );
}

export const DeniedNote = ({ children }: { children: ReactNode }) => <p className={styles.cardNote}>{children}</p>;

export type ReviewRow = { label: string; value: ReactNode; caption?: ReactNode };

/**
 * Review-and-confirm card for tools that need the visitor's approval. Declining
 * sends a reason the model can read, so it asks what to change.
 */
export function ReviewCard({
  icon,
  title,
  rows,
  sendLabel,
  approvalId,
  onApprovalResponse,
  disabled,
}: {
  icon: IconName;
  title: string;
  rows: ReviewRow[];
  sendLabel: string;
  approvalId: string;
} & Pick<CardActions, "onApprovalResponse" | "disabled">) {
  const respond = (approved: boolean) =>
    onApprovalResponse({
      id: approvalId,
      approved,
      ...(!approved && {
        reason: "Not sent. The visitor clicked 'Edit details' and wants to change something first.",
      }),
    });

  return (
    <div className={styles.card}>
      <CardHead icon={icon} title={title} meta="Nothing is sent until you confirm." />
      <dl className={styles.cardDetails}>
        {rows.map(({ label, value, caption }) => (
          <div key={label} className={styles.cardDetailRow}>
            <dt>{label}</dt>
            <dd>
              {value}
              {caption && <span className={styles.cardCaption}>{caption}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <div className={styles.cardActions}>
        <button type="button" className={styles.cardPrimary} onClick={() => respond(true)} disabled={disabled}>
          <Icon name="send" size={14} />
          {sendLabel}
        </button>
        <button type="button" className={styles.cardSecondary} onClick={() => respond(false)} disabled={disabled}>
          Edit details
        </button>
      </div>
    </div>
  );
}

export const rateLimitedText = "Too many requests from this device. Please try again in a few minutes.";
