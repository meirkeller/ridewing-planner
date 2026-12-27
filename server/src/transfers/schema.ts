// GeoJSON positions are longitude, latitude, and optional elevation.
const coordinate = {
    type: 'array',
    minItems: 2,
    maxItems: 3,
    items: [
        { type: 'number', minimum: -180, maximum: 180 },
        { type: 'number', minimum: -90, maximum: 90 },
        { type: 'number' },
    ],
};

const lineString = {
    type: 'object',
    required: ['type', 'coordinates'],
    properties: {
        type: { const: 'LineString' },
        coordinates: { type: 'array', minItems: 2, maxItems: 50_000, items: coordinate },
    },
};

const routePath = {
    type: 'object',
    required: ['points'],
    properties: {
        points: lineString,
        instructions: { type: 'array' },
    },
};

export const transferBodySchema = {
    type: 'object',
    required: ['version', 'name', 'paths'],
    properties: {
        version: { const: 1 },
        name: { type: 'string', maxLength: 120, pattern: '\\S' },
        paths: { type: 'array', minItems: 1, maxItems: 1, items: routePath },
    },
};
