# muzammil-portfolio

Personal portfolio of **Muzammil Habib — Agentic AI Engineer**, built with Next.js (App Router), React and TypeScript, hosted on Vercel, with a Gemini-powered AI assistant.

## Tech stack

- **Next.js 16** App Router: every page is prerendered; only `/api/chat` runs on the server
- **React 19** Server Components by default; client components only where interaction is needed
- **AI SDK** (`ai`, `@ai-sdk/react`, `@ai-sdk/google`) streaming replies from **Google Gemini**
- **TypeScript** in strict mode
- **CSS Modules** co-located with each component, plus design tokens in `app/globals.css`
- **next/font** for self-hosted Inter and JetBrains Mono (no layout shift, no third-party font requests)
- **ESLint** with `eslint-config-next` (Core Web Vitals and TypeScript rules)

## Getting started

```bash
npm install
cp .env.example .env.local   # add GOOGLE_GENERATIVE_AI_API_KEY and SMTP_* values
npm run dev                  # http://localhost:3000
```

| Script              | What it does                                         |
| ------------------- | ---------------------------------------------------- |
| `npm run dev`       | Start the dev server                                 |
| `npm run build`     | Build the production site                            |
| `npm run start`     | Serve the production build locally                   |
| `npm run lint`      | Lint with ESLint                                     |
| `npm run typecheck` | Generate route types and type-check with TypeScript  |
| `npm run check`     | Lint, type-check and build (what CI runs)            |

## Project structure

```
app/                    Routes, root layout, metadata, icons, robots/sitemap
  layout.tsx            Fonts, SEO metadata, navbar/footer shell, chat widget
  page.tsx              Home page: composes the sections, JSON-LD profile
  api/chat/route.ts     Runs the AI agent and streams its replies
  api/contact/route.ts  Sends contact form emails over SMTP
  globals.css           Design tokens, reset, shared utilities
components/
  chat/                 ChatWidget (launcher), ChatPanel, ChatMarkdown, useChatMemory, cards/ (tool UI)
  layout/               Navbar, Footer, AmbientBackground
  sections/             Hero, Expertise, Stack, Projects, Contact
  ui/                   Button, Icon, SectionHeader, TagList, GlowCard, ScrollReveal
content/portfolio.ts    All page copy: expertise, stack, projects, terminal script
hooks/                  useActiveSection, useScrolled, usePrefersReducedMotion
lib/
  agent/                AI agent: agent.ts, instructions.ts, model.ts, tools/
  assistant.ts          Client-safe agent settings: name, greeting, suggestions, budget ranges
  calendly.ts           Calendly API client (availability, bookings)
  timezone.ts           DST-aware timezone conversion helpers
  rate-limit.ts         Shared per-IP throttle for outgoing email
  site.ts               Name, contact details, URLs, navigation
  contact.ts            Contact form validation and client-side sending
  mailer.ts             Nodemailer SMTP transport (server-only)
  email-templates.ts    HTML/text emails for the owner and the visitor
  utils.ts              cn(), withBasePath()
```

**Editing content:** change text in `content/portfolio.ts` and contact details in `lib/site.ts`. You don't need to touch any components. The AI assistant builds its knowledge from the same files, so it stays in sync automatically.

## AI agent

A chat button sits in the bottom-right corner of every page. It opens an **AI agent** (Gemini, via the AI SDK's `ToolLoopAgent`) that works through a visitor's goal in steps: show relevant projects, understand their idea, draft a plan, send you the lead and book a call.

| Tool | What it does | Needs approval |
|---|---|---|
| `showProjects` | Project cards with screenshot, tags, live link and optional case study (`caseStudy` in `content/portfolio.ts`) | – |
| `draftProjectPlan` | A first-pass proposal for the visitor's idea: building blocks, milestones, timeline, stack, open questions. Never prices | – |
| `submitLead` | Emails you the lead (goal, scope, timeline, budget, attached plan). A private fit check (strong/possible/weak) runs on the server and only appears in your email | ✅ |
| `checkAvailability` | Your real free slots from Calendly, shown in the visitor's timezone | – |
| `bookMeeting` | Books the chosen slot through the Calendly API. Calendly sends the invite and meeting link | ✅ |
| `getBookingOptions` | Booking card: live booking, `BOOKING_URL` link, email, WhatsApp, phone, LinkedIn | – |
| `requestAppointment` | Fallback when live booking is off: emails you a requested time | ✅ |

"Needs approval" means the visitor sees a review card and nothing is sent or booked until they press the button.

- **Code:** `lib/agent/` (`agent.ts` builds the agent, `instructions.ts` is its playbook, `tools/` holds one file per area), `lib/calendly.ts` (API client), `components/chat/cards/` (the UI cards).
- **Memory:** the conversation is saved in the visitor's browser (localStorage, 30 days, last 40 messages) and restored on return. The refresh button starts over.
- **Safety:** the Gemini key, SMTP login and Calendly token stay on the server. Sending tools share the contact form's limit (5 emails per IP per 10 minutes). Each IP also gets at most 5 plan drafts and 3 bookings per hour.
- **Timezones:** the chat sends the visitor's browser timezone, and `lib/timezone.ts` (DST-aware) converts between it and yours (`timezone` in `lib/site.ts`). Booking cards and emails show both.
- **Model:** set `GEMINI_MODEL` (default `gemini-3.8-flash`). If it is overloaded (503), rate-limited or retired (404), the agent automatically switches to `GEMINI_FALLBACK_MODEL` (default `gemini-3.5-flash-lite`). Google is retiring the `gemini-2.5-*` models, so use a Gemini 3 model.
- Change the greeting, suggestions and budget ranges in `lib/assistant.ts`, and the meeting name or length in `lib/site.ts` (`introCall`).

### Live Calendly booking

Booking inside the chat uses Calendly's Scheduling API, which **requires a paid Calendly plan (Standard or higher)**. Without it, the agent automatically falls back to your `BOOKING_URL` link and emailed requests.

1. In Calendly, open **Integrations & apps → API and webhooks** (or Profile → Developer) and create a **Personal access token** with the scopes `users:read`, `event_types:read`, `availability:read` and `scheduled_events:write`.
2. Set `CALENDLY_TOKEN` to it. The agent uses your first active 30-minute event type, or set `CALENDLY_EVENT_TYPE_URI` to pick one.
3. Set `TOOL_APPROVAL_SECRET` (`openssl rand -base64 32`) so booking approvals are signed.
4. Keep the event type's location to something that needs no visitor input (e.g. Google Meet or Zoom).

## Contact form

Submissions go to `app/api/contact/route.ts`, which sends two emails with Nodemailer over SMTP:

1. **To you:** the visitor's name, email and message. Reply-To is set to the visitor, so you can just hit reply.
2. **To the visitor:** a branded thank-you confirming you received their message. It doesn't repeat their message, so the form can't be used to send arbitrary text to other people.

Fields are validated in the browser and again on the server (`lib/contact.ts`). The route also checks a honeypot field, strips header-breaking characters, and limits each IP to 5 messages per 10 minutes. Templates live in `lib/email-templates.ts`.

## Configuration

| Variable                       | Purpose                                                                       |
| ------------------------------ | ----------------------------------------------------------------------------- |
| `GOOGLE_GENERATIVE_AI_API_KEY` | **Required for chat.** Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey). Server-only. |
| `GEMINI_MODEL`                 | Optional Gemini model ID. Defaults to `gemini-3.8-flash`.                     |
| `GEMINI_FALLBACK_MODEL`        | Optional. Used when the main model is overloaded or retired. Defaults to `gemini-3.5-flash-lite`. |
| `BOOKING_URL`                  | Optional Calendly / Cal.com link (https) for the chatbot's "Pick a time" button. |
| `CALENDLY_TOKEN`               | Optional. Calendly personal access token for live booking (paid plan). Server-only. |
| `CALENDLY_EVENT_TYPE_URI`      | Optional. Which Calendly event type to book; defaults to your first 30-minute one. |
| `TOOL_APPROVAL_SECRET`         | Recommended. Signs approvals (leads, bookings) so a tampered browser can't fake one. |
| `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` | **Required for the contact form and the agent's emails.** SMTP server and login. Server-only. |
| `SMTP_PORT`, `SMTP_SECURE`     | Optional. Port 465 uses TLS, 587 (default) uses STARTTLS.                     |
| `CONTACT_FROM_EMAIL`           | Optional sender address. Defaults to `SMTP_USER`.                             |
| `CONTACT_TO_EMAIL`             | Optional inbox for new messages. Defaults to the email in `lib/site.ts`.      |
| `NEXT_PUBLIC_SITE_URL`         | Canonical URL (e.g. a custom domain). On Vercel it defaults to the production domain. |
| `NEXT_PUBLIC_BASE_PATH`        | Sub-path the site is served from. Leave empty on Vercel.                      |

**Resume:** put your CV at `public/resume.pdf` and the "Download Resume" button will serve it.

## Deployment (Vercel)

1. Import the GitHub repo at [vercel.com/new](https://vercel.com/new). The Next.js framework is detected automatically.
2. In **Project → Settings → Environment Variables**, add `GOOGLE_GENERATIVE_AI_API_KEY` and the `SMTP_*` variables.
3. Push to `main` to deploy to production. Every pull request gets its own preview URL.

`.github/workflows/ci.yml` lints, type-checks and builds every push and pull request.

## Performance and accessibility notes

- All pages are prerendered. Client JavaScript is limited to the navbar, terminal animation, contact form, card glow, a single shared scroll-reveal observer and the chat launcher (the chat panel loads on demand).
- `prefers-reduced-motion` is respected: animations are disabled and content shows immediately.
- Includes a skip link, landmark labels, `aria-current` on the active nav link, accessible form errors and live status regions. The chat panel supports the keyboard: Enter sends, Shift+Enter adds a new line, Esc closes, and focus returns to the launcher.
- SEO: canonical URL, Open Graph and Twitter cards, a static OG image, `robots.txt`, `sitemap.xml` and schema.org `Person` data.
