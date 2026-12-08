# syntax=docker/dockerfile:1
# ApplyAlter web app (Next.js, standalone build). The browser only talks to this; /api/* is forwarded to the API.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
# public/ (static files) may not exist in the repo; the final stage copies it, so make sure it does.
RUN mkdir -p public
# Where the API is, seen from this container. Next.js fixes rewrites at build time, so it's a build argument.
ARG BACKEND_URL=http://backend:8000
# The public address (page metadata, sitemap, share previews) and the Chrome Web Store link are also fixed at
# build time (NEXT_PUBLIC_*), so they are build arguments too. docker-compose.yml passes them.
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000
ARG NEXT_PUBLIC_CHROME_STORE_URL=
ENV BACKEND_URL=$BACKEND_URL NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL \
    NEXT_PUBLIC_CHROME_STORE_URL=$NEXT_PUBLIC_CHROME_STORE_URL NEXT_TELEMETRY_DISABLED=1
RUN --mount=type=cache,target=/app/.next/cache npm run build

FROM node:22-alpine
WORKDIR /app
ARG BACKEND_URL=http://backend:8000
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 BACKEND_URL=$BACKEND_URL
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
# The server writes its page cache to .next/cache while running; the copies above are owned by root.
RUN mkdir -p .next/cache && chown -R node:node .next
USER node
EXPOSE 3000
CMD ["node", "server.js"]
