import type { NextFunction, Request, Response } from 'express';
import type { ZodTypeAny } from 'zod';
import { AppError } from '../lib/errors.js';

/** Validates and replaces req[source] with the parsed (typed, coerced) data. */
export const validate =
  (schema: ZodTypeAny, source: 'body' | 'query' | 'params' = 'body') =>
  (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      return next(new AppError(400, 'Validation failed', result.error.flatten().fieldErrors));
    }
    // req.query is a getter in Express 5-style typings; assign through defineProperty for safety
    Object.defineProperty(req, source, { value: result.data, writable: true, configurable: true });
    next();
  };
