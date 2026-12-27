import { defineConfig } from 'vite-plus';
export default defineConfig({
    lint: { plugins: ['typescript', 'react', 'unicorn', 'oxc'], rules: { curly: ['error', 'all'] } },
    fmt: {
        printWidth: 120,
        tabWidth: 4,
        singleQuote: true,
        arrowParens: 'avoid',
        semi: true,
        trailingComma: 'all',
        ignorePatterns: [
            '.github/**',
            'README.md',
            'compose.yaml',
            '**/dist/**',
            '**/test-results/**',
            '**/playwright-report/**',
            'pnpm-lock.yaml',
            '**/node_modules/**',
        ],
    },
});
