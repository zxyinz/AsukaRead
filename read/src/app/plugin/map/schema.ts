const coordinate_schema = {
    type: 'object', properties: {
        lat: { type: 'number', minimum: -90, maximum: 90 },
        lng: { type: 'number', minimum: -180, maximum: 180 },
    }, required: ['lat', 'lng'], additionalProperties: false,
};

export const map_schema: Record<string, unknown> = {
    type: 'object', properties: {
        title: { type: 'string', minLength: 1 },
        center: coordinate_schema,
        zoom: { type: 'number', minimum: 0, maximum: 22 },
        locations: { type: 'array', items: {
            type: 'object', properties: {
                id: { type: 'string', minLength: 1 },
                label: { type: 'string', minLength: 1 },
                icon: { type: 'string', minLength: 1 },
                position: coordinate_schema,
                description: { type: 'string' },
            }, required: ['id', 'label', 'position'], additionalProperties: false,
        } },
        paths: { type: 'array', items: {
            type: 'object', properties: {
                id: { type: 'string', minLength: 1 },
                label: { type: 'string' },
                points: { type: 'array', minItems: 2, items: coordinate_schema },
                color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
            }, required: ['id', 'points'], additionalProperties: false,
        } },
    }, required: ['title', 'center', 'zoom', 'locations'], additionalProperties: false,
};
