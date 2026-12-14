# syntax=docker/dockerfile:1
FROM node:24.16.0-bookworm-slim AS build

WORKDIR /app
RUN npm install --global corepack@0.36.0 && corepack enable pnpm
COPY . .
RUN --mount=type=secret,id=company_npmrc,required=true \
    NPM_CONFIG_USERCONFIG=/run/secrets/company_npmrc pnpm install --frozen-lockfile
RUN pnpm build

FROM nginx:1.28-alpine

ENV BACKEND_UPSTREAM="" NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1
COPY deploy/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist/ /usr/share/nginx/html/
