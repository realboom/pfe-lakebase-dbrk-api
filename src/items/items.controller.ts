import { Body, ConflictException, Controller, Get, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiNotFoundResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { IsDateString, IsNumber, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { QueryFailedError } from 'typeorm';
import { AppLogService } from '../logs/app-log.service.js';
import { Ctx, type RequestContext } from '../request-context.js';
import { ItemScore } from './item-score.entity.js';
import { Item } from './item.entity.js';
import { ItemsService } from './items.service.js';

export class CreateItemDto {
  @Matches(/^[A-Za-z0-9-]{1,30}$/)
  itemId: string;

  @IsString()
  @MaxLength(200)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(50)
  category?: string;
}

export class CreateScoreDto {
  @IsString()
  @MaxLength(50)
  scoreType: string;

  @IsNumber({ maxDecimalPlaces: 3 })
  score: number;

  @IsDateString({ strict: true })
  scoredOn: string;

  @IsOptional()
  @IsString()
  comments?: string;
}

const isUniqueViolation = (err: unknown) =>
  err instanceof QueryFailedError && (err.driverError as { code?: string })?.code === '23505';

@ApiTags('Items')
@Controller('items')
export class ItemsController {
  constructor(
    private readonly items: ItemsService,
    private readonly logs: AppLogService,
  ) {}

  @Get(':itemId')
  @ApiOkResponse({ type: Item })
  @ApiNotFoundResponse()
  async getItem(@Param('itemId') itemId: string, @Ctx() ctx: RequestContext): Promise<Item> {
    const item = await this.items.findItem(itemId);
    await this.logs.write(ctx, item ? 'Item fetched' : 'Item not found', { itemId });
    if (!item) throw new NotFoundException(`Item ${itemId} not found`);
    return item;
  }

  @Get(':itemId/scores')
  @ApiOkResponse({ type: ItemScore, isArray: true })
  async getScores(@Param('itemId') itemId: string, @Ctx() ctx: RequestContext): Promise<ItemScore[]> {
    const scores = await this.items.findScores(itemId);
    await this.logs.write(ctx, `Fetched ${scores.length} scores`, { itemId });
    return scores;
  }

  @Post()
  @ApiCreatedResponse({ type: Item })
  async createItem(@Body() dto: CreateItemDto, @Ctx() ctx: RequestContext): Promise<Item> {
    try {
      const item = await this.items.createItem(dto);
      await this.logs.write(ctx, 'Item created', { itemId: item.itemId });
      return item;
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictException(`Item ${dto.itemId} already exists`);
      throw err;
    }
  }

  @Post(':itemId/scores')
  @ApiCreatedResponse({ type: ItemScore })
  @ApiNotFoundResponse()
  async addScore(
    @Param('itemId') itemId: string,
    @Body() dto: CreateScoreDto,
    @Ctx() ctx: RequestContext,
  ): Promise<ItemScore> {
    if (!(await this.items.findItem(itemId))) throw new NotFoundException(`Item ${itemId} not found`);
    const score = await this.items.addScore(itemId, dto);
    await this.logs.write(ctx, 'Score added', { itemId });
    return score;
  }
}
