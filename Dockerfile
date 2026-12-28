# syntax=docker/dockerfile:1
FROM --platform=$BUILDPLATFORM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS web
WORKDIR /src
RUN npm install --global --ignore-scripts pnpm@12.30.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml nx.json tsconfig.base.json vite.config.ts ./
COPY apps/web apps/web
COPY apps/web-e2e/package.json apps/web-e2e/
COPY docs/package.json docs/
RUN pnpm install --frozen-lockfile --ignore-scripts --filter @unifiarr/web... \
  && cd apps/web && pnpm exec vp build

FROM --platform=$BUILDPLATFORM golang:1.27-alpine@sha256:8a75a689dd0c842764e6df05ff6d8a06fd2c2824f3668352f747bef28e6b39fa AS server
ARG TARGETOS TARGETARCH
WORKDIR /src
COPY apps/server .
COPY --from=web /src/apps/web/dist/ internal/web/dist/
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH GOWORK=off \
  go build -trimpath -ldflags='-s -w' -o /unifiarr ./cmd/unifiarr \
  && mkdir /data

FROM gcr.io/distroless/static-debian13:nonroot@sha256:8ce6dd87e9823c5b48dcfb2c8604714ccb351ce59607327bcc4957448da279b5
LABEL org.opencontainers.image.source="https://github.com/BreizhHardware/Unifiarr" \
      org.opencontainers.image.licenses="GPL-3.0-only"
COPY --from=server /unifiarr /unifiarr
# Writable by the unprivileged user, and copied into a new volume.
COPY --from=server --chown=nonroot:nonroot /data /data
ENV UNIFIARR_DATA_DIR=/data
EXPOSE 8080
ENTRYPOINT ["/unifiarr"]
