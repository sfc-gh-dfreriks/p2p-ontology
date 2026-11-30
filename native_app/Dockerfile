# syntax=docker/dockerfile:1
# Procure to Pay Ontology Native App container: the static client build (VITE_STATIC=1, the baked snapshot in
# client/public/data) served by nginx on port 8080. Build context: the repository root (tools/native_app.py build).
FROM node:20-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json ./client/package.json
COPY server/package.json ./server/package.json
RUN npm ci --workspace client --include-workspace-root
COPY client ./client
RUN cd client && VITE_STATIC=1 BASE_PATH=/ npx vite build --outDir dist-static

FROM nginx:1.27-alpine
COPY native_app/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/client/dist-static /usr/share/nginx/html
EXPOSE 8080
