import type { Request } from 'express';

/**
 * Express 5 types a param as `string | string[]` because a pattern can repeat
 * one. No route here does, so this narrows to a plain string.
 */
export function pathParam(req: Request, name: string): string {
  const value = req.params[name];
  return typeof value === 'string' ? value : '';
}
