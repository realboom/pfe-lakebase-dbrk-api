import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Column, CreateDateColumn, Entity, OneToMany, PrimaryColumn } from 'typeorm';
import type { ItemScore } from './item-score.entity.js';

/** Maps app.items. Tables are created by SQL migrations (db/migrations), never by TypeORM. */
@Entity({ schema: 'app', name: 'items' })
export class Item {
  @ApiProperty({ example: 'ITEM-1001' })
  @PrimaryColumn({ name: 'item_id', type: 'varchar', length: 30 })
  itemId: string;

  @ApiProperty({ example: 'Alpha sample' })
  @Column({ type: 'varchar', length: 200 })
  name: string;

  @ApiPropertyOptional({ example: 'standard', nullable: true, type: String })
  @Column({ type: 'varchar', length: 50, nullable: true })
  category: string | null;

  @ApiProperty({ example: 'active' })
  @Column({ type: 'varchar', length: 20, default: 'active' })
  status: string;

  @ApiProperty()
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @OneToMany('ItemScore', (score: ItemScore) => score.item)
  scores?: ItemScore[];
}
