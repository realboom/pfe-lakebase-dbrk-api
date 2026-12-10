import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';

export interface RequestContext {
  correlationId: string;
  /** Databricks identity of the caller, forwarded by Databricks Apps (null when run locally). */
  caller: string | null;
}

export function requestContext(req: Request): RequestContext {
  const header = (name: string) => {
    const v = req.headers[name];
    return (Array.isArray(v) ? v[0] : v)?.trim() || null;
  };
  return {
    correlationId: header('x-correlation-id')?.slice(0, 50) ?? randomUUID(),
    caller: header('x-forwarded-email') ?? header('x-forwarded-preferred-username') ?? header('x-forwarded-user'),
  };
}

/** Controller parameter: `@Ctx() ctx: RequestContext`. */
export const Ctx = createParamDecorator((_: unknown, context: ExecutionContext) =>
  requestContext(context.switchToHttp().getRequest<Request>()),
);
