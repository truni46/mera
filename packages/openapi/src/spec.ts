import { z } from 'zod';

const userSchema = z.object({
  id: z.string(),
  email: z.string(),
  fullName: z.string().nullable(),
});

const conversationSchema = z.object({
  id: z.string(),
  title: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const messageSchema = z.object({
  id: z.string(),
  role: z.string(),
  content: z.string(),
  createdAt: z.string(),
});

const PAGE_PARAMS = [
  { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 200 } },
  { name: 'cursor', in: 'query', required: false, schema: { type: 'string' } },
];

function jsonResponse(schema: Record<string, unknown>): Record<string, unknown> {
  return { description: 'OK', content: { 'application/json': { schema } } };
}

function pageSchema(itemRef: string): Record<string, unknown> {
  return {
    type: 'object',
    properties: {
      success: { const: true },
      data: {
        type: 'object',
        properties: {
          items: { type: 'array', items: { $ref: itemRef } },
          nextCursor: { type: ['string', 'null'] },
        },
      },
      timestamp: { type: 'string' },
    },
  };
}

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
        Conversation: z.toJSONSchema(conversationSchema),
        Message: z.toJSONSchema(messageSchema),
      },
    },
    paths: {
      '/health': {
        get: {
          summary: 'Health check',
          description: 'Reports whether the API and its database are reachable.',
          security: [],
          responses: { '200': { description: 'Reachable' }, '503': { description: 'Unreachable' } },
        },
      },
      '/me': {
        get: {
          summary: 'Current user',
          responses: {
            '200': jsonResponse({ $ref: '#/components/schemas/User' }),
            '401': { description: 'Missing or invalid API key' },
          },
        },
      },
      '/conversations': {
        get: {
          summary: 'List conversations',
          parameters: PAGE_PARAMS,
          responses: {
            '200': jsonResponse(pageSchema('#/components/schemas/Conversation')),
          },
        },
      },
      '/conversations/{id}': {
        get: {
          summary: 'Get a conversation',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: {
            '200': jsonResponse({ $ref: '#/components/schemas/Conversation' }),
            '404': { description: 'Not found' },
          },
        },
      },
      '/conversations/{id}/messages': {
        get: {
          summary: 'List a conversation\u2019s messages',
          parameters: [
            { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
            ...PAGE_PARAMS,
          ],
          responses: {
            '200': jsonResponse(pageSchema('#/components/schemas/Message')),
            '404': { description: 'Not found' },
          },
        },
      },
    },
  };
}
