import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HealthController } from './health/health.controller.js';
import { ItemScore } from './items/item-score.entity.js';
import { Item } from './items/item.entity.js';
import { ItemsController } from './items/items.controller.js';
import { ItemsService } from './items/items.service.js';
import { LakebaseModule } from './lakebase/lakebase.module.js';
import { AppLog } from './logs/app-log.entity.js';
import { AppLogService } from './logs/app-log.service.js';
import { LogsController } from './logs/logs.controller.js';

@Module({
  imports: [LakebaseModule, TypeOrmModule.forFeature([Item, ItemScore, AppLog])],
  controllers: [HealthController, ItemsController, LogsController],
  providers: [ItemsService, AppLogService],
})
export class AppModule {}
