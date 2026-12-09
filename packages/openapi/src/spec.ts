import { z } from 'zod';

const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  fullName: z.string().nullable(),
});

/**
 * Builds the OpenAPI 3.1 document. Route schemas come from zod and are converted
 * with `z.toJSONSchema`, so the spec and the runtime validation share one source.
 */
export function openApiDocument(): Record<string, unknown> {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Mera Public API',
      version: '1.0.0',
      description: 'Public REST surface of Mera at /api/v1.',
    },
    servers: [{ url: '/api/v1' }],
    security: [{ ApiKeyAuth: [] }],
    components: {
      securitySchemes: {
        ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'X-API-Key' },
      },
      schemas: {
        User: z.toJSONSchema(userSchema),
      },
    },
    paths: {
      '/health': {
        get: {
          summary: 'Health check',
          description: 'Reports whether the API and its database are reachable.',
          security: [],
          responses: {
            '200': { description: 'Reachable' },
            '503': { description: 'Database is not reachable' },
          },
        },
      },
      '/me': {
        get: {
          summary: 'Current user',
          description: 'Returns the account the API key belongs to.',
          responses: {
            '200': {
              description: 'The current user',
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/User' } },
              },
            },
            '401': { description: 'Missing or invalid API key' },
          },
        },
      },
    },
  };
}
