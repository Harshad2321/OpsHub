# OpsHub

OpsHub is an operations workspace for teams that need to triage work, coordinate handoffs, and see what changed during a shift. Boards organize tasks into Queued, In progress, In review, and Completed. The dashboard combines a shared task board, live activity, and team metrics. Administrators have a separate interface for roles, account status, and audit history.

## Screenshots

### Operations dashboard

![OpsHub dashboard showing the fulfillment board, task priorities, and live activity](docs/screenshots/dashboard.png)

### Workspace administration

![OpsHub admin panel showing workspace users, their roles, and account status](docs/screenshots/admin.png)

### Embeddable status widget

![OpsHub widget showing today's completed task count and the iframe embed snippet](docs/screenshots/widget.png)

## Run locally

Requirements are Docker Desktop with Compose and Node.js 22 or newer. Copy `.env.example` to `.env`, then run these commands from the repository root.

```sh
docker compose up -d --build
npm run seed
```

Run the seed command once the task and authentication services are accepting requests. It adds two fictional operations boards and skips tasks already present by title. The local bootstrap admin is `admin@opshub.test` with password `local-admin-password`. Member signup uses invite code `local-workspace`. These values are for localhost.

| Surface | Local URL | Purpose |
| --- | --- | --- |
| Dashboard | [localhost:8090/app/](http://localhost:8090/app/) | Boards, task editing, activity, analytics |
| Admin | [localhost:8090/admin/](http://localhost:8090/admin/) | Users, role permissions, and audit log |
| Widget | [localhost:8090/widget/](http://localhost:8090/widget/) | Public status badge with an iframe snippet |

For a two-session demo, sign in to the same board in two browser tabs. Move a task to Completed in one tab. The other dashboard refreshes after the WebSocket event, the widget picks up the aggregate on its next poll, and Insights shows the latest team totals. In Admin, edit a member's role and verify the change in the audit log.

`docker compose down` stops OpsHub while preserving local data volumes.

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

| Component | Why this stack |
| --- | --- |
| Spring Boot on embedded Tomcat | Spring Security handles bearer JWTs and role enforcement. PostgreSQL and Flyway handle durable identities, unique emails, admin changes, and the user audit outbox. |
| Express with Socket.IO | The workflow service keeps HTTP requests and persistent browser connections in the same process. MongoDB stores differently shaped activity documents alongside board and task state. |
| FastAPI | Python owns metric computation and the read paths for two databases. Redis invalidates the snapshot and a 30-second refresh limit recovers from missed notifications. |
| React, TypeScript, Tailwind | The dashboard has interactive task editing, filters, drag-and-drop stages, and live data. Typed API models and component composition keep those interactions local to the application. |
| Angular, TypeScript | The administration surface has structured forms and tables for user management, account state, and audit review. Angular owns that application and its build. |
| Vue 3 | The status badge is a small standalone app. An iframe isolates its styles and lets external sites embed it without framework dependencies. |

### Events, permissions, and metrics

- Task and board mutations write state and activity together in a MongoDB transaction. The task service publishes pending activity to Redis and keeps the MongoDB event available for audit. Subscribers may see duplicate invalidations and recover from missed messages by reading current state. Use a MongoDB replica set.
- User changes record an outbox row in the same Postgres transaction. Java retries delivery over authenticated internal REST. MongoDB upserts each event by the Postgres outbox ID.
- Members read boards, create and edit tasks, and view activity and insights. Managers can also create, edit, and archive boards and archive tasks. Admins manage users and roles and view the full audit log. Account deactivation is soft delete. The service prevents removal of the last active admin.
- JWTs expire after 15 minutes. Auth checks current account state, and Task and Analytics ask Auth to verify current privileges. Signup creates members, with a deployment-configured invite for shared access. Browser sessions are scoped to a tab.
- Completion rate divides completed tasks by current tasks. Average time to close measures creation to the latest completion after reopening. Velocity groups current completed tasks across seven UTC calendar days. Archived tasks are excluded. The public widget exposes only the current day's completion count.

## Testing and delivery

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

GitHub Actions has one lint and test workflow for each backend and frontend, a Compose and Playwright integration workflow, and separate container image workflows for GHCR and AWS ECR. See [verification results](docs/verification.md), [deployment instructions](docs/deployment.md), and the [AI contribution record](docs/ai-contributions.md).
