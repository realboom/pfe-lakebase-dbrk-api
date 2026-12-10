import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import type { Item } from './item.entity.js';

/** NUMERIC comes back from Postgres as a string; convert it to a number for the API. */
const numeric = { to: (v: number) => v, from: (v: string | null) => (v === null ? null : Number(v)) };

/** Maps app.item_scores. */
@Entity({ schema: 'app', name: 'item_scores' })
export class ItemScore {
  @ApiProperty({ example: 1 })
  @PrimaryGeneratedColumn('identity', { name: 'score_id', type: 'bigint', generatedIdentity: 'ALWAYS' })
  scoreId: string;

  @ApiProperty({ example: 'ITEM-1001' })
  @Column({ name: 'item_id', type: 'varchar', length: 30 })
  itemId: string;

  @ApiProperty({ example: 'risk' })
  @Column({ name: 'score_type', type: 'varchar', length: 50 })
  scoreType: string;

  @ApiProperty({ example: 1.25 })
  @Column({ type: 'numeric', precision: 8, scale: 3, transformer: numeric })
  score: number;

  @ApiProperty({ example: '2026-01-15', description: 'Date (YYYY-MM-DD)' })
  @Column({ name: 'scored_on', type: 'date' })
  scoredOn: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @Column({ type: 'text', nullable: true })
  comments: string | null;

  @ManyToOne('Item', (item: Item) => item.scores)
  @JoinColumn({ name: 'item_id', referencedColumnName: 'itemId' })
  item?: Item;
}
