FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/dashboard/package.json apps/dashboard/package.json
COPY apps/admin/package.json apps/admin/package.json
COPY apps/widget/package.json apps/widget/package.json
COPY services/tasks/package.json services/tasks/package.json
RUN npm ci --workspace @opshub/dashboard
COPY apps/dashboard apps/dashboard
RUN npm run build --workspace @opshub/dashboard

FROM nginxinc/nginx-unprivileged:1.28-alpine
COPY infra/nginx/static.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/apps/dashboard/dist /usr/share/nginx/html/app
