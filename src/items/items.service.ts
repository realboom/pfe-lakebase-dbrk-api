import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ItemScore } from './item-score.entity.js';
import { Item } from './item.entity.js';

@Injectable()
export class ItemsService {
  constructor(
    @InjectRepository(Item) private readonly items: Repository<Item>,
    @InjectRepository(ItemScore) private readonly scores: Repository<ItemScore>,
  ) {}

  findItem(itemId: string): Promise<Item | null> {
    return this.items.findOneBy({ itemId });
  }

  findScores(itemId: string): Promise<ItemScore[]> {
    return this.scores.find({ where: { itemId }, order: { scoredOn: 'DESC' } });
  }

  /**
   * insert(), not save(): save() is an upsert in TypeORM and would silently overwrite an existing
   * item. insert() fails on a duplicate key (23505), which the controller turns into 409.
   */
  async createItem(input: { itemId: string; name: string; category?: string }): Promise<Item> {
    await this.items.insert(this.items.create({ ...input, category: input.category ?? null }));
    return this.items.findOneByOrFail({ itemId: input.itemId });
  }

  addScore(
    itemId: string,
    input: { scoreType: string; score: number; scoredOn: string; comments?: string },
  ): Promise<ItemScore> {
    return this.scores.save(this.scores.create({ itemId, ...input, comments: input.comments ?? null }));
  }

  /** Connectivity check: first item id (null when the table is empty). */
  async firstItemId(): Promise<string | null> {
    const [first] = await this.items.find({ select: { itemId: true }, order: { itemId: 'ASC' }, take: 1 });
    return first?.itemId ?? null;
  }
}
