import { z } from 'zod';

export const registerBody = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  fullName: z.string().optional(),
});

export type RegisterBody = z.infer<typeof registerBody>;
