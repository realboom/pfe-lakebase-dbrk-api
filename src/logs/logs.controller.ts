import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { Ctx, type RequestContext } from '../request-context.js';
import { AppLog } from './app-log.entity.js';
import { AppLogService } from './app-log.service.js';

export class CreateLogDto {
  @IsString()
  @MaxLength(10_000)
  message: string;

  @IsOptional()
  @IsString()
  json?: string;
}

@ApiTags('Logs')
@Controller()
export class LogsController {
  constructor(private readonly logs: AppLogService) {}

  /** Writes a log entry. Send X-Correlation-Id to group entries; otherwise one is generated. */
  @Post('log')
  async insert(@Body() dto: CreateLogDto, @Ctx() ctx: RequestContext): Promise<{ id: string; correlationId: string }> {
    const id = await this.logs.write(ctx, dto.message, { json: dto.json });
    return { id, correlationId: ctx.correlationId };
  }

  @Get('logs')
  @ApiQuery({ name: 'correlationId', required: false })
  @ApiQuery({ name: 'limit', required: false, description: '1-500, default 50 (ignored with correlationId)' })
  @ApiOkResponse({ type: AppLog, isArray: true })
  list(@Query('correlationId') correlationId?: string, @Query('limit') limit?: string): Promise<AppLog[]> {
    if (correlationId?.trim()) return this.logs.byCorrelationId(correlationId.trim());
    const n = Math.min(Math.max(Number.parseInt(limit ?? '50', 10) || 50, 1), 500);
    return this.logs.recent(n);
  }
}
