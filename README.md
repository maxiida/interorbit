<p align="center">
  <img src="docs/images/hero.jpg" alt="Interorbit: Bring business into orbit. An AI-powered enterprise platform for managing business relationships." width="100%">
</p>

<p align="center">
  <a href="https://interorbit.vercel.app">Live demo</a> ·
  <a href="#features">Features</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#tech-stack">Tech stack</a> ·
  <a href="LICENSE">MIT License</a>
</p>

# Interorbit

**An AI-powered enterprise platform for managing business relationships.**

Companies depend on people outside them: partners, media, investors, associations and experts. Those relationships usually live in people's phones, inboxes and spreadsheets. HQ can't see them, offices don't share them, and when someone leaves, the relationship leaves too.

Interorbit turns them into **one shared record** for HQ, every region and every local office. Each team sees exactly its part, every change goes through **approval**, and gaps show up before they matter. When something happens, an AI advisor named **Orbit®** helps you decide who to call.

**In production, not just a demo.** Interorbit runs at a Hong Kong–listed company in China that leads its industry. This repository is the open-source edition of that system.

Self-host it on MySQL, or [try the live demo](https://interorbit.vercel.app) first.

## Features

<img src="docs/images/feature-overview.jpg" alt="Every relationship. One shared record." width="100%">

One record of everyone your company knows, shared by HQ, regions and local offices. It shows who knows whom and how well, where the gaps are, and which key contacts have gone quiet. Every change is approved and audited, and Orbit gives every contact an AI score for the situation at hand.

### Dashboards for every level

<img src="docs/images/feature-views.jpg" alt="One dashboard. Three altitudes." width="100%">

HQ sees the whole country, region by region. A region sees its offices and where coverage is thin. A local office sees its own book and who to call this week. Same data, scoped to where you sit.

### Permissions that follow your org chart

<img src="docs/images/feature-access.jpg" alt="Everyone sees exactly their part." width="100%">

Every relationship belongs to one office, and that decides who can see and change it. The full permission matrix is visible in the app, so nobody has to guess.

### Relationship records

<img src="docs/images/feature-records.jpg" alt="Know who knows whom." width="100%">

Each relationship records who in your team knows whom, how well (five strength levels, from None to Advocate), where they stand, and every interaction since. Twenty relationship types in five groups cover everything from reporters and investors to industry creators.

### Coverage gaps

<img src="docs/images/feature-gaps.jpg" alt="Mind the gaps." width="100%">

Set the organizations each team should know. A target counts as covered once someone holds a Working relationship or better. Key contacts are flagged after 60 days without contact and others after 120, so gaps show up before they matter.

### Approvals and audit

<img src="docs/images/feature-approvals.jpg" alt="Nothing changes without a yes." width="100%">

Edits, deletions and ownership transfers are requests until someone with the right scope approves them. Every decision lands in an audit log that HQ can export.

### Import and classify

<img src="docs/images/feature-import.jpg" alt="From spreadsheet to system in two steps." width="100%">

Upload an Excel or CSV file and a dry run checks every row before anything is written. Then five fields are filled for every relationship: type, focus, level, title and region. Rules decide what they're sure of and handle a thousand rows in under a second. AI is called only when a rule is less than 60% confident, and you confirm before anything is saved.

### Orbit®, the AI advisor

<img src="docs/images/feature-orbit.jpg" alt="Know exactly who to call." width="100%">

Describe what's happening, such as an industry event, a media interview or a project launch. Orbit reads your own relationship records, gives each candidate an AI score from 0 to 100 for that situation, and lays out who to call and when: now, today or this week. It recommends from your records rather than the open web, and contact names are never sent to the model. Orbit works with any OpenAI-compatible model.

### Orbit® on mobile

<img src="docs/images/feature-mobile.jpg" alt="Orbit, in your pocket." width="100%">

Now in beta. Open `/mobile` on a phone and add it to the home screen: there's no app to install. Ask Orbit in plain words and get the same records, scores and who to call first. Chat history stays on the device for seven days, and every screen is watermarked with the user's name and date. Mobile is available to HQ and Region users.

### Open and self-hosted

<img src="docs/images/feature-open.jpg" alt="Yours to run. Yours to own." width="100%">

MIT-licensed and free for commercial use. Interorbit runs on MySQL and plugs into the systems you already have:

- **HR and master data (MDM):** employees, the org tree and the office-to-region mapping sync from your directory every night. When an employee leaves, the relationships they owned are flagged as "Owner inactive", so nothing is lost quietly.
- **Sign-in:** Azure AD single sign-on and local accounts.
- **AI:** any OpenAI-compatible model. Without one, everything except Orbit keeps working, and classification runs on rules alone.
- **Alerts:** sync results post to a WeCom group bot.
- **Data in and out:** Excel and CSV.

### What's next

<img src="docs/images/feature-next.jpg" alt="The orbit is just getting wider." width="100%">

Where we want to take it:

- **Proactive Orbit:** spots a relationship going cold and drafts the outreach before you ask.
- **Influence map:** everyone your company knows, as one living graph.
- **Meetings that log themselves:** email and calendar become interactions automatically.
- **Briefs on demand:** a one-page brief on anyone before every meeting.
- **Agents and MCP:** an MCP server so any AI agent can ask who you know.
- **Every market:** one shared record across countries and languages.

Ideas and contributions are welcome.

## Quick start

The fastest way to look around is the [live demo](https://interorbit.vercel.app): pick a demo account on the sign-in page and click Continue.

### Run the demo locally (no database)

Requirements: Node.js 20 and npm.

```bash
npm ci
cp .env.example .env
```

Set `USE_DB="false"` in `.env`, then start the app:

```bash
npm run dev
```

Open `http://localhost:3000` and sign in with `demo` / `demo` (HQ). `demo-region` and `demo-local`, with the same password, show the Region and Local views. Demo accounts only work in demo mode; with a database they are refused.

### Run with MySQL

1. Create a MySQL database you can safely write to and set `DATABASE_URL` in `.env`.
2. Set `NEXTAUTH_SECRET` and `NEXTAUTH_URL`, and set `USE_DB="true"`.
3. Create the schema and seed it:

   ```bash
   npm run setup
   ```

   > `npm run setup` pushes the Prisma schema and **clears all application data** before seeding. Never run it against a shared or production database.

4. Start the app with `npm run dev`, or with `npm run build` and then `npm run start` for production.

The seed creates two password accounts: `hq_admin` (HQ, sees every region) and `region_admin` (California). Both get the password in `SEED_ADMIN_PASSWORD` if you set it. Otherwise each gets a random password that the seed prints once at the end, so save it.

To upgrade an existing database after pulling new code, run `npm run db:push`. It only adds new tables and columns and keeps your data. Do not run `setup` or `db:seed` for an upgrade.

### Run with Docker

The included `Dockerfile` builds a standalone Next.js server on Node 20 that runs as a non-root user:

```bash
docker build -t interorbit .
docker run -p 3000:3000 --env-file .env interorbit
```

## Configuration

`.env.example` is the single template for environment variables, with a description and requirement level for each. Copy it and put real values only in your local `.env`.

| Group | Variables | Notes |
|---|---|---|
| Core | `DATABASE_URL`, `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, `USE_DB` | `USE_DB` is `false` (mock data), `auto` (in development, use the database if it is reachable) or `true` (always the database) |
| Secrets | `INTERORBIT_TOKEN_SECRET`, `SETTINGS_ENCRYPTION_KEY` | Both fall back to `NEXTAUTH_SECRET` |
| Single sign-on | `AZURE_AD_CLIENT_ID`, `AZURE_AD_CLIENT_SECRET`, `AZURE_AD_TENANT_ID` | Optional |
| AI | `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `AI_TIMEOUT_MS` | Optional; can also be set in the app |
| Directory | `DIRECTORY_PROVIDER`, `MDM_BASE_URL`, `MDM_ACCESS_KEY`, `ORG_MAPPING_MDM_*` | Optional |
| Jobs | `SYNC_JOBS_ENABLED`, `SYNC_USERS_ENABLED`, `WECHAT_WEBHOOK_URL` | Turn jobs on for one instance only |
| Time | `NEXT_PUBLIC_APP_TIME_ZONE` | IANA name; quarters and "today" use this zone |

Never commit `.env`, secrets, database files, data exports or logs.

## How it works

Interorbit is one Next.js application. Pages and API route handlers live in `src/app`, business logic in `src/lib` and `src/server`, and every database call goes through Prisma to MySQL.

### Data model

The Prisma schema (`prisma/schema.prisma`) has 20 models. The main ones:

| Model | Holds |
|---|---|
| `PrmRecord` | One relationship: the organization and contact, type, focus, contact level, strength, stance, owners, office and region |
| `InteractionLog`, `InteractionLogAudit` | Every meeting, call or event, and the change history of each log |
| `TargetCategory`, `Tag`, `RelationTag` | Target lists for coverage, and free tags |
| `UpdateRequest`, `DeleteRequest`, `TransferRequest` | Changes waiting for approval |
| `User`, `OrgDict`, `OrgRegionMapping`, `MdmOrganization` | People, offices, and which region each office belongs to |
| `SyncJobRun`, `AppSetting` | Job history and settings saved in the app |
| `Announcement`, `Notification` | Announcements and in-app notifications |

The relationship model is defined in `src/lib/relationshipModel.ts`:

- **20 relationship types** in five groups.
- **Five strength levels:** None, Met, Working, Trusted and Advocate.
- **Coverage:** a target is covered once someone holds a Working relationship or stronger.
- **Overdue:** key contacts are overdue after 60 days without contact, others after 120.
- **Stance:** ally, neutral, critic or unknown.

### Permissions

There are three roles: HQ, `REGION` and `LOCAL`. Lists, dashboards and AI requests build a row-level filter from the signed-in user (`buildPermissionFilter` in `src/lib/auth.ts`):

- HQ sees everything.
- A region sees every relationship in its region.
- A local office sees every relationship owned by its office.

Edits, deletions and transfers are stored as requests, and only a user whose scope covers the relationship can approve them. Each approved change is logged field by field, with the old and new value, and HQ can export the audit log as CSV.

### Orbit

Orbit's decision flow lives in `src/server/ai/decision`:

1. **Recall.** Up to 50 candidate relationships are loaded from the database, limited to the user's permission scope and the region or city in the question. A keyword match on the scenario recalls the most likely relationship types first.
2. **Prompt.** Contact names are removed before the prompt is built and attached again to the answer, so they never reach the model. The prompt tells the model to recommend only from these candidates.
3. **Score.** The model returns a score from 0 to 100 with the reasons for each recommendation, plus next steps (now, today or this week) and risks.
4. **Check.** The server matches each recommendation back to a candidate record and drops steps that point at anything else.

Orbit can also answer questions about the product itself. It reads the Markdown files in `docs/ai-knowledge/`: each `##` section is one chunk, chunks are ranked by keyword match weighted by how rare each word is, and a section can be limited to certain roles with `<!-- roles: HQ,REGION -->`.

### Classification

Classification (`src/server/ai/classification`) fills five fields for each relationship: type, focus, level, title and region. Rules run first and give each field a confidence. A field the rules are at least 60% sure of is final, and AI never overrides it. Only the fields below 60% go to the model, which must choose from the fixed lists of allowed values.

A nightly job at 03:00 fills in anything still missing. `npm run eval:classify` measures accuracy against a labeled set, and `npm run classify:batch` reclassifies in bulk.

### AI provider

Any OpenAI-compatible Chat Completions API works, such as OpenAI, Azure OpenAI, DeepSeek or Ollama. Settings saved under **Settings → Integrations & AI** take precedence over the `OPENAI_*` environment variables. API keys saved in the app are encrypted with AES-256-GCM, using a key derived from `SETTINGS_ENCRYPTION_KEY`.

If no model is configured, AI endpoints return a clear error and the rest of the app keeps working.

### Directory sync and scheduled jobs

People data comes in through one small interface in `src/server/directory`. A provider implements `isConfigured()` and `query()` for three entities: employees, organizations (the org tree) and the office-to-region mapping. The built-in `http-mdm` adapter reads a paginated REST master data API, and a new source such as an HR system or LDAP only needs one more adapter.

When `SYNC_JOBS_ENABLED=true`, `src/instrumentation.ts` starts the scheduler (`node-cron`, in the business time zone):

- **02:00:** sync employees, organizations and the office-to-region mapping. Employees who have left are marked, and the relationships they owned are flagged as "Owner inactive".
- **03:00:** classification backfill.

A MySQL advisory lock (`GET_LOCK`, on a dedicated single-connection Prisma client) makes sure only one instance runs a job at a time. Every run is recorded in `SyncJobRun`, and results can be posted to a WeCom group bot. Enable jobs on one instance only.

### Sign-in and security

- **Single sign-on:** Azure AD through NextAuth.
- **Local accounts:** bcrypt-hashed passwords and a signed session token. Five failed attempts from the same IP and username pause sign-in for 15 minutes.
- **Demo mode:** demo sessions never read the real database.
- **Mobile:** every screen carries a watermark with the user's name, ID and date. Chat history stays on the device in IndexedDB, up to 20 chats for seven days.

### Deployment

`next.config.js` builds a standalone server. The Docker image copies only the standalone output, static files, the Prisma client, the schema and `docs/ai-knowledge`. `npm install` runs `prisma generate` automatically, so platforms such as Vercel get the Prisma client at build time.

## Tech stack

| Layer | Technology |
|---|---|
| App | Next.js 14 (App Router), React 18, TypeScript, Tailwind CSS |
| Server | Next.js route handlers, server-side modules, `node-cron` jobs started from `instrumentation.ts` |
| Data | MySQL, Prisma ORM 5 |
| Auth | NextAuth (Azure AD), local accounts with bcrypt, role- and row-level permissions |
| AI | Any OpenAI-compatible Chat Completions API, with rule-first classification |
| Maps | d3-geo, TopoJSON, us-atlas |
| Files | SheetJS (`xlsx`) for Excel and CSV |
| Deployment | Docker (Node 20, standalone output) or any Node host |

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the development server |
| `npx tsc --noEmit` | Type-check |
| `npm run build` | Production build |
| `npm run start` | Start the production server |
| `npm run db:generate` | Generate the Prisma client |
| `npm run db:push` | Push the Prisma schema to the database |
| `npm run setup` | Push the schema and seed development data (clears existing data) |
| `npm run db:seed` | Seed development data (clears existing data) |
| `npm run db:ensure-hq-admin` | Create or reset the HQ admin account |
| `npm run eval:classify` | Evaluate the auto-classifier |
| `npm run classify:batch` | Bulk AI classification from the command line |

## Project structure

```text
src/app/               Pages and API routes, including /mobile
src/components/        Shared and feature components
src/lib/               Auth, permissions, relationship model, data access, utilities
src/server/ai/         Orbit, product knowledge, classification, dashboard insights
src/server/directory/  HR and master data adapters
src/server/jobs/       Scheduler and sync jobs
prisma/                Data model and seed scripts
scripts/               Command-line tools
docs/ai-knowledge/     Product knowledge Orbit answers from
```

## Roles

| Role | Scope |
|---|---|
| HQ | Everything; approves level-2 org changes, runs global transfers, manages dictionaries, announcements and audit exports |
| Region (`REGION`) | Its own region; approves edit, delete and transfer requests |
| Local office (`LOCAL`) | Its own level-2 org; submits requests |

## Contributing

- Run `npx tsc --noEmit` and `npm run build` before opening a pull request.
- Changes to auth, permissions, the data model, metric definitions or AI rules need focused verification.
- When a user-visible rule changes, update the matching file in `docs/ai-knowledge/` so Orbit's answers stay correct.

## License

[MIT](LICENSE)
