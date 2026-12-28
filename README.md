<p align="center">
  <img src="apps/dashboard/public/mark.svg" width="52" height="52" alt="">
</p>

<h1 align="center">OpsHub</h1>

<p align="center">
  Real-time task boards, shift handoffs, and team analytics in one operations workspace.
</p>

<p align="center">
  <a href="#run-locally">Run locally</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#verification">Verification</a>
</p>

<p align="center">
  <a href="https://github.com/Harshad2321/OpsHub/actions/workflows/e2e.yaml"><img src="https://github.com/Harshad2321/OpsHub/actions/workflows/e2e.yaml/badge.svg?branch=main" alt="Browser integration status"></a>
  <a href="https://github.com/Harshad2321/OpsHub/actions/workflows/images.yaml"><img src="https://github.com/Harshad2321/OpsHub/actions/workflows/images.yaml/badge.svg?branch=main" alt="Container build status"></a>
</p>

[![OpsHub dashboard showing the fulfillment board, task priorities, and live activity](docs/screenshots/dashboard.png)](docs/screenshots/dashboard.png)

## Status

The Docker Compose demo is verified end to end. Public hosting is pending.

## Run locally

With Docker Compose and Node.js 22 or newer installed, run:

```sh
git clone https://github.com/Harshad2321/OpsHub.git
cd OpsHub
cp .env.example .env
docker compose up -d --build
npm run seed
```

In PowerShell, use `Copy-Item .env.example .env` for the copy step. The seed command waits for the services and adds two fictional operations boards. Sign in using `ADMIN_EMAIL` and `ADMIN_PASSWORD` from `.env`. The local member invite is set by `SIGNUP_CODE`.

| Surface | Local URL | What to try |
| --- | --- | --- |
| **Dashboard** | [localhost:8090/app/](http://localhost:8090/app/) | Open the same board in two tabs and move a task to **Completed**. Watch it update in both tabs, then open **Insights**. |
| **Admin** | [localhost:8090/admin/](http://localhost:8090/admin/) | Change a member's role and find the change in the audit log. |
| **Widget** | [localhost:8090/widget/](http://localhost:8090/widget/) | Watch today's completion count and copy the iframe snippet. |

All three surfaces share port **8090**. Run `docker compose down` to stop the stack and keep its local data volumes.

## Screenshots

<table>
  <tr>
    <td width="62%" valign="top">
      <strong>Workspace administration</strong><br>
      <a href="docs/screenshots/admin.png"><img src="docs/screenshots/admin.png" alt="Angular admin panel showing example workspace users, their roles, and account status"></a>
      <br><sub>Manage roles and account access, and review the audit log.</sub>
    </td>
    <td width="38%" valign="top">
      <strong>Embeddable status widget</strong><br>
      <a href="docs/screenshots/widget.png"><img src="docs/screenshots/widget.png" alt="Vue widget showing today's completion count and its copyable iframe snippet"></a>
      <br><sub>Share the daily completion count on another page.</sub>
    </td>
  </tr>
</table>

### Embed the widget

Click **Copy embed code** on the [widget page](http://localhost:8090/widget/) and paste the snippet into an HTML block. This example works on the same machine while Compose is running. The badge refreshes every 15 seconds and resets at midnight UTC.

```html
<iframe
  src="http://localhost:8090/widget/?embed=1"
  title="OpsHub team status"
  width="320"
  height="94"
  style="border:0;max-width:100%"
></iframe>
```

## Architecture

```mermaid
flowchart LR
    B["Browser and embedded pages"] --> G["Local route gateway :8090"]
    G --> D["/app · React + Tailwind"]
    G --> M["/admin · Angular"]
    G --> W["/widget · Vue"]
    G -->|REST /api/auth| A["Java · Spring Boot / Tomcat"]
    G -->|REST /api/work| T["Node.js · Express / Socket.IO"]
    G -->|REST /api/analytics| P["Python · FastAPI"]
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

### Tech stack

| Component | Language and framework | Data path |
| --- | --- | --- |
| [Auth and users](services/auth) | Java · Spring Boot, Spring Security, Tomcat | PostgreSQL and Flyway |
| [Tasks and activity](services/tasks) | JavaScript · Node.js, Express, Socket.IO | MongoDB and Redis Pub/Sub |
| [Analytics](services/analytics) | Python · FastAPI | PostgreSQL and MongoDB reads, Redis subscription |
| [Dashboard](apps/dashboard) | TypeScript · React, Tailwind CSS | REST and Socket.IO |
| [Administration](apps/admin) | TypeScript · Angular | REST |
| [Status widget](apps/widget) | TypeScript · Vue 3 | Public read-only status endpoint |

<details>
<summary>Events, permissions, and metric definitions</summary>

- Task and board mutations write state and activity in the same MongoDB transaction. The task service publishes pending events to Redis. Subscribers reload current state, which tolerates duplicate invalidations and missed messages.
- User changes write an audit outbox row in the same PostgreSQL transaction. Auth retries delivery over internal REST, and the task service upserts events by outbox ID.
- Members read boards and create or edit tasks. Managers also manage boards and archive tasks. Admins manage accounts and roles and can review the full audit log. The last active admin cannot be removed.
- JWTs expire after 15 minutes. Task and Analytics verify account state through Auth. The dashboard and admin console share the same browser-tab session.
- Completion rate uses current tasks. Time to close is measured to the latest completion after reopening. Velocity counts completed tasks across seven UTC calendar days. Archived tasks are excluded.

</details>

## Verification

| Check | Verified result |
| --- | --- |
| **Automated tests** | 35 unit tests and 6 Playwright runs across Chromium desktop and Firefox mobile |
| **GitHub Actions** | 8 workflows passed in the portfolio verification run |
| **Fresh-clone startup** | Compose started with new database volumes and served all three routes after seeding |
| **WebSocket fan-out** | 100 simultaneous clients, 213 ms p95 delivery, zero disconnects |
| **MongoDB index** | Documents examined fell from 30,000 to 60 in the synthetic completion-query benchmark |

[Coverage and benchmark methods](docs/verification.md) · [GitHub Actions runs](https://github.com/Harshad2321/OpsHub/actions?query=branch%3Amain) · [Kubernetes reference](docs/kubernetes.md)

<details>
<summary>Run the checks locally</summary>

```sh
npm ci
npm run lint --workspaces
npm run test --workspaces
npm run build
npx playwright install chromium firefox
npm run test:e2e
npm run load -w opshub-tasks
```

Run the browser tests and socket benchmark with the seeded Compose stack running. In `services/auth`, use JDK 21 and run `mvn -B checkstyle:check verify`. In `services/analytics`, install `requirements-dev.txt`, then run `ruff check .` and `pytest --cov=opshub`.

</details>

[MIT license](LICENSE) · [Codex contributions and human review](docs/ai-contributions.md)
