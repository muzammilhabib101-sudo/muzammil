"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithApprovalResponses } from "ai";
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { assistantConfig } from "@/lib/assistant";
import type { PortfolioAgentUIMessage } from "@/lib/agent/agent";
import { siteConfig } from "@/lib/site";
import { browserTimeZone } from "@/lib/timezone";
import { cn, withBasePath } from "@/lib/utils";
import styles from "./Chat.module.css";
import { ChatMarkdown } from "./ChatMarkdown";
import { AppointmentCard, BookingOptionsCard, MeetingCard, SlotsCard } from "./cards/BookingCards";
import { LeadCard, ProposalCard } from "./cards/LeadCards";
import { ProjectsCard } from "./cards/ProjectCards";
import { clearSavedChat, loadSavedChat, useChatMemory } from "./useChatMemory";

const transport = new DefaultChatTransport<PortfolioAgentUIMessage>({
  api: withBasePath("/api/chat/"),
  // Lets the assistant read "Tuesday at 3pm" in the visitor's own timezone.
  body: () => ({ timezone: browserTimeZone() }),
});

type ChatPanelProps = { id: string; open: boolean; onClose: () => void };

/** True once a message has something to show: text or one of our tool cards. */
function hasVisibleContent(message: PortfolioAgentUIMessage): boolean {
  return message.parts.some((part) => (part.type === "text" ? part.text.trim() !== "" : part.type.startsWith("tool-")));
}

/** Tools whose success sends an email or books a meeting: never offer to redo those turns. */
const SIDE_EFFECT_TOOLS = new Set(["tool-submitLead", "tool-bookMeeting", "tool-requestAppointment"]);

/** Surfaces the `{ error }` message our route returns; anything else gets a generic apology. */
function errorText(error: Error): string {
  try {
    const { error: message } = JSON.parse(error.message) as { error?: unknown };
    if (typeof message === "string" && message) return message;
  } catch {}
  return "Sorry, I couldn’t reply just now.";
}

export function ChatPanel({ id, open, onClose }: ChatPanelProps) {
  const [input, setInput] = useState("");
  // The panel only renders in the browser (ssr: false), so storage is safe to read here.
  const [savedMessages] = useState(loadSavedChat);
  const { messages, sendMessage, status, stop, error, regenerate, setMessages, addToolApprovalResponse } =
    useChat<PortfolioAgentUIMessage>({
      transport,
      messages: savedMessages,
      // After the visitor approves or declines a card (lead, booking), let the agent continue.
      sendAutomaticallyWhen: lastAssistantMessageIsCompleteWithApprovalResponses,
    });
  useChatMemory(messages, status);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stickToBottom = useRef(true);

  const busy = status === "submitted" || status === "streaming";
  const last = messages.at(-1);
  const thinking = busy && (last?.role !== "assistant" || !hasVisibleContent(last));
  // If the turn already sent or booked something, "Try again" would redo it, so don't offer it.
  const actionDone =
    last?.role === "assistant" &&
    last.parts.some((part) => SIDE_EFFECT_TOOLS.has(part.type) && "state" in part && part.state === "output-available");

  useEffect(() => {
    if (open) inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  // Follow the conversation as it streams, unless the visitor scrolled up to read.
  useEffect(() => {
    const log = logRef.current;
    if (log && stickToBottom.current) log.scrollTop = log.scrollHeight;
  }, [messages, thinking, error]);

  const send = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    stickToBottom.current = true;
    void sendMessage({ text: trimmed.slice(0, assistantConfig.maxMessageChars) });
    setInput("");
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    send(input);
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send(input);
    }
  };

  const resetChat = () => {
    void stop();
    setMessages([]);
    clearSavedChat();
    setInput("");
    inputRef.current?.focus();
  };

  const cardActions = {
    onAction: send,
    onApprovalResponse: (response: Parameters<typeof addToolApprovalResponse>[0]) => {
      stickToBottom.current = true;
      return addToolApprovalResponse(response);
    },
    disabled: busy,
  };

  return (
    <section
      id={id}
      className={styles.panel}
      data-open={open || undefined}
      inert={!open}
      aria-label={assistantConfig.name}
      onKeyDown={(event) => event.key === "Escape" && onClose()}
    >
      <header className={styles.header}>
        <span className={styles.avatar} aria-hidden="true">
          {siteConfig.initials}
        </span>
        <div className={styles.heading}>
          <h2>{assistantConfig.name}</h2>
          <p>
            <span className="pulse-dot" aria-hidden="true" />
            Online · AI agent · Powered by Gemini
          </p>
        </div>
        <button
          type="button"
          className={styles.iconButton}
          onClick={resetChat}
          disabled={messages.length === 0}
          aria-label="Start a new chat"
          title="New chat"
        >
          <Icon name="refresh" size={17} />
        </button>
        <button type="button" className={styles.iconButton} onClick={onClose} aria-label="Close chat" title="Close">
          <Icon name="close" size={18} />
        </button>
      </header>

      <div
        ref={logRef}
        className={styles.log}
        role="log"
        aria-live="polite"
        aria-busy={busy}
        onScroll={(event) => {
          const el = event.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        }}
      >
        <div className={cn(styles.message, styles.assistant)}>
          <p>{assistantConfig.greeting}</p>
        </div>

        {messages.length === 0 && (
          <div className={styles.suggestions}>
            {assistantConfig.suggestions.map((suggestion) => (
              <button key={suggestion} type="button" className={styles.chip} onClick={() => send(suggestion)}>
                <Icon name="sparkle" size={14} />
                {suggestion}
              </button>
            ))}
          </div>
        )}

        {messages.map((message) =>
          message.parts.map((part, i) => {
            const key = `${message.id}-${i}`;
            switch (part.type) {
              case "text":
                if (!part.text.trim()) return null;
                return message.role === "user" ? (
                  <div key={key} className={cn(styles.message, styles.user)}>
                    <span className="visually-hidden">You: </span>
                    {part.text}
                  </div>
                ) : (
                  <div key={key} className={cn(styles.message, styles.assistant)}>
                    <ChatMarkdown text={part.text} />
                  </div>
                );
              case "tool-showProjects":
                return <ProjectsCard key={key} part={part} />;
              case "tool-draftProjectPlan":
                return <ProposalCard key={key} part={part} {...cardActions} />;
              case "tool-submitLead":
                return <LeadCard key={key} part={part} {...cardActions} />;
              case "tool-getBookingOptions":
                return <BookingOptionsCard key={key} part={part} {...cardActions} />;
              case "tool-checkAvailability":
                return <SlotsCard key={key} part={part} {...cardActions} />;
              case "tool-bookMeeting":
                return <MeetingCard key={key} part={part} {...cardActions} />;
              case "tool-requestAppointment":
                return <AppointmentCard key={key} part={part} {...cardActions} />;
              default:
                return null;
            }
          }),
        )}

        {thinking && (
          <div className={cn(styles.message, styles.assistant, styles.typing)} aria-label="Assistant is typing">
            <span />
            <span />
            <span />
          </div>
        )}

        {error && !busy && (
          <div className={styles.error} role="alert">
            {actionDone ? (
              <p>That went through, but I couldn’t finish my reply. Feel free to ask your next question.</p>
            ) : (
              <>
                <p>{errorText(error)}</p>
                <button type="button" className={styles.chip} onClick={() => void regenerate()}>
                  <Icon name="refresh" size={14} />
                  Try again
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <form className={styles.composer} onSubmit={handleSubmit}>
        <label htmlFor={`${id}-input`} className="visually-hidden">
          Message
        </label>
        <textarea
          id={`${id}-input`}
          ref={inputRef}
          rows={1}
          value={input}
          maxLength={assistantConfig.maxMessageChars}
          placeholder="Ask about projects, your idea, or booking a call…"
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={handleInputKeyDown}
        />
        {busy ? (
          <button type="button" className={styles.sendButton} onClick={() => void stop()} aria-label="Stop responding">
            <Icon name="stop" size={16} />
          </button>
        ) : (
          <button type="submit" className={styles.sendButton} disabled={!input.trim()} aria-label="Send message">
            <Icon name="send" size={17} />
          </button>
        )}
      </form>
      <p className={styles.memoryNote}>Chat saved on this device · the refresh button starts over</p>
    </section>
  );
}
