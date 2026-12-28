# Verification

## Local unit tests

Line coverage measures the unit suites. The browser integration runs exercise application paths separately.

| Component | Runner | Tests passed | Line coverage |
| --- | --- | ---: | ---: |
| Auth | JUnit + JaCoCo | 6 | 13.50% |
| Tasks | Jest | 14 | 35.56% |
| Analytics | Pytest | 7 | 68% |
| Dashboard | Vitest | 4 | 7.14% |
| Admin | Vitest | 2 | 6.62% |
| Widget | Vitest | 2 | 14.66% |

## Browser integration

All six Playwright runs passed against the Compose stack. Chromium ran at 1440 × 900 and Firefox at 390 × 844. Each ran the board and task lifecycle with a second live session, role-based admin access and audit delivery, and the anonymous widget embedded in an iframe on a separate test origin. The dashboard had no document-level horizontal overflow at either width in the visual check.

## Local performance measurements

- **Socket.IO.** 100 simultaneous connections to the Compose stack, opened in batches of 20. All 100 received the same task invalidation with zero disconnects. The p95 handshake was 128 ms. The p95 from starting the task creation HTTP request to receiving the broadcast was 213 ms. Run with `npm run load -w opshub-tasks`. This is one local broadcast run.
- **MongoDB.** On 30,000 generated records, the completion-day query matched 60 records. The compound `{ archived: 1, completedAt: 1 }` index reduced examined documents from 30,000 to 60, a 500× reduction. Across 11 queries, MongoDB reported a median explain time of 370 ms without the index and below its 1 ms resolution with the index. This is a local synthetic query fixture. The script exercises the production filter using a find cursor, with identical match counts before and after indexing.
- **Redis.** End-to-end event delivery was exercised through the WebSocket run. Separate Redis throughput was not measured.

Run the index experiment against an isolated temporary collection on the local stack.

```sh
docker compose exec -T mongo mongosh --quiet --file /dev/stdin < scripts/benchmark-index.js
```

In PowerShell, pipe `Get-Content -Raw scripts/benchmark-index.js` into the same `docker compose exec` command.

## Container and manifest checks

A fresh checkout from GitHub started with only a copy of `.env.example` and `docker compose up -d --build`. The check used a separate Compose project with new volumes and an alternate localhost port so it could run alongside an existing demo. The seed command waited for the APIs and created both demo boards. All three frontend routes returned HTTP 200, and the browser suite exercised sign-in, task sync, audit delivery, analytics, and the iframe.

The Kubernetes reference renders six Deployments, six Services, and a TLS Ingress through Kustomize. See [Kubernetes reference](kubernetes.md) for the scope of the manifest check.
