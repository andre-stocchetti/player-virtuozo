# Stage 1: Build
FROM node:22-alpine AS build

RUN corepack enable

WORKDIR /app

# Copy workspace config files
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./

# Copy package sources
COPY packages/ packages/
COPY demo/ demo/

# Install dependencies
RUN pnpm install --frozen-lockfile

# Build musicxml-player package first, then demo
RUN pnpm --filter @virtuozo-io/musicxml-player build && pnpm --filter demo build

# Stage 2: Serve
FROM nginx:alpine

COPY --from=build /app/demo/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/nginx.conf

EXPOSE 8000

CMD ["nginx", "-g", "daemon off;"]
