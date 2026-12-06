# Interorbit

An open-source relationship management platform for public affairs teams.

Interorbit helps HQ, regional, and local teams keep one shared record of the relationships they maintain with government agencies, media, associations, and experts. It covers relationship profiles, interaction logs, approval flows, org-based permissions, quarterly metrics, and an AI assistant named **Orbit**. It runs against MySQL or, with no database at all, in a self-contained demo mode with mock data.

## Features

- **Relationship management**: profiles, interaction logs, tags, target categories, and data quality flags
- **Team collaboration**: three permission levels (HQ → region → local office) and member management
- **Governed changes**: edit, delete, and transfer requests with approvals, notifications, and an audit trail
- **Metrics**: role-specific dashboards, quarterly coverage and visit metrics, Excel/CSV import and export
- **AI assistance**: rule-first auto-classification, dashboard insights, scenario-based decision support, and Q&A with Orbit
- **Access**: desktop web app, Azure AD SSO, and an optional mobile assistant

## Tech stack

| Layer | Technology |
|---|---|
| App | Next.js 14 (App Router), React 18, TypeScript, Tailwind CSS |
| Server | Next.js Route Handlers, server-side modules, scheduled jobs |
| Data | MySQL, Prisma ORM |
| Auth | NextAuth (Azure AD), local accounts, role- and row-level permissions |
| Integrations (all optional) | Any OpenAI-compatible LLM API, HR/MDM directory, Excel/CSV |

## Quick start

### Requirements

- Node.js 20
- npm
- MySQL (only for database mode)

### Run locally

```bash
npm ci
cp .env.example .env
npm run dev
```

Then open `http://localhost:3000` and use the **demo** account (`demo` / `demo`) to explore with mock data.

`USE_DB` in `.env` controls where data comes from:

| Value | Behavior |
|---|---|
| `false` | Mock data only; no database needed |
| `auto` | In development, probe the database and fall back to mock data if it is unreachable |
| `true` | Always use the database; fail if it is unreachable |

To initialize a local database, point `DATABASE_URL` at a development database you can safely write to, then run:

```bash
npm run setup
```

> `npm run setup` pushes the Prisma schema and **clears all application data** before seeding. Never run it against a shared or production database.

The seed creates two password accounts: `hq_admin` (HQ, sees every region) and `region_admin` (California). Both get the password in `SEED_ADMIN_PASSWORD` if you set it, otherwise a random one that the seed prints once at the end, so save it. The `demo` accounts only work in demo mode (`USE_DB=false`); with a database they are refused.

To upgrade an existing database after pulling new code, run `npm run db:push`. It only adds new tables and columns and keeps your data; do not run `setup` or `db:seed` for an upgrade.

## Configuration

`.env.example` is the single template for environment variables, with a description and requirement level for each. Copy it and put real values only in your local `.env`.

Settings fall into four groups:

- Core runtime: database, session secrets, site URL, data mode
- Authentication: Azure AD SSO, optional mobile sign-in
- External services: LLM provider and HR/MDM directory (both optional)
- Background jobs: sync job switches and alert channels

Never commit `.env`, secrets, database files, data exports, or logs.

## Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the development server |
| `npx tsc --noEmit` | Type-check |
| `npm run build` | Production build |
| `npm run start` | Start the production server |
| `npm run db:generate` | Generate the Prisma client |
| `npm run db:push` | Push the Prisma schema to the database |
| `npm run db:seed` | Seed development data (clears existing data) |
| `npm run db:ensure-hq-admin` | Create or reset the HQ admin account |
| `npm run eval:classify` | Evaluate the auto-classifier |
| `npm run classify:batch` | Bulk AI classification from the command line |

## Project structure

```text
src/app/          Pages and API routes
src/components/   Shared and feature components
src/lib/          Auth, permissions, data access, shared utilities
src/server/       AI services, metrics, background jobs, directory adapters
prisma/           Data model and seed scripts
scripts/          Command-line tools
```

## Roles

| Role | Scope |
|---|---|
| HQ | Everything; approves level-2 org changes, runs global transfers, manages dictionaries, announcements, and audit exports |
| Region (`REGION`) | Its own region; approves edit, delete, and transfer requests |
| Local office (`LOCAL`) | Its own level-2 org; submits requests |

## Contributing

- Run `npx tsc --noEmit` and `npm run build` before opening a pull request.
- Changes to auth, permissions, the data model, metric definitions, or AI rules need focused verification.
- Orbit can answer product questions from Markdown files in `docs/ai-knowledge/` (each `##` section is one retrievable chunk). When a user-visible rule changes, update the matching file there.

## License

[MIT](LICENSE)
