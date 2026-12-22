<div align="center">
  <img src="docs/assets/kernel0-banner.svg" alt="Kernel0 — Emergency Operations, Connected" width="100%" />
  <br />
  <p>
    <a href="https://YOUR-VERCEL-PROJECT.vercel.app">
      <img src="https://img.shields.io/badge/↗_Live_Demo-Open_Kernel0-0F766E?style=for-the-badge&logo=vercel&logoColor=white" alt="Open live demo on Vercel" />
    </a>
    <img src="https://img.shields.io/badge/Status-Hackathon_Prototype-E9A45D?style=for-the-badge" alt="Hackathon prototype" />
    <img src="https://img.shields.io/badge/AI-Gemini-4285F4?style=for-the-badge&logo=googlegemini&logoColor=white" alt="Google Gemini" />
  </p>
  <h3>One operational picture. From incident intake to evacuation coordination.</h3>
  <p>
    A geospatial emergency-response coordination prototype for incident management,<br />
    evacuation operations, facility discovery and AI-assisted situational awareness.
  </p>
</div>

> **Deployment link:** Replace `https://YOUR-VERCEL-PROJECT.vercel.app` in this README with the Vercel deployment URL once it is live. The button above is intentionally a placeholder until then.

---

## The idea

Emergencies generate information faster than teams can organise it. Incident reports arrive through different channels, evacuation demand changes, facility data is incomplete, and road conditions can change while a response is underway.

**Kernel0 brings those moving parts into one response workspace.** It connects incident records, evacuation requests, facility discovery, road operations, field reports and AI-assisted guidance around a shared geographic context.

The goal is not to replace emergency responders. It is to give them a clearer operational picture and a more connected way to coordinate decisions.

## At a glance

<table>
  <tr>
    <td width="50%" valign="top">
      <h3>🚨 Incident command</h3>
      Register, update, contain, resolve and review incidents with an operational event history.
    </td>
    <td width="50%" valign="top">
      <h3>🧭 Evacuation operations</h3>
      Track requests, affected-person counts, priorities, allocations and changing request states.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>🗺️ Geospatial awareness</h3>
      Explore mapped facilities, healthcare locations, road networks and route information.
    </td>
    <td width="50%" valign="top">
      <h3>🤖 AI-assisted guidance</h3>
      Use Gemini for structured report triage and hazard-aware immediate safety guidance.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3>📡 Field intelligence</h3>
      Submit, review, verify, reject and promote field reports into the incident workflow.
    </td>
    <td width="50%" valign="top">
      <h3>🧾 Operational traceability</h3>
      Preserve incident activity, report history and document metadata for review.
    </td>
  </tr>
</table>

## Product workflow

```mermaid
flowchart TD
    A[📥 Incident or field report] --> B[🚨 Incident workspace]
    B --> C[🤖 Gemini triage and safety guidance]
    B --> D[🗺️ Geographic discovery]
    D --> E[🏥 Potential facilities and verified shelters]
    E --> F[🧭 Road network and route context]
    F --> G[👥 Evacuation demand and allocation]
    G --> H[🧑‍✈️ Operator review and action]
    H --> I[🧾 Activity and audit history]
    I --> B
```

### Core modules

| Module | What it does |
|---|---|
| **Incident registry** | Incident creation, editing, severity and location changes, containment, resolution and reopening. |
| **Evacuation workspace** | Request intake, origin, people count, priority, allocation and request lifecycle management. |
| **Pocket shelter finder** | Location-centred discovery of mapped facility candidates, with a 5 km discovery radius. |
| **Global facility map** | Wider-area exploration of indexed and viewport-discovered facility records. Coverage depends on available source data. |
| **Road network** | Incident road graph, segment operations, closures and operational planning context. |
| **Field reports** | Community/field submissions, operator review, verification and incident promotion. |
| **AI assistance** | Structured report triage and hazard-aware immediate safety guidance through Gemini. |
| **Activity & tracking** | Incident event history and voluntary, time-limited location-sharing workflows where enabled. |

## Architecture

<img src="docs/assets/kernel0-architecture.svg" alt="Kernel0 architecture: operator workspace, Next.js APIs, domain services, Neon persistence and object storage, Gemini, and geographic data providers" width="100%" />

### How responsibilities are separated

- **Next.js + React** provide the operator workspace and application APIs.
- **Prisma + Neon PostgreSQL** persist incidents, requests, facilities, assignments, reports and audit events.
- **Neon Object Storage** stores original incident-document objects through an S3-compatible interface when configured.
- **Google Gemini** provides structured AI assistance. It does not dispatch responders or certify facilities and routes.
- **The application planning engine** performs deterministic distance, capacity and evacuation-allocation calculations using the available network data.
- **OpenStreetMap ecosystem services** provide geographic data, geocoding and route information subject to regional coverage and provider availability.

## AI: useful assistance, not autonomous command

Kernel0 uses **Google Gemini** for two focused tasks:

1. **Report triage** — turns submitted report text into a structured draft: summary, hazard category, preliminary severity estimate, stated affected-person estimate, evidence phrases, support needs and uncertainties.
2. **Emergency guidance** — generates structured, hazard-aware immediate guidance. When suitable verified facility candidates are available to the application, Gemini can consider them as possible destinations. When no suitable candidate is available, guidance can instead focus on conservative protective actions appropriate to the hazard.

The model's output is advisory. The application validates structured output, and operators must review it. A mapped facility is not automatically a safe shelter; a route preview is not a guarantee of passability; and AI guidance is not a substitute for local emergency-service instructions.

## Cost-conscious infrastructure choices

The original implementation direction considered AWS services for object storage and managed AI. Their usage-based costs and billing requirements were beyond what the prototype budget could reliably support. For this hackathon build, the active integrations were changed to accessible alternatives.

### AWS S3 → Neon Object Storage

**Neon Object Storage is actually used by the application**, not just listed in the environment file.

- Incident-document uploads call the storage adapter and write the original file with an S3-compatible `PutObject` operation.
- The object key, extracted text and document metadata are stored alongside the incident record in PostgreSQL.
- Downloads use short-lived signed URLs.
- Deleting an attachment attempts to remove its stored object.

The project uses the AWS SDK's S3 client and presigner because Neon Object Storage exposes an S3-compatible API. **That SDK is a protocol client; the configured storage endpoint is Neon, not an AWS S3 bucket.**

Original-file storage is enabled only when the Neon endpoint, access key, secret and region are configured. If object storage is not configured, the application may retain extracted text and metadata, but not the original file bytes.

### Amazon Bedrock → Google Gemini API free tier

**The active AI implementation uses Gemini; application workflows do not call Amazon Bedrock.** Gemini handles report triage and emergency guidance through the Google Interactions API.

The project uses the Gemini API free tier during development and hackathon evaluation to avoid the separate Bedrock usage costs that the original plan could not accommodate. The current tested model configuration is:

```env
GEMINI_MODEL=gemini-helium
```

Free-tier availability is subject to Google's quotas, rate limits, model availability, terms and service interruptions. It is not a production availability guarantee. The application should be configured with a model that is available to the API project at deployment time.

## Technology

<div align="center">
  <h3>Core stack</h3>
  <img src="https://skillicons.dev/icons?i=nextjs,react,ts,tailwind,nodejs,postgres,prisma&theme=dark" alt="Next.js, React, TypeScript, Tailwind CSS, Node.js, PostgreSQL and Prisma logos" />
  <br /><br />
  <img src="https://img.shields.io/badge/Neon-PostgreSQL_&_Object_Storage-00E599?style=for-the-badge&logo=neon&logoColor=111827" alt="Neon" />
  <img src="https://img.shields.io/badge/Google_Gemini-AI_assistance-4285F4?style=for-the-badge&logo=googlegemini&logoColor=white" alt="Google Gemini" />
  <img src="https://img.shields.io/badge/Leaflet-Interactive_maps-199900?style=for-the-badge&logo=leaflet&logoColor=white" alt="Leaflet" />
</div>

| Layer | Technologies |
|---|---|
| Application | Next.js 16 · React 19 · TypeScript |
| UI & interaction | Tailwind CSS 4 · Motion · Lucide React |
| Maps | Leaflet · React-Leaflet · OpenStreetMap |
| Database | Neon PostgreSQL · Prisma 7 · Neon serverless adapter |
| Object storage | Neon Object Storage · S3-compatible API · AWS SDK S3 client |
| AI | Google Gemini API · Zod-validated structured output |
| Geographic services | Overpass · Nominatim · OSRM-compatible routing |
| Testing | Node test runner |

## Data sources & attribution

- **OpenStreetMap contributors** — map and geographic data, © OpenStreetMap contributors, licensed under the [Open Database License (ODbL)](https://www.openstreetmap.org/copyright).
- **Overpass API** — querying OpenStreetMap features; availability and rate limits depend on the configured endpoint.
- **Nominatim** — location search and reverse geocoding where configured; usage must follow the service policy.
- **OSRM-compatible routing** — route preview where configured. The public demo endpoint is intended for limited usage, not production-scale traffic.
- **Google Gemini** — AI-assisted extraction and guidance, subject to Google's API terms and quotas.

## Run locally

### Requirements

- Node.js compatible with the installed Next.js release.
- npm.
- A Neon PostgreSQL database.
- A Google AI Studio / Gemini API key for AI features.
- Optional Neon Object Storage credentials for original incident-document files.

### 1. Install dependencies

```bash
npm ci
```

### 2. Configure environment variables

Create `.env` in the project root. Keep it private and never commit it.

```env
# Neon PostgreSQL
DATABASE_URL="postgresql://USER:PASSWORD@HOST/DB?sslmode=require"
DIRECT_URL="postgresql://USER:PASSWORD@HOST/DB?sslmode=require"

# Gemini
GEMINI_API_KEY="your-gemini-api-key"
GEMINI_MODEL="gemini-helium"

# Neon Object Storage (optional, for original incident-document files)
AWS_ENDPOINT_URL_S3="https://YOUR-NEON-OBJECT-STORAGE-ENDPOINT"
NEON_STORAGE_ACCESS_KEY_ID="your-access-key"
NEON_STORAGE_SECRET_ACCESS_KEY="your-secret-key"
NEON_STORAGE_REGION="your-storage-region"
NEON_STORAGE_BUCKET="assets"

# Map tiles and routing
NEXT_PUBLIC_MAP_TILE_URL="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
OSRM_BASE_URL="https://router.project-osrm.org"

# Geographic services
OVERPASS_NEXTGIS_API_KEY=""
OVERPASS_CH_API_KEY=""
OVERPASS_ENDPOINTS=""
KERNEL0_USER_AGENT="Kernel0/0.1 (contact: YOUR-CONTACT-EMAIL)"
NOMINATIM_BASE_URL="https://nominatim.openstreetmap.org"
NOMINATIM_CONTACT_EMAIL="YOUR-CONTACT-EMAIL"
NOMINATIM_USER_AGENT="Kernel0/0.1 (contact: YOUR-CONTACT-EMAIL)"

# Facility review protection
FACILITY_REVIEW_KEY="generate-a-long-random-secret"
```

The application also accepts the generic `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and `AWS_REGION` names for the S3-compatible storage client, but the Neon-prefixed names make the actual provider clearer.

### 3. Generate Prisma Client and apply migrations

```bash
npm run db:generate
npm run db:migrate
```

`db:migrate` uses Prisma's deploy workflow against `DIRECT_URL`. Back up an existing database and inspect migration status before applying changes. Do not use `migrate reset` against a database with data you need.

### 4. Start the app

```bash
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

## Safety note

**Never rely on Kernel0 as the sole source of emergency instructions.** Follow local emergency services, official alerts and authorised response personnel. Do not direct people to an unverified map marker or assume that an AI-generated route is safe.

---

<div align="center">
  <strong>KERNEL0</strong><br />
  <sub>Better-connected information for better-informed response coordination.</sub><br /><br />
  <sub>Built as a hackathon prototype · © Project contributors</sub>
</div>
