module.exports = {
    preset: 'ts-jest',
    testEnvironment: 'jsdom',
    testMatch: ['<rootDir>/test/**/*.test.ts'],
    globals: {
        GIT_SHA: 'test',
    },
    moduleNameMapper: {
        '@/(.*)$': '<rootDir>/src/$1',
        config: '<rootDir>/test/graphhopperConfig.js',
    },
}
