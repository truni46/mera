import { z } from 'zod';
import { ContentTypes } from '@mera/agent-runtime';

const messagePartSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal(ContentTypes.TEXT), text: z.string() }),
  z.object({
    type: z.literal(ContentTypes.IMAGE_URL),
    image_url: z.object({ url: z.string() }),
  }),
  z.object({ type: z.literal(ContentTypes.THINK), think: z.string() }),
  z.object({
    type: z.literal(ContentTypes.TOOL_CALL),
    id: z.string(),
    name: z.string(),
    args: z.record(z.string(), z.unknown()),
  }),
  z.object({
    type: z.literal(ContentTypes.TOOL_RESULT),
    toolCallId: z.string(),
    name: z.string().optional(),
    content: z.string(),
    isError: z.boolean().optional(),
  }),
]);

export const agentMessageSchema = z.object({
  role: z.enum(['user', 'assistant', 'system', 'tool']),
  content: z.union([z.string(), z.array(messagePartSchema)]),
  toolCallId: z.string().optional(),
  name: z.string().optional(),
  isError: z.boolean().optional(),
});
