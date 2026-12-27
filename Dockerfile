FROM --platform=$BUILDPLATFORM node:26-bookworm-slim AS frontend
WORKDIR /web
RUN npm install -g pnpm@12.31.0
COPY web/package.json web/pnpm-lock.yaml web/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY web/ .
RUN pnpm build

FROM --platform=$BUILDPLATFORM golang:1.27-bookworm AS backend
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
COPY --from=frontend /web/dist ./web/dist
RUN go test .
ARG TARGETOS TARGETARCH
RUN CGO_ENABLED=0 GOOS=$TARGETOS GOARCH=$TARGETARCH go build -trimpath -ldflags="-s -w" -o /planner . && mkdir /data

FROM scratch
COPY --from=backend /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/
COPY --from=backend --chown=65532:65532 /data /data
COPY --from=backend /planner /planner
ENV GOMEMLIMIT=160MiB
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/planner"]
