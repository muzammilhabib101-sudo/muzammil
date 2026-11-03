import { type InferAgentUIMessage, isStepCount, ToolLoopAgent } from "ai";
import type { AgentContext } from "@/lib/agent/context";
import { buildInstructions } from "@/lib/agent/instructions";
import { agentModel, googleOptions } from "@/lib/agent/model";
import { createBookingTools } from "@/lib/agent/tools/booking";
import { createCalendlyTools } from "@/lib/agent/tools/calendly";
import { createLeadTools } from "@/lib/agent/tools/leads";
import { createPlanTools } from "@/lib/agent/tools/plan";
import { createProjectTools } from "@/lib/agent/tools/projects";
import { isCalendlyConfigured } from "@/lib/calendly";

/*
 * The portfolio agent: a tool loop that can present projects, qualify a lead,
 * draft a plan and book a call. Built per request so tools can see the
 * visitor's IP (rate limits) and timezone. The client only imports the type.
 */

if (isCalendlyConfigured() && !process.env.TOOL_APPROVAL_SECRET) {
  console.warn("[chat] CALENDLY_TOKEN is set without TOOL_APPROVAL_SECRET. Set one so booking approvals are signed.");
}

export function createPortfolioAgent(context: AgentContext) {
  return new ToolLoopAgent({
    model: agentModel,
    instructions: buildInstructions(new Date(), {
      visitorTimeZone: context.visitorTimeZone,
      canBookInChat: isCalendlyConfigured(),
    }),
    tools: {
      ...createProjectTools(),
      ...createPlanTools(context),
      ...createLeadTools(context),
      ...createBookingTools(context),
      ...createCalendlyTools(context),
    },
    // Anything that sends an email or books a meeting waits for the visitor's click.
    toolApproval: {
      submitLead: "user-approval",
      requestAppointment: "user-approval",
      bookMeeting: "user-approval",
    },
    // Signs approvals so a tampered client can't forge one.
    experimental_toolApprovalSecret: process.env.TOOL_APPROVAL_SECRET || undefined,
    // Room for e.g. checkAvailability → reply, or showProjects → draftProjectPlan → reply.
    stopWhen: isStepCount(6),
    maxOutputTokens: 1000,
    // Gemini sometimes answers 503 "high demand"; retry with backoff before failing the turn.
    maxRetries: 4,
    providerOptions: { google: googleOptions },
  });
}

export type PortfolioAgent = ReturnType<typeof createPortfolioAgent>;
export type PortfolioAgentUIMessage = InferAgentUIMessage<PortfolioAgent>;
