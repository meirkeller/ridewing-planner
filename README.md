# RideWing Planner

Plan a cycling route in a browser and transfer the selected path to [RideWing](https://github.com/meirkeller/ride-wing) on iPhone. The Go proxy serves your existing GraphHopper Maps UI at `/maps/` and injects a Vite-built RideWing button. Existing planner URLs redirect there with all waypoints intact. The GraphHopper installation itself stays unchanged.

## Maps compatibility

Use a trusted upstream that serves Maps with a relative or same-origin routing API. Its scripts run on the planner origin. The [adapter](web/src/inject.tsx) reads the selected result from the rendered React list in [Maps ba8d256](https://github.com/graphhopper/graphhopper-maps/tree/ba8d256). These are private UI details. If the selected row and path cannot be matched, the button stays hidden. After upgrading Maps, run `cd web && PLANNER_URL=https://planner.example.org pnpm test:browser` to exercise its real UI with fixture routes and a mock transfer, then check a live route.

## Send a route

1. Open the planner and choose stops on the map. Select the route you want to ride.
2. Choose **Send to RideWing**, enter a route name, and generate the QR code.
3. In RideWing, open Routes and scan the code. You can also paste the link or use iPhone Camera and tap **Open in RideWing** on the landing page.
4. Check the server address before downloading. Review the route and save it to your local library.

Both devices need access to the planner during transfer. The phone checks the original geometry and instructions without recalculating. Unsupported maneuvers can leave you with route-line guidance. Saving a new version generates a new link. There is no ongoing sync.

## Import a GPX file

Choose **Import GPX** below the waypoint fields. The browser reads up to 16 MiB and 50,000 points locally. Select one route or track segment at a time. Segments shorter than 10 metres and standalone waypoints are skipped.

- **Send to RideWing** transfers the original point sequence via QR. The app displays a continuous line and uses elevation when the profile is complete and valid. Sparse route points connect directly. Turn cues, timestamps and GPX extensions are omitted.
- **Edit in planner** opens a new tab. GraphHopper calculates a bike route through up to 24 representative stops. Check the new path before sending it, especially on trails or outside the routing region.

## Run on a private network

You need a GraphHopper server with a bike profile and compatible path details. It must be reachable from the container. This project does not bundle regional graph data. The browser also contacts the configured map tile provider. Check the provider's usage terms before deploying.

```sh
export PUBLIC_URL=https://planner.example.org
export GRAPHHOPPER_URL=http://graphhopper:8989
docker compose up --build -d
```

Replace the examples with your own origins. Put a trusted HTTPS reverse proxy in front of 127.0.0.1:8080, preserving the request path and origin. Serve the planner at the domain root. Set the optional ROUTE_TTL to a Go duration from 1s to 24h (default 15m). The nonroot process runs as 65532 and needs a writable DATA_DIR (default /data). GET /healthz is the liveness endpoint.

**Keep access private.** There are no accounts. Anyone with network access can submit routes and use routing resources. Anyone holding a link can download its route until expiry, including after a successful import. Disable request path logging for transfer and landing URLs at your ingress and exclude temporary storage from backups. TLS protects transport. Route names, geometry and instructions are stored in plaintext SQLite. The server stores a hash of the random token, checks expiry on every read and purges expired rows at startup and once per minute. Plan for additional storage for SQLite journals and free pages. Use appropriate ingress limits and access controls before broader deployment.

## Transfer protocol

- GET /maps/ injects the extension and GET /maps/... serves upstream assets.
- POST /route and GET /info forward to the configured GraphHopper origin.
- POST /api/routes accepts JSON up to 8 MiB. The version 1 envelope contains a name (1–120 characters) and exactly one selected GraphHopper path with decoded LineString coordinates in longitude, latitude and optional elevation order, plus instructions. Maximum 50,000 positions.
- HTTP 201 returns url and expiresAt (UTC). The QR encodes the HTTPS landing URL /r/{token}. The token is 32 random bytes encoded as 43 unpadded base64url characters.
- GET /api/routes/{token} returns the original JSON or HTTP 404 for unknown and expired links. No route listing is available. Active storage is capped at 128 MiB and 1,000 transfers.
- The landing page links to ridewing://import?url= followed by the percent-encoded HTTPS link. Self-hosted domains need no Apple association file.

## Development

Build the web assets before compiling Go because the binary embeds web/dist. Use Node 26, pnpm 12.31.0 and Go 1.27.

```sh
(cd web && pnpm install --frozen-lockfile && pnpm build)
go test ./...
go vet ./...
DATA_DIR="$(mktemp -d)" go run .
```

From `web/`, run `pnpm lint` and `pnpm format:check` for the same Vite+ checks as CI. Use `pnpm format` to apply formatting. Both tools use `web/vite.config.mts` and the project-local Vite+ dependency.

The server uses the same two origin variables as Compose. The Docker build cross-compiles for the selected platform using pure Go SQLite.

## Deployment checks

Run these from a device with private DNS and certificate trust configured. The second command should list the bike profile.

```sh
curl --fail "$PUBLIC_URL/healthz"
curl --fail "$PUBLIC_URL/info"
```

Choose two nearby points within the server's routing region. Create a QR code and scan it from **Routes → Add route → Scan route QR code**. Check the address, distance and shape before saving. With a short test TTL, confirm an expired code produces an error and the saved route is still available offline. Use [the browser test](web/e2e/routeTransfer.spec.ts) for deterministic alternative-route and retry coverage.
