import { generateText, type ModelMessage, Output, tool } from "ai";
import { z } from "zod";
import { expertise, stack } from "@/content/portfolio";
import type { AgentContext } from "@/lib/agent/context";
import { agentModel, googleOptions } from "@/lib/agent/model";
import { rateLimited } from "@/lib/rate-limit";
import { siteConfig } from "@/lib/site";

/** Each plan is an extra model call, so cap it per visitor. */
const PLAN_LIMIT = { max: 5, windowMs: 60 * 60 * 1000 };

export const planSchema = z.object({
  title: z.string().describe("Short project name."),
  summary: z.string().describe("Two or three sentences: what will be built and the value for the client."),
  components: z
    .array(z.object({ name: z.string(), purpose: z.string() }))
    .describe("3–6 main building blocks of the system (agents, services, integrations)."),
  milestones: z
    .array(
      z.object({
        name: z.string(),
        weeks: z.number().describe("Estimated length in weeks."),
        deliverables: z.array(z.string()).describe("1–3 concrete deliverables."),
      }),
    )
    .describe("3–5 sequential milestones."),
  timelineWeeks: z.object({ min: z.number(), max: z.number() }).describe("Realistic total range in weeks."),
  stack: z.array(z.string()).describe("Key technologies, preferring the ones listed as his stack."),
  risks: z.array(z.string()).describe("1–3 open questions or risks to clarify on the call."),
});

export type ProjectPlan = z.infer<typeof planSchema>;

/** Trims model output to sizes that fit the card and the email. */
function tidy(plan: ProjectPlan): ProjectPlan {
  const weeks = (n: number) => Math.min(Math.max(Math.round(n) || 1, 1), 26);
  const min = weeks(plan.timelineWeeks.min);
  return {
    ...plan,
    components: plan.components.slice(0, 6),
    milestones: plan.milestones
      .slice(0, 5)
      .map((m) => ({ ...m, weeks: weeks(m.weeks), deliverables: m.deliverables.slice(0, 3) })),
    timelineWeeks: { min, max: Math.max(min, weeks(plan.timelineWeeks.max)) },
    stack: plan.stack.slice(0, 10),
    risks: plan.risks.slice(0, 3),
  };
}

/** Latest successful draftProjectPlan result in the conversation, if any. */
export function findLatestPlan(messages: ModelMessage[]): ProjectPlan | null {
  for (const message of [...messages].reverse()) {
    if (message.role !== "tool") continue;
    for (const part of [...message.content].reverse()) {
      if (part.type !== "tool-result" || part.toolName !== "draftProjectPlan" || part.output.type !== "json") continue;
      const value = part.output.value as { status?: string; plan?: unknown } | null;
      const parsed = planSchema.safeParse(value?.plan);
      if (value?.status === "ok" && parsed.success) return parsed.data;
    }
  }
  return null;
}

const plannerInstructions = `You are ${siteConfig.name}, a ${siteConfig.role}, drafting a first-pass project plan for a prospective client.
Your expertise: ${expertise.map((e) => e.title).join("; ")}.
Your stack: ${stack.flatMap((g) => g.items).join(", ")}.
Rules:
- Be concrete and realistic for a solo senior engineer. Prefer simple architectures and an early working version.
- Never include prices, rates or costs.
- Write in the same language as the idea.
- Keep every string short (one sentence each).`;

export function createPlanTools({ ip }: AgentContext) {
  return {
    draftProjectPlan: tool({
      description: `Draft a short project plan for the visitor's idea: components, milestones, timeline and stack, as ${siteConfig.name} would propose it. Call it once you understand the idea (what it should do and for whom). The UI renders the plan as a card, so just add one sentence and offer to send it to him.`,
      inputSchema: z.object({
        idea: z.string().min(10).max(1500).describe("What the visitor wants built, in their words, with key details."),
        goals: z.string().max(800).optional().describe("Business goals or success criteria, if mentioned."),
        constraints: z.string().max(800).optional().describe("Timeline, budget, tools or other constraints, if mentioned."),
      }),
      execute: async ({ idea, goals, constraints }, { abortSignal }) => {
        if (rateLimited(`plan:${ip}`, PLAN_LIMIT)) return { status: "rate-limited" as const };
        try {
          const { output } = await generateText({
            model: agentModel,
            instructions: plannerInstructions,
            prompt: [`Idea: ${idea}`, goals && `Goals: ${goals}`, constraints && `Constraints: ${constraints}`]
              .filter(Boolean)
              .join("\n"),
            output: Output.object({ schema: planSchema }),
            maxOutputTokens: 1500,
            providerOptions: { google: googleOptions },
            abortSignal,
          });
          return { status: "ok" as const, plan: tidy(output) };
        } catch (error) {
          console.error("[chat] Drafting the project plan failed:", error);
          return { status: "failed" as const };
        }
      },
    }),
  };
}
