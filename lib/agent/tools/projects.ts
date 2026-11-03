import { tool } from "ai";
import { z } from "zod";
import { projects } from "@/content/portfolio";
import { siteConfig } from "@/lib/site";

function matches(query: string) {
  const words = query.toLowerCase().split(/\W+/).filter((w) => w.length > 2);
  return (project: (typeof projects)[number]) => {
    const haystack = [project.title, project.description, ...project.tags].join(" ").toLowerCase();
    return words.some((word) => haystack.includes(word));
  };
}

export function createProjectTools() {
  return {
    showProjects: tool({
      description: `Show ${siteConfig.name}'s projects as rich cards (screenshot, tags, live link, case study). Call it whenever the visitor asks about his work, experience, portfolio or a kind of project. Pass a query to focus on relevant ones. The UI renders the cards, so add only one or two sentences of your own.`,
      inputSchema: z.object({
        query: z
          .string()
          .max(120)
          .optional()
          .describe('Optional topic to filter by, e.g. "multi-agent", "GitHub automation", "Next.js".'),
      }),
      execute: async ({ query }) => {
        const filtered = query ? projects.filter(matches(query)) : projects;
        const list = filtered.length > 0 ? filtered : projects;
        return {
          matched: !query || filtered.length > 0,
          projects: list.map(({ title, description, tags, image, url, caseStudy }) => ({
            title,
            description,
            tags,
            image: image ?? null,
            url: url ?? null,
            caseStudy: caseStudy ?? null,
          })),
        };
      },
    }),
  };
}
