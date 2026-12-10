import { Controller, Get, InternalServerErrorException, Logger } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { readFileSync } from 'node:fs';
import { DataSource } from 'typeorm';
import { ItemsService } from '../items/items.service.js';
import { AppLogService } from '../logs/app-log.service.js';
import { Ctx, type RequestContext } from '../request-context.js';

const VERSION: string = (() => {
  try {
    return JSON.parse(readFileSync('package.json', 'utf8')).version ?? 'unknown';
  } catch {
    return 'unknown';
  }
})();

@ApiTags('Health')
@Controller()
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(
    private readonly items: ItemsService,
    private readonly logs: AppLogService,
    private readonly dataSource: DataSource,
  ) {}

  /** App version; doesn't touch the database. Used by the post-deploy smoke test. */
  @Get('version')
  version(): { version: string } {
    return { version: VERSION };
  }

  /** Connects to Lakebase as the service principal and reads one row. */
  @Get('test-lakebase')
  async testLakebase(@Ctx() ctx: RequestContext): Promise<{ connectedAs: string; firstItemId: string | null }> {
    try {
      const [{ current_user }] = await this.dataSource.query('SELECT current_user');
      const firstItemId = await this.items.firstItemId();
      await this.logs.write(ctx, 'TestLakebaseConnection succeeded');
      return { connectedAs: current_user, firstItemId };
    } catch (err) {
      this.logger.error(`[${ctx.correlationId}] Lakebase connection test failed`, err as Error);
      throw new InternalServerErrorException(`Error testing Lakebase connection: ${(err as Error).message}`);
    }
  }
}
