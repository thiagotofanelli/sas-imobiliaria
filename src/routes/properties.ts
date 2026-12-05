import { Router } from 'express';
import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  contracts,
  negotiations,
  people,
  properties,
  propertyHistory,
  propertyPhotos,
  users,
} from '../db/schema.ts';
import { AuthRequest, requireAgency, requireAuth, requirePermission } from '../middleware/auth.ts';
import { isSafeImageUrl } from '../lib/crypto.ts';

const router = Router();

const VALID_PURPOSES = new Set(['sale', 'rent', 'both']);
const VALID_STATUSES = new Set([
  'available',
  'negotiating',
  'reserved',
  'rented',
  'sold',
  'inactive',
]);

function toCents(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num);
}

router.get('/properties', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const purpose = typeof req.query.purpose === 'string' ? req.query.purpose.trim() : '';
  const propertyType =
    typeof req.query.propertyType === 'string' ? req.query.propertyType.trim() : '';
  const archived = req.query.archived === 'true';
  const sortBy = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'createdAt';
  const sortDir = req.query.sortDir === 'asc' ? 'asc' : 'desc';
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(5, Number(req.query.limit || 20)));

  try {
    const conditions = [
      eq(properties.agencyId, agencyId),
      archived ? isNotNull(properties.archivedAt) : isNull(properties.archivedAt),
    ];

    if (status && VALID_STATUSES.has(status)) {
      conditions.push(eq(properties.status, status));
    }
    if (purpose && VALID_PURPOSES.has(purpose)) {
      conditions.push(eq(properties.purpose, purpose));
    }
    if (propertyType) {
      conditions.push(eq(properties.propertyType, propertyType));
    }
    if (search) {
      const pattern = `%${search}%`;
      const cond = or(
        ilike(properties.internalCode, pattern),
        ilike(properties.title, pattern),
        ilike(properties.street, pattern),
        ilike(properties.neighborhood, pattern),
        ilike(properties.city, pattern),
      );
      if (cond) conditions.push(cond);
    }

    const orderColumn =
      sortBy === 'internalCode'
        ? properties.internalCode
        : sortBy === 'rentPriceCents'
          ? properties.rentPriceCents
          : sortBy === 'salePriceCents'
            ? properties.salePriceCents
            : properties.createdAt;
    const orderExpr = sortDir === 'asc' ? asc(orderColumn) : desc(orderColumn);

    const matched = await db
      .select()
      .from(properties)
      .where(and(...conditions))
      .orderBy(orderExpr);

    const total = matched.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;
    const paged = matched.slice(offset, offset + limit);

    const propertyIds = paged.map((p) => p.id);
    const personIds = Array.from(
      new Set(
        paged
          .flatMap((p) => [p.ownerPersonId, p.brokerPersonId])
          .filter((id): id is number => id !== null),
      ),
    );

    const [photosRows, peopleRows] = await Promise.all([
      propertyIds.length > 0
        ? db
            .select()
            .from(propertyPhotos)
            .where(
              and(
                eq(propertyPhotos.agencyId, agencyId),
                inArray(propertyPhotos.propertyId, propertyIds),
              ),
            )
            .orderBy(asc(propertyPhotos.sortOrder))
        : Promise.resolve([]),
      personIds.length > 0
        ? db
            .select({ id: people.id, fullName: people.fullName })
            .from(people)
            .where(and(eq(people.agencyId, agencyId), inArray(people.id, personIds)))
        : Promise.resolve([]),
    ]);

    const peopleMap = new Map(peopleRows.map((p) => [p.id, p.fullName]));
    const photosMap = new Map<number, typeof photosRows>();
    for (const ph of photosRows) {
      const list = photosMap.get(ph.propertyId) ?? [];
      list.push(ph);
      photosMap.set(ph.propertyId, list);
    }

    res.json({
      items: paged.map((prop) => {
        const propPhotos = photosMap.get(prop.id) ?? [];
        const cover = propPhotos.find((ph) => ph.isCover) ?? propPhotos[0] ?? null;
        return {
          ...prop,
          ownerName: prop.ownerPersonId ? peopleMap.get(prop.ownerPersonId) ?? null : null,
          brokerName: prop.brokerPersonId ? peopleMap.get(prop.brokerPersonId) ?? null : null,
          coverPhotoUrl: cover?.url ?? null,
          photoCount: propPhotos.length,
        };
      }),
      total,
      page,
      limit,
      totalPages,
    });
  } catch (error) {
    console.error('Erro ao listar imóveis:', error);
    res.status(500).json({ error: 'Falha ao consultar carteira de imóveis.' });
  }
});

router.get('/properties/:id', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  const propertyId = Number(req.params.id);
  if (!Number.isInteger(propertyId) || propertyId <= 0) {
    return res.status(400).json({ error: 'Identificador de imóvel inválido.' });
  }

  try {
    const [property] = await db
      .select()
      .from(properties)
      .where(and(eq(properties.agencyId, agencyId), eq(properties.id, propertyId)))
      .limit(1);

    if (!property) {
      return res.status(404).json({ error: 'Imóvel não encontrado.' });
    }

    const [photos, history, linkedNegotiations, linkedContracts, ownerRows, brokerRows] =
      await Promise.all([
        db
          .select()
          .from(propertyPhotos)
          .where(and(eq(propertyPhotos.agencyId, agencyId), eq(propertyPhotos.propertyId, propertyId)))
          .orderBy(asc(propertyPhotos.sortOrder)),
        db
          .select({
            id: propertyHistory.id,
            eventType: propertyHistory.eventType,
            description: propertyHistory.description,
            changesJson: propertyHistory.changesJson,
            createdAt: propertyHistory.createdAt,
            actorName: users.fullName,
          })
          .from(propertyHistory)
          .leftJoin(users, eq(propertyHistory.actorUserId, users.id))
          .where(and(eq(propertyHistory.agencyId, agencyId), eq(propertyHistory.propertyId, propertyId)))
          .orderBy(desc(propertyHistory.createdAt)),
        db
          .select()
          .from(negotiations)
          .where(and(eq(negotiations.agencyId, agencyId), eq(negotiations.propertyId, propertyId))),
        db
          .select()
          .from(contracts)
          .where(and(eq(contracts.agencyId, agencyId), eq(contracts.propertyId, propertyId))),
        property.ownerPersonId
          ? db
              .select()
              .from(people)
              .where(and(eq(people.agencyId, agencyId), eq(people.id, property.ownerPersonId)))
              .limit(1)
          : Promise.resolve([]),
        property.brokerPersonId
          ? db
              .select()
              .from(people)
              .where(and(eq(people.agencyId, agencyId), eq(people.id, property.brokerPersonId)))
              .limit(1)
          : Promise.resolve([]),
      ]);

    res.json({
      property,
      photos,
      owner: ownerRows[0] ?? null,
      broker: brokerRows[0] ?? null,
      negotiations: linkedNegotiations,
      contracts: linkedContracts,
      history,
    });
  } catch (error) {
    console.error('Erro ao buscar detalhes do imóvel:', error);
    res.status(500).json({ error: 'Falha ao carregar ficha do imóvel.' });
  }
});

router.post(
  '/properties',
  requireAuth,
  requireAgency,
  requirePermission('properties_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const body = req.body ?? {};
    const internalCode =
      typeof body.internalCode === 'string' ? body.internalCode.trim().toUpperCase() : '';
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const propertyType = typeof body.propertyType === 'string' ? body.propertyType.trim() : '';
    const purpose = VALID_PURPOSES.has(body.purpose) ? body.purpose : 'rent';
    const status = VALID_STATUSES.has(body.status) ? body.status : 'available';
    const street = typeof body.street === 'string' ? body.street.trim() : '';
    const neighborhood = typeof body.neighborhood === 'string' ? body.neighborhood.trim() : '';
    const city = typeof body.city === 'string' ? body.city.trim() : '';
    const state =
      typeof body.state === 'string' ? body.state.trim().toUpperCase().slice(0, 2) : '';

    if (!internalCode || !title || !propertyType || !street || !neighborhood || !city || !state) {
      return res.status(400).json({
        error:
          'Preencha código interno, título, tipo, endereço, bairro, cidade e UF do imóvel.',
      });
    }

    const photosInput: { url: string; caption?: string; isCover?: boolean }[] = Array.isArray(
      body.photos,
    )
      ? body.photos.filter((ph: any) => ph && typeof ph.url === 'string' && isSafeImageUrl(ph.url))
      : [];

    try {
      const existingCode = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.agencyId, agencyId), eq(properties.internalCode, internalCode)))
        .limit(1);

      if (existingCode.length > 0) {
        return res.status(409).json({
          error: `Já existe um imóvel cadastrado com o código interno ${internalCode}.`,
        });
      }

      // Valida que proprietário e corretor pertencem à mesma imobiliária
      const ownerPersonId = body.ownerPersonId ? Number(body.ownerPersonId) : null;
      const brokerPersonId = body.brokerPersonId ? Number(body.brokerPersonId) : null;

      if (ownerPersonId) {
        const [ownerOk] = await db
          .select({ id: people.id })
          .from(people)
          .where(and(eq(people.agencyId, agencyId), eq(people.id, ownerPersonId)))
          .limit(1);
        if (!ownerOk) {
          return res.status(400).json({ error: 'Proprietário selecionado não pertence à imobiliária.' });
        }
      }

      if (brokerPersonId) {
        const [brokerOk] = await db
          .select({ id: people.id })
          .from(people)
          .where(and(eq(people.agencyId, agencyId), eq(people.id, brokerPersonId)))
          .limit(1);
        if (!brokerOk) {
          return res.status(400).json({ error: 'Corretor selecionado não pertence à imobiliária.' });
        }
      }

      const created = await db.transaction(async (tx) => {
        const [prop] = await tx
          .insert(properties)
          .values({
            agencyId,
            internalCode,
            title,
            propertyType,
            purpose,
            status,
            zipCode: body.zipCode ? String(body.zipCode).trim() : null,
            street,
            number: body.number ? String(body.number).trim() : null,
            complement: body.complement ? String(body.complement).trim() : null,
            neighborhood,
            city,
            state,
            totalArea: body.totalArea ? String(Number(body.totalArea)) : null,
            builtArea: body.builtArea ? String(Number(body.builtArea)) : null,
            bedrooms: Math.max(0, Number(body.bedrooms || 0)),
            bathrooms: Math.max(0, Number(body.bathrooms || 0)),
            parkingSpaces: Math.max(0, Number(body.parkingSpaces || 0)),
            description: body.description ? String(body.description).trim() : null,
            salePriceCents: toCents(body.salePriceCents),
            rentPriceCents: toCents(body.rentPriceCents),
            condoFeeCents: toCents(body.condoFeeCents),
            iptuCents: toCents(body.iptuCents),
            ownerPersonId,
            brokerPersonId,
          })
          .returning();

        if (photosInput.length > 0) {
          await tx.insert(propertyPhotos).values(
            photosInput.map((ph, idx) => ({
              agencyId,
              propertyId: prop.id,
              url: ph.url.trim(),
              caption: ph.caption ? String(ph.caption).trim() : null,
              sortOrder: idx,
              isCover: ph.isCover ?? idx === 0,
            })),
          );
        }

        await tx.insert(propertyHistory).values({
          agencyId,
          propertyId: prop.id,
          actorUserId: req.dbUser!.id,
          eventType: 'created',
          description: `Imóvel ${prop.internalCode} cadastrado no sistema.`,
        });

        await tx.insert(auditLogs).values({
          agencyId,
          actorUserId: req.dbUser!.id,
          action: 'create',
          entityType: 'property',
          entityId: String(prop.id),
          summary: `Imóvel ${prop.internalCode} — "${prop.title}" cadastrado.`,
        });

        return prop;
      });

      res.status(201).json({ property: created });
    } catch (error: any) {
      console.error('Erro ao cadastrar imóvel:', error);
      res.status(500).json({ error: error.message || 'Falha ao cadastrar imóvel.' });
    }
  },
);

router.patch(
  '/properties/:id',
  requireAuth,
  requireAgency,
  requirePermission('properties_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const propertyId = Number(req.params.id);
    if (!Number.isInteger(propertyId) || propertyId <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    const body = req.body ?? {};
    const internalCode =
      typeof body.internalCode === 'string' ? body.internalCode.trim().toUpperCase() : '';
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const propertyType = typeof body.propertyType === 'string' ? body.propertyType.trim() : '';
    const purpose = VALID_PURPOSES.has(body.purpose) ? body.purpose : 'rent';
    const status = VALID_STATUSES.has(body.status) ? body.status : 'available';
    const street = typeof body.street === 'string' ? body.street.trim() : '';
    const neighborhood = typeof body.neighborhood === 'string' ? body.neighborhood.trim() : '';
    const city = typeof body.city === 'string' ? body.city.trim() : '';
    const state =
      typeof body.state === 'string' ? body.state.trim().toUpperCase().slice(0, 2) : '';

    if (!internalCode || !title || !propertyType || !street || !neighborhood || !city || !state) {
      return res.status(400).json({ error: 'Campos obrigatórios do imóvel não preenchidos.' });
    }

    try {
      const [current] = await db
        .select()
        .from(properties)
        .where(and(eq(properties.agencyId, agencyId), eq(properties.id, propertyId)))
        .limit(1);

      if (!current) {
        return res.status(404).json({ error: 'Imóvel não encontrado.' });
      }

      const duplicate = await db
        .select({ id: properties.id })
        .from(properties)
        .where(and(eq(properties.agencyId, agencyId), eq(properties.internalCode, internalCode)))
        .limit(1);

      if (duplicate.length > 0 && duplicate[0].id !== propertyId) {
        return res.status(409).json({
          error: `Código interno ${internalCode} já utilizado em outro imóvel.`,
        });
      }

      const ownerPersonId = body.ownerPersonId ? Number(body.ownerPersonId) : null;
      const brokerPersonId = body.brokerPersonId ? Number(body.brokerPersonId) : null;

      if (ownerPersonId) {
        const [ownerOk] = await db
          .select({ id: people.id })
          .from(people)
          .where(and(eq(people.agencyId, agencyId), eq(people.id, ownerPersonId)))
          .limit(1);
        if (!ownerOk) {
          return res.status(400).json({ error: 'Proprietário inválido.' });
        }
      }

      if (brokerPersonId) {
        const [brokerOk] = await db
          .select({ id: people.id })
          .from(people)
          .where(and(eq(people.agencyId, agencyId), eq(people.id, brokerPersonId)))
          .limit(1);
        if (!brokerOk) {
          return res.status(400).json({ error: 'Corretor inválido.' });
        }
      }

      const photosInput: { url: string; caption?: string; isCover?: boolean }[] | null =
        Array.isArray(body.photos)
          ? body.photos.filter(
              (ph: any) => ph && typeof ph.url === 'string' && isSafeImageUrl(ph.url),
            )
          : null;

      const updated = await db.transaction(async (tx) => {
        const [prop] = await tx
          .update(properties)
          .set({
            internalCode,
            title,
            propertyType,
            purpose,
            status,
            zipCode: body.zipCode ? String(body.zipCode).trim() : null,
            street,
            number: body.number ? String(body.number).trim() : null,
            complement: body.complement ? String(body.complement).trim() : null,
            neighborhood,
            city,
            state,
            totalArea: body.totalArea ? String(Number(body.totalArea)) : null,
            builtArea: body.builtArea ? String(Number(body.builtArea)) : null,
            bedrooms: Math.max(0, Number(body.bedrooms || 0)),
            bathrooms: Math.max(0, Number(body.bathrooms || 0)),
            parkingSpaces: Math.max(0, Number(body.parkingSpaces || 0)),
            description: body.description ? String(body.description).trim() : null,
            salePriceCents: toCents(body.salePriceCents),
            rentPriceCents: toCents(body.rentPriceCents),
            condoFeeCents: toCents(body.condoFeeCents),
            iptuCents: toCents(body.iptuCents),
            ownerPersonId,
            brokerPersonId,
            updatedAt: new Date(),
          })
          .where(and(eq(properties.agencyId, agencyId), eq(properties.id, propertyId)))
          .returning();

        if (photosInput !== null) {
          await tx
            .delete(propertyPhotos)
            .where(
              and(eq(propertyPhotos.agencyId, agencyId), eq(propertyPhotos.propertyId, propertyId)),
            );
          if (photosInput.length > 0) {
            await tx.insert(propertyPhotos).values(
              photosInput.map((ph, idx) => ({
                agencyId,
                propertyId,
                url: ph.url.trim(),
                caption: ph.caption ? String(ph.caption).trim() : null,
                sortOrder: idx,
                isCover: ph.isCover ?? idx === 0,
              })),
            );
          }
        }

        const changes: Record<string, { before: any; after: any }> = {};
        if (current.status !== prop.status) {
          changes.status = { before: current.status, after: prop.status };
        }
        if (current.rentPriceCents !== prop.rentPriceCents) {
          changes.rentPriceCents = { before: current.rentPriceCents, after: prop.rentPriceCents };
        }
        if (current.salePriceCents !== prop.salePriceCents) {
          changes.salePriceCents = { before: current.salePriceCents, after: prop.salePriceCents };
        }

        await tx.insert(propertyHistory).values({
          agencyId,
          propertyId,
          actorUserId: req.dbUser!.id,
          eventType: 'updated',
          description: `Dados do imóvel ${prop.internalCode} atualizados.`,
          changesJson: Object.keys(changes).length > 0 ? changes : null,
        });

        await tx.insert(auditLogs).values({
          agencyId,
          actorUserId: req.dbUser!.id,
          action: 'update',
          entityType: 'property',
          entityId: String(propertyId),
          summary: `Imóvel ${prop.internalCode} — "${prop.title}" atualizado.`,
        });

        return prop;
      });

      res.json({ property: updated });
    } catch (error) {
      console.error('Erro ao atualizar imóvel:', error);
      res.status(500).json({ error: 'Falha ao atualizar imóvel.' });
    }
  },
);

router.post(
  '/properties/:id/archive',
  requireAuth,
  requireAgency,
  requirePermission('properties_delete'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const propertyId = Number(req.params.id);
    const restore = req.body?.restore === true;

    try {
      const [updated] = await db
        .update(properties)
        .set({
          archivedAt: restore ? null : new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(properties.agencyId, agencyId), eq(properties.id, propertyId)))
        .returning();

      if (!updated) {
        return res.status(404).json({ error: 'Imóvel não encontrado.' });
      }

      await db.insert(propertyHistory).values({
        agencyId,
        propertyId,
        actorUserId: req.dbUser!.id,
        eventType: restore ? 'restored' : 'archived',
        description: restore
          ? `Imóvel ${updated.internalCode} restaurado para a carteira ativa.`
          : `Imóvel ${updated.internalCode} arquivado.`,
      });

      res.json({ property: updated });
    } catch (error) {
      console.error('Erro ao arquivar imóvel:', error);
      res.status(500).json({ error: 'Falha ao arquivar/restaurar imóvel.' });
    }
  },
);

router.delete(
  '/properties/:id',
  requireAuth,
  requireAgency,
  requirePermission('properties_delete'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const propertyId = Number(req.params.id);

    try {
      const linkedContracts = await db
        .select({ id: contracts.id })
        .from(contracts)
        .where(and(eq(contracts.agencyId, agencyId), eq(contracts.propertyId, propertyId)))
        .limit(1);

      if (linkedContracts.length > 0) {
        return res.status(409).json({
          error: 'Imóvel possui contratos vinculados e deve ser arquivado em vez de excluído.',
        });
      }

      const [deleted] = await db
        .delete(properties)
        .where(and(eq(properties.agencyId, agencyId), eq(properties.id, propertyId)))
        .returning();

      if (!deleted) {
        return res.status(404).json({ error: 'Imóvel não encontrado.' });
      }

      await db.insert(auditLogs).values({
        agencyId,
        actorUserId: req.dbUser!.id,
        action: 'delete',
        entityType: 'property',
        entityId: String(propertyId),
        summary: `Imóvel ${deleted.internalCode} excluído permanentemente.`,
      });

      res.json({ deletedId: propertyId });
    } catch (error) {
      console.error('Erro ao excluir imóvel:', error);
      res.status(500).json({ error: 'Falha ao excluir imóvel.' });
    }
  },
);

export default router;
