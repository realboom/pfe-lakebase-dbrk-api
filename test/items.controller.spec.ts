import { NotFoundException } from '@nestjs/common';
import { ItemsController } from '../src/items/items.controller.js';
import type { ItemsService } from '../src/items/items.service.js';
import type { AppLogService } from '../src/logs/app-log.service.js';

const ctx = { correlationId: 'c-1', caller: 'someone@example.com' };

function build(item: unknown) {
  const items = { findItem: vi.fn().mockResolvedValue(item), findScores: vi.fn().mockResolvedValue([]) };
  const logs = { write: vi.fn().mockResolvedValue('1') };
  return {
    controller: new ItemsController(items as unknown as ItemsService, logs as unknown as AppLogService),
    logs,
  };
}

describe('ItemsController', () => {
  it('returns the item and logs the caller', async () => {
    const { controller, logs } = build({ itemId: 'ITEM-1001' });
    await expect(controller.getItem('ITEM-1001', ctx)).resolves.toEqual({ itemId: 'ITEM-1001' });
    expect(logs.write).toHaveBeenCalledWith(ctx, 'Item fetched', { itemId: 'ITEM-1001' });
  });

  it('404s an unknown item', async () => {
    const { controller } = build(null);
    await expect(controller.getItem('NOPE', ctx)).rejects.toBeInstanceOf(NotFoundException);
  });
});
