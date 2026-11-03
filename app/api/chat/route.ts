import { createAgentUIStreamResponse, type UIMessage } from "ai";
import { createPortfolioAgent } from "@/lib/agent/agent";
import { assistantConfig } from "@/lib/assistant";
import { clientIp } from "@/lib/rate-limit";
import { isValidTimeZone } from "@/lib/timezone";

// Plan drafting and lead checks make their own model calls inside a turn.
export const maxDuration = 60;

function textLength(message: UIMessage): number {
  return message.parts.reduce((sum, part) => sum + (part.type === "text" ? part.text.length : 0), 0);
}

/**
 * Drops tool calls that never finished (e.g. the visitor pressed stop, or a
 * restored chat was saved mid-stream); the model can't continue from those.
 * Approval states are kept so approve/deny flows still resume.
 */
function withoutUnfinishedToolCalls(message: UIMessage): UIMessage {
  return {
    ...message,
    parts: message.parts.filter(
      (part) =>
        !("state" in part) ||
        !(part.type.startsWith("tool-") || part.type === "dynamic-tool") ||
        (part.state !== "input-streaming" && part.state !== "input-available"),
    ),
  };
}

export async function POST(req: Request) {
  if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
    console.error("[chat] GOOGLE_GENERATIVE_AI_API_KEY is not set. Add it to .env.local (or Vercel env vars) and restart.");
    return Response.json({ error: "The assistant isn't configured yet." }, { status: 503 });
  }

  let messages: UIMessage[];
  let visitorTimeZone: string | undefined;
  try {
    let timezone: unknown;
    ({ messages, timezone } = (await req.json()) as { messages: UIMessage[]; timezone?: unknown });
    // Sent by the chat UI from the browser; ignored unless it is a real IANA zone.
    if (typeof timezone === "string" && isValidTimeZone(timezone)) visitorTimeZone = timezone;
  } catch {
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (
    !Array.isArray(messages) ||
    messages.length === 0 ||
    messages.some((message) => message.role === "system" || !Array.isArray(message.parts))
  ) {
    return Response.json({ error: "Invalid messages." }, { status: 400 });
  }
  if (messages.some((message) => textLength(message) > assistantConfig.maxMessageChars)) {
    return Response.json({ error: "That message is too long." }, { status: 413 });
  }

  const agent = createPortfolioAgent({ ip: clientIp(req), visitorTimeZone });
  try {
    return await createAgentUIStreamResponse({
      agent,
      // Stop working when the visitor leaves, and never hang past the function's budget.
      abortSignal: req.signal,
      timeout: { totalMs: 55_000, chunkMs: 25_000 },
      // Only the most recent turns are needed for context; this also caps cost.
      uiMessages: messages.slice(-assistantConfig.maxMessages).map(withoutUnfinishedToolCalls),
    });
  } catch (error) {
    // Usually a chat restored from an older version of the site.
    console.error("[chat] Could not start the agent:", error);
    return Response.json(
      { error: "This conversation can't be continued. Please start a new chat." },
      { status: 400 },
    );
  }
}
