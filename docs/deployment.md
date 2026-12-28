# Deployment

## Hosted demo

The selected path uses Vercel for one web origin, Railway for the three backend containers, Supabase Postgres, MongoDB Atlas, Upstash Redis, and AWS ECR for the Analytics image release. Hosting status and verified URLs belong in [verification.md](verification.md).

### Managed data

- Create a Supabase project. Use a direct connection or the IPv4 session pooler. Give Auth a role that can migrate and write its tables and give Analytics a separate role with permission to read `users`. Scope tables to a schema outside the Supabase Data API's exposed schemas, or remove Data API access to those tables. Verify TLS certificate and hostname using the project's CA when configuring both backend clients. [Supabase connection options](https://supabase.com/docs/guides/database/connecting-to-postgres)
- Create an Atlas replica-set deployment. Give Task read/write access to the OpsHub database and Analytics read-only access. Restrict network access to the backend egress addresses supported by your plan.
- Create an Upstash Redis database. Use the TLS Redis connection URL with Redis TCP clients and enable access to the `opshub.activity.v1` Pub/Sub channel.

### Railway

Create Auth, Tasks, and Analytics from the GitHub monorepo. Set the Auth and Analytics root directories to `services/auth` and `services/analytics`. Keep the Tasks root at the repository root for its npm workspace lockfile. The Dockerfile paths from the build roots are `Dockerfile`, `Dockerfile`, and `services/tasks/Dockerfile`, respectively. Use the Railway config files in the corresponding service directories when supported by your project settings. Each service uses `/health`. Assign HTTPS public domains for Vercel rewrites and use Railway's private domains for backend-to-backend requests. [Railway Dockerfiles](https://docs.railway.com/builds/dockerfiles)

| Service | Variables |
| --- | --- |
| Auth | `JDBC_URL`, `PGUSER`, `PGPASSWORD`, `JWT_SECRET`, `INTERNAL_KEY`, `TASK_INTERNAL_ORIGIN`, `SIGNUP_CODE`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` |
| Tasks | `MONGO_URL`, `MONGO_DB`, `REDIS_URL`, `JWT_SECRET`, `INTERNAL_KEY`, `AUTH_INTERNAL_ORIGIN`, `WEB_ORIGINS`, `TRUST_PROXY_HOPS` |
| Analytics | `POSTGRES_URL`, `MONGO_URL`, `MONGO_DB`, `REDIS_URL`, `AUTH_INTERNAL_ORIGIN` |

Generate independent random values for the signing and internal audit secrets and share only the required value with each runtime. Set `WEB_ORIGINS` to the exact Vercel origin. Use `TRUST_PROXY_HOPS=1` for a single sanitizing proxy and verify the forwarded-IP behavior of your topology. Configure edge throttling for the public Auth ingress before opening the demo. Railway supplies `PORT` to each container. The bootstrap variables insert the initial administrator on startup and can be cleared once it exists. The bootstrap mechanism never overwrites an existing email's password or role.

### Vercel

Import the monorepo root as a Vercel project. Set `OPSHUB_AUTH_URL`, `OPSHUB_TASKS_URL`, and `OPSHUB_ANALYTICS_URL` to the Railway HTTPS origins. Set `VITE_SOCKET_ORIGIN` to the Tasks HTTPS origin. Vercel evaluates the route configuration at build time and serves the three builds from `dist/web`. The dashboard socket opens directly against Railway, while browser REST calls stay on the frontend origin. [Vercel programmatic configuration](https://vercel.com/docs/project-configuration/vercel-ts), [Railway public networking](https://docs.railway.com/networking/public-networking/specs-and-limits)

Verify `/app/`, `/admin/`, and `/widget/` from an external network. Use a scoped admin account for the admin demo, keep invite and admin credentials private, and run Playwright against the actual domain using `OPSHUB_URL`. Use `npm run seed` only if the hosted workspace should contain the fictional demo boards.

### AWS image release

Create an ECR repository named `opshub-analytics`. Configure GitHub OIDC with a role scoped to that repository and to this repository's `aws-production` environment. Set GitHub environment variables `AWS_ECR_ROLE_ARN` and `AWS_REGION`. Run **AWS ECR release** and record the resulting digest. Publishing to ECR verifies AWS artifact delivery. A separate runtime deployment is needed to claim the service runs on AWS.

## Kubernetes

Render the base with `kubectl kustomize infra/k8s`. It includes Deployments and Services for six components, a shared ConfigMap, and a TLS Ingress. The Secret manifest is an example. Create the actual Secret from an ignored `infra/k8s/production.env` file or a managed secret store.

```sh
kubectl apply -f infra/k8s/namespace.yaml
kubectl -n opshub create secret generic opshub-secrets --from-env-file=infra/k8s/production.env
kubectl apply -k infra/k8s
```

Update the host, TLS secret, Ingress class, Postgres configuration, and allowed frontend origin before applying. Use a controller with WebSocket support and provision a TLS certificate and external data stores. The default image names target GHCR. Use deploy-time image digests and configure pull access if the packages are private. This base is rendered locally. Record a cluster smoke test before claiming a Kubernetes deployment.
