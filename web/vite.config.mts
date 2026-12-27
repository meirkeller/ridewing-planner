import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import svgr from 'vite-plugin-svgr'

const project = fileURLToPath(new URL('.', import.meta.url))
const require = createRequire(import.meta.url)
const mapLibreDirectory = join(require.resolve('maplibre-gl/package.json'), '..', 'dist')
const workerModules = ['maplibre-gl-worker.mjs', 'maplibre-gl-shared.mjs']

// The worker imports the shared module by relative path, so serve both files side by side.
function mapLibreWorkerAssets(): Plugin {
    const sources = new Map(workerModules.map(name => [name, readFileSync(join(mapLibreDirectory, name))]))
    return {
        name: 'maplibre-worker-assets',
        configureServer(server) {
            server.middlewares.use((request, response, next) => {
                const name = request.url?.split('?')[0].slice(1)
                const source = name && sources.get(name)
                if (!source) return next()
                response.setHeader('Content-Type', 'text/javascript; charset=utf-8')
                response.end(source)
            })
        },
        generateBundle() {
            for (const [fileName, source] of sources) {
                this.emitFile({ type: 'asset', fileName, source })
            }
        },
    }
}

export default defineConfig({
    plugins: [react(), svgr(), mapLibreWorkerAssets()],
    resolve: {
        alias: {
            '@': join(project, 'src'),
            config: join(project, 'src/plannerConfig.ts'),
        },
    },
    define: {
        GIT_SHA: JSON.stringify('ba8d256'),
    },
    server: {
        proxy: {
            '/info': 'http://127.0.0.1:8080',
            '/route': 'http://127.0.0.1:8080',
            '/api/routes': 'http://127.0.0.1:8080',
        },
    },
})
