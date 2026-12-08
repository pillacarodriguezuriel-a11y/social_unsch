import { Request, Response, NextFunction } from 'express';
import { getAuthenticatedUserId } from '../../middlewares/auth.middleware';
import { parseOrThrow } from '../../shared/errors/AppError';
import { parseOptionalPositiveInt, parseOptionalString } from '../../shared/utils/query';
import { MarketplaceService } from './marketplace.service';
import {
  createMarketplaceItemSchema,
  marketplaceItemIdSchema,
  reportMarketplaceItemSchema,
  updateMarketplaceItemSchema,
} from './marketplace.validators';

export class MarketplaceController {
  constructor(private readonly service: MarketplaceService = new MarketplaceService()) {}

  list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const mine = req.query.mine === 'true';
      const result = await this.service.listItems({
        category: parseOptionalString(req.query.category),
        status: parseOptionalString(req.query.status),
        condition: parseOptionalString(req.query.condition),
        q: parseOptionalString(req.query.q),
        sellerId: mine ? getAuthenticatedUserId(req) : undefined,
        page: parseOptionalPositiveInt(req.query.page, 1),
        limit: parseOptionalPositiveInt(req.query.limit, 20),
      });
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  detail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const itemId = parseOrThrow(marketplaceItemIdSchema, req.params.item_id);
      const item = await this.service.getItemById(itemId);
      res.status(200).json({ data: item });
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const parsed = parseOrThrow(createMarketplaceItemSchema, req.body);
      const item = await this.service.createItem({ sellerId: userId, ...parsed });
      res.status(201).json({ success: true, data: item });
    } catch (error) {
      next(error);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const itemId = parseOrThrow(marketplaceItemIdSchema, req.params.item_id);
      const parsed = parseOrThrow(updateMarketplaceItemSchema, req.body);
      const item = await this.service.updateItem(itemId, userId, parsed);
      res.status(200).json({ success: true, data: item });
    } catch (error) {
      next(error);
    }
  };

  remove = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const itemId = parseOrThrow(marketplaceItemIdSchema, req.params.item_id);
      const result = await this.service.deleteItem(itemId, userId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  };

  report = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = getAuthenticatedUserId(req);
      const itemId = parseOrThrow(marketplaceItemIdSchema, req.params.item_id);
      const parsed = parseOrThrow(reportMarketplaceItemSchema, req.body);
      const report = await this.service.reportItem(itemId, userId, parsed.reason, parsed.details);
      res.status(201).json({ success: true, message: 'Reporte registrado.', data: report });
    } catch (error) {
      next(error);
    }
  };
}
