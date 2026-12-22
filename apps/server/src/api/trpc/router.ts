import { router } from '@mera/trpc';
import { adminRouter } from './admin';
import { agentRouter } from './agent';
import { aiProviderRouter } from './aiProvider';
import { apiKeyRouter } from './apiKey';
import { chatRouter } from './chat';
import { connectorRouter } from './connector';
import { knowledgeRouter } from './knowledge';
import { marketplaceRouter } from './marketplace';
import { memoryRouter } from './memory';
import { userRouter } from './user';

/** Root router; capability routers merge here as they are ported (Phase 5). */
export const appRouter = router({
  user: userRouter,
  chat: chatRouter,
  knowledge: knowledgeRouter,
  agent: agentRouter,
  memory: memoryRouter,
  apiKey: apiKeyRouter,
  aiProvider: aiProviderRouter,
  connector: connectorRouter,
  marketplace: marketplaceRouter,
  admin: adminRouter,
});

export type AppRouter = typeof appRouter;
