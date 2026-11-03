import { siteConfig } from "@/lib/site";

/** Shared between the chat UI and the agent on the server. Keep it client-safe. */
export const assistantConfig = {
  name: "Muzammil's AI Assistant",
  greeting: `Hi! I'm ${siteConfig.name.split(" ")[0]}'s AI agent. I can walk you through his projects, sketch a plan for your idea, or book a free intro call.`,
  suggestions: ["See his projects", "Plan my AI project", "Book a free intro call"],
  /** Budget options the agent offers when qualifying a project. */
  budgetRanges: ["< $1k", "$1–5k", "$5–15k", "$15k+", "Not sure yet"],
  /** Guards against oversized requests reaching the model. */
  maxMessages: 30,
  maxMessageChars: 2000,
} as const;
