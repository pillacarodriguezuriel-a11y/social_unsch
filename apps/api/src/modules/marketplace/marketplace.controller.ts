import { Request, Response, NextFunction } from 'express';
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
      const page = req.query.page ? Number(req.query.page) : 1;
      const limit = req.query.limit ? Number(req.query.limit) : 20;
      const mine = req.query.mine === 'true';

      const result = await this.service.listItems({
        category: typeof req.query.category === 'string' && req.query.category ? req.query.category : undefined,
        status: typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined,
        condition: typeof req.query.condition === 'string' && req.query.condition ? req.query.condition : undefined,
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        sellerId: mine ? req.user?.user_id : undefined,
        page: Number.isFinite(page) ? page : 1,
        limit: Number.isFinite(limit) ? limit : 20,
      });

      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  };

  detail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const idCheck = marketplaceItemIdSchema.safeParse(req.params.item_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const item = await this.service.getItemById(idCheck.data);
      res.status(200).json({ data: item });
    } catch (error) {
      next(error);
    }
  };

  create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const parsed = createMarketplaceItemSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: true,
          message: parsed.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const item = await this.service.createItem({
        sellerId: userId,
        ...parsed.data,
      });
      res.status(201).json({ success: true, data: item });
    } catch (error) {
      next(error);
    }
  };

  update = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const idCheck = marketplaceItemIdSchema.safeParse(req.params.item_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const parsed = updateMarketplaceItemSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: true,
          message: parsed.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const item = await this.service.updateItem(idCheck.data, userId, parsed.data);
      res.status(200).json({ success: true, data: item });
    } catch (error) {
      next(error);
    }
  };

  remove = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const idCheck = marketplaceItemIdSchema.safeParse(req.params.item_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const result = await this.service.deleteItem(idCheck.data, userId);
      res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  };

  report = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const userId = req.user?.user_id;
      if (!userId) {
        res.status(401).json({ error: true, message: 'No autenticado.', code: 'ERR_AUTH_UNAUTHORIZED' });
        return;
      }
      const idCheck = marketplaceItemIdSchema.safeParse(req.params.item_id);
      if (!idCheck.success) {
        res.status(400).json({
          error: true,
          message: idCheck.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const parsed = reportMarketplaceItemSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: true,
          message: parsed.error.issues[0].message,
          code: 'ERR_VALIDATION_INVALID_FIELDS',
        });
        return;
      }
      const report = await this.service.reportItem(idCheck.data, userId, parsed.data.reason, parsed.data.details);
      res.status(201).json({ success: true, message: 'Reporte registrado.', data: report });
    } catch (error) {
      next(error);
    }
  };
}
