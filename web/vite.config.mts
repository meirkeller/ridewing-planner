import { defineConfig } from 'vite';
export default defineConfig({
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
});
