import { Hono } from 'hono';
import { agentWebapi } from './agent';
import { asyncApi } from './async';
import { chatWebapi } from './chat';
import { connectorWebapi } from './connector';
import { knowledgeWebapi } from './knowledge';
import { memoryWebapi } from './memory';
import { modelsWebapi } from './models';

// REST surface for things that do not fit tRPC: SSE chat streaming, file
// upload/download, health, webhooks.
export const webapi = new Hono();

webapi.get('/health', (c) => c.json({ status: 'ok', surface: 'webapi' }));

// SSE chat turn (`api/webapi/chat/index.ts`).
webapi.route('/chat', chatWebapi);

// Provider model catalog, all model kinds (`api/webapi/models/index.ts`).
webapi.route('/models', modelsWebapi);

// Connector OAuth callback shared by native connectors and MCP.
webapi.route('/connectors', connectorWebapi);

// Agent run loop, JSON + SSE (`api/webapi/agent/index.ts`).
webapi.route('/agents', agentWebapi);

// Multipart upload + document download (`api/webapi/knowledge/index.ts`).
webapi.route('/knowledge', knowledgeWebapi);

// Memory Agent chat (SSE) (`api/webapi/memory/index.ts`).
webapi.route('/memory', memoryWebapi);

// Server-to-server async router for the knowledge pipeline. See `async.ts`.
webapi.route('/async', asyncApi);
