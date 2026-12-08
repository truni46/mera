import { pino } from 'pino';

/** Structured logger shared by every server/package consumer. */
export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  base: undefined,
});
