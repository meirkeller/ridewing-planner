# Planner frontend

This is [GraphHopper Maps at ba8d256](https://github.com/graphhopper/graphhopper-maps/tree/ba8d256) with a Vite build and a RideWing QR transfer dialog. The upstream Apache 2.0 license and attribution are in [LICENSE.txt](LICENSE.txt) and [NOTICE.md](NOTICE.md).

The production build belongs at the planner origin root. The Go server serves the built assets, proxies requests to GraphHopper and receives temporary route transfers. Its GraphHopper server must supply a bike profile with elevation enabled. Plan by selecting points on the map or entering coordinates. The self-hosted planner leaves place search disabled.

## Build and test

From this directory, use Node 22.13 or newer and pnpm 12.31.0.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test --runInBand
pnpm exec playwright install chromium
pnpm test:browser
```

The browser test serves `dist/` via Vite preview and uses local fixtures for routing and transfer responses. The deployed service has its own smoke checks in the root README.
