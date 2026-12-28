FROM node:22-alpine AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/dashboard/package.json apps/dashboard/package.json
COPY apps/admin/package.json apps/admin/package.json
COPY apps/widget/package.json apps/widget/package.json
COPY services/tasks/package.json services/tasks/package.json
RUN npm ci --omit=dev --workspace opshub-tasks

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=dependencies --chown=node:node /app/node_modules /app/node_modules
COPY --chown=node:node services/tasks/package.json services/tasks/package.json
COPY --chown=node:node services/tasks/src services/tasks/src
USER node
EXPOSE 3000
CMD ["node","services/tasks/src/server.js"]
