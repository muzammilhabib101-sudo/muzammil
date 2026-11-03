import { generateText, Output, tool } from "ai";
import { z } from "zod";
import { expertise, projects } from "@/content/portfolio";
import { assistantConfig } from "@/lib/assistant";
import { type AgentContext, cleanText, firstName, oneLine } from "@/lib/agent/context";
import { agentModel, googleOptions } from "@/lib/agent/model";
import { findLatestPlan } from "@/lib/agent/tools/plan";
import { type LeadAssessment, ownerLeadEmail, visitorLeadEmail } from "@/lib/email-templates";
import { getMailer } from "@/lib/mailer";
import { MAIL_RATE_LIMIT, rateLimited } from "@/lib/rate-limit";
import { siteConfig } from "@/lib/site";

const assessmentSchema = z.object({
  fit: z.enum(["strong", "possible", "weak"]),
  reason: z.string().describe("One sentence on why."),
  nextStep: z.string().describe("One concrete suggested next step for the owner."),
});

/**
 * Private fit check, run server-side after the visitor approves, so the score
 * never appears in the chat or in anything the browser receives.
 */
async function assessLead(summary: string): Promise<LeadAssessment> {
  try {
    const { output } = await generateText({
      model: agentModel,
      instructions: `You screen inbound leads for ${siteConfig.name}, a ${siteConfig.role}. His services: ${expertise
        .map((e) => `${e.title} (${e.description})`)
        .join(" ")} Past projects: ${projects.map((p) => p.title).join("; ")}.
Rate how well the lead fits his services and how ready it looks (clear goal, realistic timeline and budget). Be candid and brief.`,
      prompt: summary,
      output: Output.object({ schema: assessmentSchema }),
      maxOutputTokens: 300,
      providerOptions: { google: googleOptions },
    });
    return output;
  } catch (error) {
    console.error("[chat] Lead assessment failed:", error);
    return { fit: "unscored", reason: "Automatic assessment unavailable.", nextStep: "Review the details and reply." };
  }
}

export function createLeadTools({ ip }: AgentContext) {
  return {
    submitLead: tool({
      description: `Send ${siteConfig.name} the visitor's project details as a lead, and email the visitor a confirmation. Call it once you know their name, email, goal, scope, timeline and budget range and they want to move forward. The visitor reviews and approves the details in the UI before anything is sent.`,
      inputSchema: z.object({
        name: z.string().min(2).max(80).describe("The visitor's full name."),
        email: z.email().max(254).describe("The visitor's email address."),
        company: z.string().max(120).optional().describe("Company or organisation, if mentioned."),
        goal: z.string().min(5).max(500).describe("What they want to achieve, in one or two sentences."),
        scope: z.string().min(5).max(800).describe("What should be built: main features or workflows."),
        timeline: z.string().min(2).max(120).describe('When they need it, e.g. "within 2 months".'),
        budget: z.enum(assistantConfig.budgetRanges).describe("Budget range the visitor chose."),
        includePlan: z.boolean().describe("True if a project plan was drafted in this chat and should be attached."),
      }),
      execute: async (input, { messages }) => {
        if (rateLimited(`mail:${ip}`, MAIL_RATE_LIMIT)) return { status: "rate-limited" as const };

        const mailer = getMailer();
        if (!mailer) {
          console.error("[chat] SMTP is not configured, so leads can't be emailed.");
          return { status: "unavailable" as const, email: siteConfig.contact.email };
        }

        const lead = {
          name: oneLine(input.name),
          email: oneLine(input.email),
          company: input.company ? oneLine(input.company) || undefined : undefined,
          goal: cleanText(input.goal) ?? "",
          scope: cleanText(input.scope) ?? "",
          timeline: oneLine(input.timeline),
          budget: input.budget,
        };
        const plan = input.includePlan ? findLatestPlan(messages) : null;
        const assessment = await assessLead(
          `Goal: ${lead.goal}\nScope: ${lead.scope}\nTimeline: ${lead.timeline}\nBudget: ${lead.budget}${
            lead.company ? `\nCompany: ${lead.company}` : ""
          }${plan ? `\nDrafted plan: ${plan.summary} (${plan.timelineWeeks.min}–${plan.timelineWeeks.max} weeks)` : ""}`,
        );
        const { transporter, config } = mailer;

        try {
          await transporter.sendMail({
            from: { name: `${siteConfig.name} · Portfolio`, address: config.from },
            to: config.to,
            replyTo: { name: lead.name, address: lead.email },
            ...ownerLeadEmail(lead, assessment, plan, new Date()),
          });
        } catch (error) {
          console.error("[chat] Failed to send the lead email:", error);
          return { status: "failed" as const, email: siteConfig.contact.email };
        }

        try {
          await transporter.sendMail({
            from: { name: siteConfig.name, address: config.from },
            to: { name: lead.name, address: lead.email },
            replyTo: config.to,
            ...visitorLeadEmail(lead),
          });
        } catch (error) {
          console.error("[chat] Failed to send the lead confirmation email:", error);
        }

        return {
          status: "sent" as const,
          planAttached: plan !== null,
          note: `Already sent; nothing left to review. ${firstName(siteConfig.name)} will reply within 24 hours. Offer to book the intro call next.`,
        };
      },
    }),
  };
}
