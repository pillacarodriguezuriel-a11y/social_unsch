import { pool } from '../../config/database';
import { AppError } from '../../shared/errors/AppError';
import { buildSignedMediaContentPath } from '../../shared/storage/media-urls';

export interface MarketplacePhoto {
  id: string;
  mime_type: string;
  width: number | null;
  height: number | null;
  original_filename: string;
  url: string;
}

export interface MarketplaceItemDTO {
  id: string;
  seller_id: string;
  seller_name: string;
  seller_role: string;
  seller_school: string | null;
  title: string;
  description: string;
  category: string;
  condition: 'new' | 'like_new' | 'used';
  price_cents: number | null;
  currency: 'PEN' | 'USD';
  is_barter: boolean;
  delivery_location: string;
  delivery_pavilion_code: string | null;
  status: 'available' | 'reserved' | 'sold';
  photos: MarketplacePhoto[];
  created_at: Date;
  updated_at: Date;
}

export class MarketplaceService {
  private async attachPhotos(rows: any[]): Promise<MarketplaceItemDTO[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const photosRes = await pool.query<any>(
      `SELECT r.resource_id AS item_id, m.id, m.mime_type, m.width, m.height, m.original_filename
       FROM media_references r
       INNER JOIN media_objects m ON m.id = r.media_object_id
       WHERE r.resource_type = 'marketplace_item'
         AND r.resource_id = ANY($1::uuid[])
         AND m.status = 'ready'
       ORDER BY r.sort_order ASC, r.created_at ASC`,
      [ids]
    );

    const byItem = new Map<string, MarketplacePhoto[]>();
    for (const p of photosRes.rows) {
      const list = byItem.get(p.item_id) || [];
      const signed = buildSignedMediaContentPath(p.id);
      list.push({
        id: p.id,
        mime_type: p.mime_type,
        width: p.width,
        height: p.height,
        original_filename: p.original_filename,
        url: signed.path,
      });
      byItem.set(p.item_id, list);
    }

    return rows.map((r) => ({
      ...r,
      price_cents: r.price_cents !== null && r.price_cents !== undefined ? Number(r.price_cents) : null,
      photos: byItem.get(r.id) ?? [],
    }));
  }

  async listItems(filters: {
    category?: string;
    status?: string;
    condition?: string;
    q?: string;
    sellerId?: string;
    page?: number;
    limit?: number;
  }): Promise<{
    data: MarketplaceItemDTO[];
    pagination: { page: number; limit: number; total: number; has_more: boolean };
  }> {
    const page = Math.max(filters.page ?? 1, 1);
    const limit = Math.min(Math.max(filters.limit ?? 20, 1), 50);
    const offset = (page - 1) * limit;

    const values: unknown[] = [];
    const conditions = ['mi.is_visible = true'];

    if (filters.category) {
      values.push(filters.category);
      conditions.push(`mi.category = $${values.length}`);
    }
    if (filters.status) {
      values.push(filters.status);
      conditions.push(`mi.status = $${values.length}`);
    }
    if (filters.condition) {
      values.push(filters.condition);
      conditions.push(`mi.condition = $${values.length}`);
    }
    if (filters.sellerId) {
      values.push(filters.sellerId);
      conditions.push(`mi.seller_id = $${values.length}`);
    }
    if (filters.q && filters.q.trim().length > 0) {
      values.push(`%${filters.q.trim()}%`);
      conditions.push(
        `(mi.title ILIKE $${values.length} OR mi.description ILIKE $${values.length} OR mi.delivery_location ILIKE $${values.length})`
      );
    }

    values.push(limit, offset);

    const res = await pool.query<any>(
      `SELECT mi.id, mi.seller_id, mi.title, mi.description, mi.category, mi.condition,
              mi.price_cents, mi.currency, mi.is_barter, mi.delivery_location,
              mi.delivery_pavilion_code, mi.status, mi.created_at, mi.updated_at,
              u.full_name AS seller_name, u.role AS seller_role, ps.name AS seller_school,
              COUNT(*) OVER()::int AS total_count
       FROM marketplace_items mi
       INNER JOIN users u ON u.id = mi.seller_id
       LEFT JOIN professional_schools ps ON ps.id = u.professional_school_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY mi.created_at DESC
       LIMIT $${values.length - 1} OFFSET $${values.length}`,
      values
    );

    const total = res.rows.length > 0 ? Number(res.rows[0].total_count ?? res.rows.length) : 0;
    const cleanRows = res.rows.map(({ total_count: _t, ...rest }) => rest);
    const items = await this.attachPhotos(cleanRows);

    return {
      data: items,
      pagination: {
        page,
        limit,
        total,
        has_more: page * limit < total,
      },
    };
  }

  async getItemById(itemId: string): Promise<MarketplaceItemDTO> {
    const res = await pool.query<any>(
      `SELECT mi.id, mi.seller_id, mi.title, mi.description, mi.category, mi.condition,
              mi.price_cents, mi.currency, mi.is_barter, mi.delivery_location,
              mi.delivery_pavilion_code, mi.status, mi.created_at, mi.updated_at,
              u.full_name AS seller_name, u.role AS seller_role, ps.name AS seller_school
       FROM marketplace_items mi
       INNER JOIN users u ON u.id = mi.seller_id
       LEFT JOIN professional_schools ps ON ps.id = u.professional_school_id
       WHERE mi.id = $1 AND mi.is_visible = true`,
      [itemId]
    );
    if (!res.rows[0]) {
      throw new AppError('El artículo solicitado no existe.', 404, 'ERR_MARKETPLACE_ITEM_NOT_FOUND');
    }
    const items = await this.attachPhotos(res.rows);
    return items[0];
  }

  async createItem(params: {
    sellerId: string;
    title: string;
    description: string;
    category: string;
    condition: 'new' | 'like_new' | 'used';
    is_barter: boolean;
    price_cents?: number | null;
    currency: 'PEN' | 'USD';
    delivery_location: string;
    delivery_pavilion_code?: string | null;
    media_ids: string[];
  }): Promise<MarketplaceItemDTO> {
    const uniqueMediaIds = Array.from(new Set(params.media_ids));
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      if (params.delivery_pavilion_code) {
        const pavRes = await client.query('SELECT code FROM campus_pavilions WHERE code = $1', [
          params.delivery_pavilion_code,
        ]);
        if (pavRes.rows.length === 0) {
          throw new AppError('El pabellón de entrega indicado no existe en el catálogo.', 400, 'ERR_VALIDATION_INVALID_FIELDS');
        }
      }

      if (uniqueMediaIds.length > 0) {
        const mediaRes = await client.query<{ id: string; owner_id: string; purpose: string; status: string }>(
          `SELECT id, owner_id, purpose, status
           FROM media_objects
           WHERE id = ANY($1::uuid[])
           FOR UPDATE`,
          [uniqueMediaIds]
        );
        const byId = new Map(mediaRes.rows.map((r) => [r.id, r]));
        for (const mId of uniqueMediaIds) {
          const obj = byId.get(mId);
          if (!obj) throw new AppError('Una de las fotografías no existe.', 404, 'ERR_MEDIA_NOT_FOUND');
          if (obj.owner_id !== params.sellerId) {
            throw new AppError('No puedes adjuntar fotografías de otro usuario.', 403, 'ERR_MEDIA_FORBIDDEN');
          }
          if (obj.purpose !== 'marketplace_image') {
            throw new AppError('Las imágenes deben haberse reservado para Marketplace.', 400, 'ERR_MEDIA_INVALID_PURPOSE');
          }
          if (obj.status !== 'ready') {
            throw new AppError('No se puede publicar una fotografía pendiente o no validada.', 400, 'ERR_MEDIA_NOT_READY');
          }
        }
      }

      const insRes = await client.query<{ id: string }>(
        `INSERT INTO marketplace_items (
           seller_id, title, description, category, condition,
           price_cents, currency, is_barter, delivery_location, delivery_pavilion_code, status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'available')
         RETURNING id`,
        [
          params.sellerId,
          params.title,
          params.description,
          params.category,
          params.condition,
          params.is_barter ? null : params.price_cents,
          params.currency,
          params.is_barter,
          params.delivery_location,
          params.delivery_pavilion_code ?? null,
        ]
      );
      const itemId = insRes.rows[0].id;

      for (let i = 0; i < uniqueMediaIds.length; i++) {
        await client.query(
          `INSERT INTO media_references (media_object_id, resource_type, resource_id, sort_order)
           VALUES ($1, 'marketplace_item', $2, $3)`,
          [uniqueMediaIds[i], itemId, i]
        );
      }

      await client.query('COMMIT');
      return this.getItemById(itemId);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async updateItem(
    itemId: string,
    actorId: string,
    patch: {
      title?: string;
      description?: string;
      category?: string;
      condition?: 'new' | 'like_new' | 'used';
      is_barter?: boolean;
      price_cents?: number | null;
      currency?: 'PEN' | 'USD';
      delivery_location?: string;
      delivery_pavilion_code?: string | null;
      status?: 'available' | 'reserved' | 'sold';
    }
  ): Promise<MarketplaceItemDTO> {
    const existingRes = await pool.query<any>(
      'SELECT * FROM marketplace_items WHERE id = $1 AND is_visible = true',
      [itemId]
    );
    const existing = existingRes.rows[0];
    if (!existing) {
      throw new AppError('El artículo no existe.', 404, 'ERR_MARKETPLACE_ITEM_NOT_FOUND');
    }
    if (existing.seller_id !== actorId) {
      throw new AppError('Solo el propietario puede modificar este artículo.', 403, 'ERR_MARKETPLACE_FORBIDDEN');
    }

    const nextIsBarter = patch.is_barter !== undefined ? patch.is_barter : existing.is_barter;
    const nextPriceCents = nextIsBarter
      ? null
      : patch.price_cents !== undefined
        ? patch.price_cents
        : existing.price_cents !== null
          ? Number(existing.price_cents)
          : null;

    if (!nextIsBarter && (!nextPriceCents || nextPriceCents <= 0)) {
      throw new AppError(
        'Debes indicar un precio válido mayor a 0 cuando no es intercambio.',
        400,
        'ERR_VALIDATION_INVALID_FIELDS'
      );
    }

    await pool.query(
      `UPDATE marketplace_items
       SET title = $2,
           description = $3,
           category = $4,
           condition = $5,
           is_barter = $6,
           price_cents = $7,
           currency = $8,
           delivery_location = $9,
           delivery_pavilion_code = $10,
           status = $11,
           updated_at = NOW()
       WHERE id = $1`,
      [
        itemId,
        patch.title ?? existing.title,
        patch.description ?? existing.description,
        patch.category ?? existing.category,
        patch.condition ?? existing.condition,
        nextIsBarter,
        nextPriceCents,
        patch.currency ?? existing.currency,
        patch.delivery_location ?? existing.delivery_location,
        patch.delivery_pavilion_code !== undefined
          ? patch.delivery_pavilion_code
          : existing.delivery_pavilion_code,
        patch.status ?? existing.status,
      ]
    );

    return this.getItemById(itemId);
  }

  async deleteItem(itemId: string, actorId: string): Promise<{ deleted: true; id: string }> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existingRes = await client.query<{ id: string; seller_id: string; is_visible: boolean }>(
        'SELECT id, seller_id, is_visible FROM marketplace_items WHERE id = $1 FOR UPDATE',
        [itemId]
      );
      const item = existingRes.rows[0];
      if (!item || !item.is_visible) {
        throw new AppError('El artículo no existe.', 404, 'ERR_MARKETPLACE_ITEM_NOT_FOUND');
      }
      if (item.seller_id !== actorId) {
        throw new AppError('Solo el propietario puede eliminar este artículo.', 403, 'ERR_MARKETPLACE_FORBIDDEN');
      }

      await client.query(
        'UPDATE marketplace_items SET is_visible = false, updated_at = NOW() WHERE id = $1',
        [itemId]
      );
      await client.query(
        `DELETE FROM media_references WHERE resource_type = 'marketplace_item' AND resource_id = $1`,
        [itemId]
      );
      await client.query('COMMIT');
      return { deleted: true, id: itemId };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async reportItem(itemId: string, reporterId: string, reason: string, details?: string) {
    const existingRes = await pool.query<{ id: string; seller_id: string }>(
      'SELECT id, seller_id FROM marketplace_items WHERE id = $1 AND is_visible = true',
      [itemId]
    );
    const item = existingRes.rows[0];
    if (!item) {
      throw new AppError('El artículo no existe.', 404, 'ERR_MARKETPLACE_ITEM_NOT_FOUND');
    }
    if (item.seller_id === reporterId) {
      throw new AppError('No puedes reportar tu propio artículo.', 400, 'ERR_MOD_SELF_REPORT');
    }
    const res = await pool.query<{ id: string; status: string; created_at: Date }>(
      `INSERT INTO content_reports (reporter_id, target_type, target_id, reason, details)
       VALUES ($1, 'marketplace_item', $2, $3, $4)
       RETURNING id, status, created_at`,
      [reporterId, itemId, reason, details ?? null]
    );
    return res.rows[0];
  }
}
