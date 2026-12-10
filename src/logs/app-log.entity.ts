import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Maps app.app_logs. */
@Entity({ schema: 'app', name: 'app_logs' })
export class AppLog {
  @ApiProperty({ example: '1', description: 'BIGINT, returned as a string' })
  @PrimaryGeneratedColumn('identity', { type: 'bigint', generatedIdentity: 'ALWAYS' })
  id: string;

  @ApiProperty()
  @CreateDateColumn({ name: 'date_of_entry', type: 'timestamptz' })
  dateOfEntry: Date;

  @ApiProperty()
  @Column({ name: 'correlation_id', type: 'varchar', length: 50 })
  correlationId: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @Column({ name: 'item_id', type: 'varchar', length: 30, nullable: true })
  itemId: string | null;

  @ApiProperty({ example: 'Information' })
  @Column({ type: 'varchar', length: 16, default: 'Information' })
  level: string;

  @ApiProperty()
  @Column({ type: 'text' })
  message: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  @Column({ type: 'text', nullable: true })
  json: string | null;

  @ApiPropertyOptional({ nullable: true, type: String, description: 'Databricks identity that called the API' })
  @Column({ name: 'requested_by', type: 'varchar', length: 255, nullable: true })
  requestedBy: string | null;
}
