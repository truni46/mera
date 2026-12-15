import { router } from '@mera/trpc';
import { agentRouter } from './agent';
import { aiProviderRouter } from './aiProvider';
import { apiKeyRouter } from './apiKey';
import { chatRouter } from './chat';
import { knowledgeRouter } from './knowledge';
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
});

export type AppRouter = typeof appRouter;
