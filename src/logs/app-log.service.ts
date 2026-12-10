import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { RequestContext } from '../request-context.js';
import { AppLog } from './app-log.entity.js';

@Injectable()
export class AppLogService {
  constructor(@InjectRepository(AppLog) private readonly logs: Repository<AppLog>) {}

  async write(
    ctx: RequestContext,
    message: string,
    options: { itemId?: string; level?: string; json?: string | null } = {},
  ): Promise<string> {
    const saved = await this.logs.save(
      this.logs.create({
        correlationId: ctx.correlationId,
        requestedBy: ctx.caller,
        itemId: options.itemId ?? null,
        level: options.level ?? 'Information',
        message,
        json: options.json ?? null,
      }),
    );
    return saved.id;
  }

  byCorrelationId(correlationId: string): Promise<AppLog[]> {
    return this.logs.find({ where: { correlationId }, order: { id: 'ASC' } });
  }

  recent(limit: number): Promise<AppLog[]> {
    return this.logs.find({ order: { id: 'DESC' }, take: limit });
  }
}
