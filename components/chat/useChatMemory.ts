"use client";

import type { ChatStatus } from "ai";
import { useEffect } from "react";
import type { PortfolioAgentUIMessage } from "@/lib/agent/agent";

/*
 * Keeps the conversation in this browser only (localStorage), so it survives
 * reloads and return visits. Bump the key if the message shape changes.
 */

const KEY = "mh-chat-v1";
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_SAVED = 40;

type Saved = { savedAt: number; messages: PortfolioAgentUIMessage[] };

export function loadSavedChat(): PortfolioAgentUIMessage[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
    if (!saved || !Array.isArray(saved.messages) || Date.now() - saved.savedAt > MAX_AGE_MS) return [];
    return saved.messages;
  } catch {
    return [];
  }
}

export function clearSavedChat() {
  try {
    localStorage.removeItem(KEY);
  } catch {}
}

/** Saves the chat whenever the agent is idle (never mid-stream). */
export function useChatMemory(messages: PortfolioAgentUIMessage[], status: ChatStatus) {
  useEffect(() => {
    if (status !== "ready" && status !== "error") return;
    try {
      if (messages.length === 0) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, JSON.stringify({ savedAt: Date.now(), messages: messages.slice(-MAX_SAVED) } satisfies Saved));
    } catch {
      // Storage full or blocked (private mode): memory is a convenience, so ignore.
    }
  }, [messages, status]);
}
