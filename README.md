<div align="center">
  <img src="docs/assets/kernel0-banner.svg" alt="Kernel0 — Emergency operations, connected" width="100%" />
  <br />
  <a href="https://YOUR-VERCEL-PROJECT.vercel.app">
    <img src="https://img.shields.io/badge/LIVE_DEMO-Open_Kernel0-0F766E?style=for-the-badge" alt="Open Kernel0 live demo" />
  </a>
  <img src="https://img.shields.io/badge/PROJECT-Hackathon_Prototype-E9A45D?style=for-the-badge" alt="Hackathon prototype" />
  <h3>One place to follow an incident, coordinate evacuation and make sense of what is happening around it.</h3>
</div>

> **Live demo:** Replace `https://YOUR-VERCEL-PROJECT.vercel.app` with the deployed Vercel URL before publishing.

## What we're building

When an emergency happens, information comes in from everywhere: calls, reports, location updates, road conditions and requests for help. It gets difficult to keep the whole response in view.

**Kernel0 brings those pieces into one geospatial response workspace.** The aim is simple: help a response team move from an incident report to a clearer picture of the situation, evacuation demand and nearby facilities, without jumping between disconnected tools.

## What you can do with it

| Incident and field work | Evacuation and geography |
|---|---|
| 🚨 **Manage incidents**<br/>Create, edit, contain, resolve and reopen incidents, with an activity trail. | 🧭 **Coordinate evacuation**<br/>Record requests, people affected, priority, assignments and status changes. |
| 🗺️ **Find nearby facilities**<br/>Explore mapped shelter and healthcare candidates around an incident or a chosen location. | 🛣️ **Understand the network**<br/>Review road segments, closures and route context for planning. |
| 📡 **Bring in field reports**<br/>Submit reports, review them, verify or reject them, and promote eligible reports into incidents. | 🤖 **Get AI-assisted context**<br/>Use Gemini for structured report triage and hazard-aware immediate safety guidance. |

## How the workflow connects

```mermaid
flowchart LR
    A[Incident or field report] --> B[Incident workspace]
    B --> C[Gemini triage and guidance]
    B --> D[Geographic discovery]
    D --> E[Facilities and road network]
    E --> F[Evacuation requests and planning]
    F --> G[Operator review and action]
    G --> H[Activity history]
```

## The AWS direction we originally wanted

<div align="center">
  <a href="https://aws.amazon.com/bedrock/">
    <img src="https://awsfundamentals.com/assets/aws-icons/Arch_Amazon-Bedrock_64.svg" alt="Amazon Bedrock service icon" height="68" />
  </a>
  &nbsp;&nbsp;&nbsp;
  <a href="https://aws.amazon.com/">
    <img src="https://img.shields.io/badge/Amazon_Web_Services-AWS-232F3E?style=for-the-badge&logo=amazonaws&logoColor=white" alt="Amazon Web Services" />
  </a>
  <p><sub>Our original intended cloud and AI direction — not the active providers in this submitted build.</sub></p>
  <p><sub>Service icon reference: <a href="https://aws.amazon.com/architecture/icons/">AWS Architecture Icons</a>.</sub></p>
</div>

We want to be upfront about this part, especially in an AWS-focused hackathon: **we're genuinely sorry that we couldn't ship the AWS + Bedrock implementation in this version.** That was the direction we wanted to take. But as a student-built prototype, the usage costs and billing requirements were more than we could reliably cover. We didn't want to leave paid integrations half-configured or claim services were working when they weren't.

So, for this build, we made two temporary substitutions:

- **AWS S3 → Neon Object Storage.** This is genuinely used by the app for incident-document files. The project sends files through Neon’s S3-compatible endpoint, creates short-lived download links and attempts to remove stored objects when attachments are deleted. The AWS SDK remains because it is the S3-compatible client library; the storage endpoint is Neon, not an AWS S3 bucket.
- **Amazon Bedrock → Google Gemini API free tier.** Gemini is the active AI provider for report triage and emergency guidance. The model is configured through `GEMINI_MODEL` (the current tested setting is `gemini-helium`). The active application workflows do not send requests to Bedrock.

These were budget-driven choices so we could deliver a working prototype, not a change in our respect for or interest in AWS. If we get the right credits or support, moving the storage and AI parts back to AWS S3 and Bedrock is something we'd genuinely like to do. Thanks for considering the project in the form we could build and test within our means.

## Built with

**Application:** Next.js 16 · React 19 · TypeScript · Tailwind CSS 4 · Motion  
**Data:** Neon PostgreSQL · Prisma 7 · Neon Object Storage  
**Maps:** Leaflet · React-Leaflet · OpenStreetMap · Overpass · Nominatim · OSRM-compatible routing  
**AI:** Google Gemini API  
**Testing:** Playwright · Axe accessibility checks · Node test runner

## Run it locally

You'll need Node.js, npm, a Neon PostgreSQL database and a Gemini API key. Neon Object Storage credentials are needed only if you want original incident-document files stored.

```bash
npm ci
```

Create a private `.env` in the project root:

```env
DATABASE_URL="your-neon-postgres-url"
DIRECT_URL="your-neon-direct-connection-url"
GEMINI_API_KEY="your-gemini-api-key"
GEMINI_MODEL="gemini-helium"

# Optional: original incident-document storage
AWS_ENDPOINT_URL_S3="your-neon-s3-compatible-endpoint"
NEON_STORAGE_ACCESS_KEY_ID="your-access-key"
NEON_STORAGE_SECRET_ACCESS_KEY="your-secret-key"
NEON_STORAGE_REGION="your-region"
NEON_STORAGE_BUCKET="assets"
```

Then run:

```bash
npm run db:generate
npm run db:migrate
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Deploy to Vercel

1. Push the repository to GitHub and import it into Vercel.
2. Configure the environment variables in the Vercel project settings for the environments you intend to use.
3. Set the build command to:

   ```bash
   npm run db:generate && npm run build
   ```

4. Apply database migrations through a controlled deployment step using `DIRECT_URL`; do not reset the production database.
5. Set `GEMINI_MODEL=gemini-helium` and confirm that the selected model is available to the configured Gemini API project.
6. Configure Neon Object Storage credentials if original incident-document downloads are required.
7. After deployment, replace the `YOUR-VERCEL-PROJECT` placeholder in the live-demo badge at the top of this README.

Keep database credentials, Gemini keys, storage secrets and review keys server-side. Only intentionally public configuration, such as `NEXT_PUBLIC_MAP_TILE_URL`, should use a `NEXT_PUBLIC_` prefix.

## Quality checks

```bash
npm run typecheck
npm test
npm run build
```

## Scope & limitations

Kernel0 is a **hackathon-stage prototype**. It focuses on demonstrating a connected incident-to-evacuation workflow, not claiming complete global emergency coverage.

- Global facility coverage is incomplete and depends on OSM tagging, regional query availability, cached/indexed records and viewport discovery.
- A map marker represents a mapped candidate unless an authorised operator has verified it. A candidate may be closed, inaccessible, full, unsafe or incorrectly tagged.
- Shelter capacity and operating status must be confirmed by responsible personnel.
- Route previews may not reflect live hazards, road closures, access restrictions or field conditions.
- Gemini can produce incomplete, misleading or incorrect output. Operators must verify the advice and follow local emergency-service instructions.
- Free-tier AI and public geographic endpoints may be throttled or temporarily unavailable.
- The prototype has not been certified, safety-assessed or approved for operational emergency deployment.


---

<h2 align="center">☁️ Cloud & AI Ecosystem</h2>

<p align="center">
  <a href="https://aws.amazon.com/">
    <img src="https://skillicons.dev/icons?i=aws" height="58" alt="Amazon Web Services" />
  </a>
  &nbsp;&nbsp;
  <a href="https://aws.amazon.com/bedrock/">
    <img src="https://img.shields.io/badge/Amazon%20Bedrock-Foundation%20Models-FF9900?style=for-the-badge&logo=amazonaws&logoColor=white" height="28" alt="Amazon Bedrock" />
  </a>
</p>

<p align="center">
  <h2>
    Kernel0 was originally designed with AWS infrastructure and Amazon Bedrock
    at the centre of its cloud and AI architecture. Due to the cost constraints
    of building as students, we temporarily adopted accessible alternatives
    for the working prototype. AWS remains the ecosystem we aspire to build
    and scale with.
  </sub>
</p>

<h2 align="center">⚙️ Technologies Used in the Current Build</h2>

<p align="center">
  <a href="https://nextjs.org/"><img src="https://skillicons.dev/icons?i=nextjs" height="45" alt="Next.js" /></a>
  <a href="https://react.dev/"><img src="https://skillicons.dev/icons?i=react" height="45" alt="React" /></a>
  <a href="https://www.typescriptlang.org/"><img src="https://skillicons.dev/icons?i=ts" height="45" alt="TypeScript" /></a>
  <a href="https://tailwindcss.com/"><img src="https://skillicons.dev/icons?i=tailwind" height="45" alt="Tailwind CSS" /></a>
  <a href="https://www.prisma.io/"><img src="https://skillicons.dev/icons?i=prisma" height="45" alt="Prisma" /></a>
  <a href="https://www.postgresql.org/"><img src="https://skillicons.dev/icons?i=postgres" height="45" alt="PostgreSQL" /></a>
  <a href="https://nodejs.org/"><img src="https://skillicons.dev/icons?i=nodejs" height="45" alt="Node.js" /></a>
</p>

<p align="center">
  <a href="https://neon.tech/">
    <img src="https://img.shields.io/badge/Neon-Object%20Storage-00E599?style=for-the-badge&logo=neon&logoColor=black" alt="Neon Object Storage" />
  </a>
  <a href="https://ai.google.dev/">
  </a>
  <a href="https://leafletjs.com/">
    <img src="https://img.shields.io/badge/Leaflet-Maps-199900?style=for-the-badge&logo=leaflet&logoColor=white" alt="Leaflet" />
  </a>
  <a href="https://www.openstreetmap.org/">
    <img src="https://img.shields.io/badge/OpenStreetMap-Geospatial-7EBC6F?style=for-the-badge&logo=openstreetmap&logoColor=white" alt="OpenStreetMap" />
  </a>
  <a href="https://playwright.dev/">
    <img src="https://img.shields.io/badge/Playwright-E2E%20Testing-2EAD33?style=for-the-badge&logo=playwright&logoColor=white" alt="Playwright" />
  </a>
</p>


