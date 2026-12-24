import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';

export function parseBody<Schema extends z.ZodTypeAny>(
  schema: Schema,
  body: unknown,
  res: Response
): z.output<Schema> | null {
  const result = schema.safeParse(body);
  if (!result.success) {
    res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: 'Request payload failed validation',
      issues: result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message
      }))
    });
    return null;
  }
  return result.data as z.output<Schema>;
}

export function asyncRoute(
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    handler(req, res, next).catch(next);
  };
}
