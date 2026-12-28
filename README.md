# OpsHub

OpsHub is a real-time operations workspace for triaging tasks, coordinating shift handoffs, and reviewing team performance. A React dashboard, Angular admin console, and embeddable Vue widget share one local URL. Java, Node.js, and Python services communicate over REST, with Redis Pub/Sub carrying task events.

[Run the demo](#run-locally) · [Embed the widget](#embed-the-widget) · [Architecture](#architecture) · [Verification and benchmarks](docs/verification.md)

## Status

The local Docker Compose build is functional and verified end to end. Public hosting is pending. GitHub is the source for the project, its screenshots, and verification results.

## Tech Stack

| Component | Language and framework | Datastore |
| --- | --- | --- |
| [Authentication and users](services/auth) | Java · Spring Boot, Spring Security, Tomcat | PostgreSQL + Flyway |
| [Tasks and activity](services/tasks) | JavaScript · Node.js, Express, Socket.IO | MongoDB and Redis Pub/Sub |
| [Analytics](services/analytics) | Python · FastAPI | PostgreSQL and MongoDB reads, Redis event subscription |
| [Dashboard](apps/dashboard) | TypeScript · React, Tailwind CSS | Backend REST and Socket.IO |
| [Administration](apps/admin) | TypeScript · Angular | Backend REST |
| [Status widget](apps/widget) | TypeScript · Vue 3 | Public read-only status endpoint |

## Verification

| Check | Result |
| --- | --- |
| Unit and browser tests | 35 unit tests and 6 Playwright tests across Chromium desktop and Firefox mobile |
| GitHub Actions | [8 passing workflows](https://github.com/Harshad2321/OpsHub/actions?query=branch%3Amain) covering lint, tests, and container builds |
| Fresh-clone startup | Docker Compose starts with new database volumes and serves all three routes after seeding |
| WebSocket delivery | 100 simultaneous clients received the same event, with 213 ms p95 delivery and zero disconnects |
| MongoDB completion query | A compound index reduced documents examined from 30,000 to 60 in the synthetic benchmark |

[Per-service coverage and benchmark method](docs/verification.md) · [Codex contributions and human-review status](docs/ai-contributions.md)

## Screenshots

### Operations dashboard

![OpsHub dashboard showing the fulfillment board, task priorities, and live activity](docs/screenshots/dashboard.png)

### Workspace administration

![OpsHub admin panel showing workspace users, their roles, and account status](docs/screenshots/admin.png)

### Embeddable status widget

![OpsHub widget showing today's completed task count and the iframe embed snippet](docs/screenshots/widget.png)

## Run Locally

Requirements are Docker with the Compose plugin and Node.js 22 or newer. Clone the repository and copy the localhost settings before starting the stack.

```sh
git clone https://github.com/Harshad2321/OpsHub.git
cd OpsHub
cp .env.example .env
docker compose up -d --build
npm run seed
```

In PowerShell, use `Copy-Item .env.example .env` for the copy step. Compose starts the services and their data stores. The seed command waits for the APIs and adds two fictional boards. Use `ADMIN_EMAIL` and `ADMIN_PASSWORD` from your copied `.env` to sign in. The local member invite is set by `SIGNUP_CODE`.

| Surface | Host port | Local URL | Purpose |
| --- | ---: | --- | --- |
| Dashboard | 8090 | [localhost:8090/app/](http://localhost:8090/app/) | Boards, task editing, activity, analytics |
| Admin | 8090 | [localhost:8090/admin/](http://localhost:8090/admin/) | Users, role permissions, and audit log |
| Widget | 8090 | [localhost:8090/widget/](http://localhost:8090/widget/) | Public status badge and iframe snippet |

For a two-session demo, sign in to the same board in two browser tabs. Move a task to Completed in one tab. The other dashboard refreshes after the WebSocket event, the widget picks up the aggregate on its next poll, and Insights shows the latest team totals. In Admin, edit a member's role and verify the change in the audit log.

`docker compose down` stops OpsHub while preserving local data volumes.

## Embed the widget

Open the [local widget](http://localhost:8090/widget/) and click **Copy embed code**. Paste the snippet into an HTML page or a site's custom HTML block. With Compose running, this example works in a browser on the same machine.

```html
<iframe
  src="http://localhost:8090/widget/?embed=1"
  title="OpsHub team status"
  width="320"
  height="94"
  style="border:0;max-width:100%"
></iframe>
```

The badge reads only the public completion count. It refreshes every 15 seconds and resets at midnight UTC.

## Architecture

```mermaid
flowchart LR
    B[Browser and embedded pages] --> G[Single origin / route shell]
    G --> D["/app · React + Tailwind"]
    G --> M["/admin · Angular"]
    G --> W["/widget · Vue"]
    G -->|REST /api/auth| A[Java · Spring Boot / Tomcat]
    G -->|REST /api/work| T[Node.js · Express / Socket.IO]
    G -->|REST /api/analytics| P[Python · FastAPI]
    D <-->|WebSocket invalidation| T
    T -->|Current account and role| A
    P -->|Current account| A
    A -->|Audit outbox via internal REST| T
    A --> PG[(PostgreSQL)]
    T --> MG[(MongoDB)]
    T -->|Pub/Sub events| R[(Redis)]
    R -->|WebSocket fan-out| T
    R -->|Snapshot invalidation| P
    P -->|Active user count| PG
    P -->|Task snapshots| MG
```

**Three backend services and three separate frontend builds.** The route shell serves the builds on the same origin. Dashboard and Administration can reuse the bearer session within the same tab. The widget has an anonymous, read-only endpoint and a separate iframe view.

### Events, permissions, and metrics

- Task and board mutations write state and activity together in a MongoDB transaction. The task service publishes pending activity to Redis and keeps the MongoDB event available for audit. Subscribers may see duplicate invalidations and recover from missed messages by reading current state. Use a MongoDB replica set.
- User changes record an outbox row in the same Postgres transaction. Java retries delivery over authenticated internal REST. MongoDB upserts each event by the Postgres outbox ID.
- Members read boards, create and edit tasks, and view activity and insights. Managers can also create, edit, and archive boards and archive tasks. Admins manage users and roles and view the full audit log. Account deactivation is soft delete. The service prevents removal of the last active admin.
- JWTs expire after 15 minutes. Auth checks current account state, and Task and Analytics ask Auth to verify current privileges. Signup creates members using the shared workspace invite. Browser sessions are scoped to a tab.
- Completion rate divides completed tasks by current tasks. Average time to close measures creation to the latest completion after reopening. Velocity groups current completed tasks across seven UTC calendar days. Archived tasks are excluded. The public widget exposes only the current day's completion count.

## Testing and CI

```sh
npm ci
npm run lint --workspaces
npm run test --workspaces
npm run build
npx playwright install chromium firefox
npm run test:e2e
npm run load -w opshub-tasks
```

In `services/auth`, run `mvn -B checkstyle:check verify` with JDK 21. In `services/analytics`, install `requirements-dev.txt`, then run `ruff check .` and `pytest --cov=opshub`.

GitHub Actions runs lint and unit tests for each component, browser tests against Docker Compose, and a build check for each Dockerfile. See the [CI runs](https://github.com/Harshad2321/OpsHub/actions), [verification results](docs/verification.md), [Kubernetes architecture reference](docs/kubernetes.md), and [AI contribution record](docs/ai-contributions.md).
