import { defineConfig } from 'vite-plus'
export default defineConfig({
    lint: { plugins: ['typescript', 'react', 'unicorn', 'oxc'] },
    fmt: {
        printWidth: 120,
        tabWidth: 4,
        singleQuote: true,
        arrowParens: 'avoid',
        semi: false,
        ignorePatterns: ['dist/**', 'test-results/**', 'playwright-report/**', 'pnpm-lock.yaml'],
    },
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    build: {
        lib: {
            entry: 'src/inject.tsx',
            name: 'RideWing',
            formats: ['iife'],
            fileName: () => 'ridewing.js',
            cssFileName: 'ridewing',
        },
    },
})
