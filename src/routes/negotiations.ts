import { Router } from 'express';
import { and, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  contractHistory,
  contracts,
  negotiations,
  people,
  properties,
  propertyHistory,
} from '../db/schema.ts';
import { AuthRequest, requireAgency, requireAuth, requirePermission } from '../middleware/auth.ts';

const router = Router();

const VALID_STAGES = new Set([
  'lead',
  'visit',
  'proposal',
  'analysis',
  'approved',
  'closed',
  'lost',
]);

router.get('/negotiations', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const stage = typeof req.query.stage === 'string' ? req.query.stage.trim() : '';
  const type = typeof req.query.type === 'string' ? req.query.type.trim() : '';

  try {
    const conditions = [eq(negotiations.agencyId, agencyId)];
    if (stage && VALID_STAGES.has(stage)) {
      conditions.push(eq(negotiations.stage, stage));
    }
    if (type === 'rent' || type === 'sale') {
      conditions.push(eq(negotiations.type, type));
    }
    if (search) {
      const pattern = `%${search}%`;
      const cond = or(ilike(negotiations.code, pattern), ilike(negotiations.notes, pattern));
      if (cond) conditions.push(cond);
    }

    const rows = await db
      .select()
      .from(negotiations)
      .where(and(...conditions))
      .orderBy(desc(negotiations.updatedAt));

    const propIds = Array.from(new Set(rows.map((r) => r.propertyId)));
    const personIds = Array.from(
      new Set(
        rows
          .flatMap((r) => [r.clientPersonId, r.brokerPersonId])
          .filter((id): id is number => id !== null),
      ),
    );

    const [propsRows, peopleRows] = await Promise.all([
      propIds.length > 0
        ? db
            .select({
              id: properties.id,
              internalCode: properties.internalCode,
              title: properties.title,
              neighborhood: properties.neighborhood,
              city: properties.city,
              ownerPersonId: properties.ownerPersonId,
            })
            .from(properties)
            .where(and(eq(properties.agencyId, agencyId), inArray(properties.id, propIds)))
        : Promise.resolve([]),
      personIds.length > 0
        ? db
            .select({ id: people.id, fullName: people.fullName, phone: people.phone })
            .from(people)
            .where(and(eq(people.agencyId, agencyId), inArray(people.id, personIds)))
        : Promise.resolve([]),
    ]);

    const propMap = new Map(propsRows.map((p) => [p.id, p]));
    const personMap = new Map(peopleRows.map((p) => [p.id, p]));

    res.json({
      items: rows.map((r) => {
        const prop = propMap.get(r.propertyId);
        const client = personMap.get(r.clientPersonId);
        const broker = r.brokerPersonId ? personMap.get(r.brokerPersonId) : null;
        return {
          ...r,
          propertyCode: prop?.internalCode ?? null,
          propertyTitle: prop?.title ?? null,
          propertyLocation: prop ? `${prop.neighborhood}, ${prop.city}` : null,
          clientName: client?.fullName ?? null,
          clientPhone: client?.phone ?? null,
          brokerName: broker?.fullName ?? null,
        };
      }),
    });
  } catch (error) {
    console.error('Erro ao listar negociações:', error);
    res.status(500).json({ error: 'Falha ao carregar negociações.' });
  }
});

router.post(
  '/negotiations',
  requireAuth,
  requireAgency,
  requirePermission('negotiations_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const body = req.body ?? {};
    const code =
      typeof body.code === 'string' && body.code.trim()
        ? body.code.trim().toUpperCase()
        : `NEG-${Date.now().toString().slice(-6)}`;
    const propertyId = Number(body.propertyId);
    const clientPersonId = Number(body.clientPersonId);
    const brokerPersonId = body.brokerPersonId ? Number(body.brokerPersonId) : null;
    const type = body.type === 'sale' ? 'sale' : 'rent';
    const stage = VALID_STAGES.has(body.stage) ? body.stage : 'lead';
    const proposedValueCents = Math.max(0, Math.round(Number(body.proposedValueCents || 0)));

    if (!Number.isInteger(propertyId) || !Number.isInteger(clientPersonId)) {
      return res.status(400).json({ error: 'Selecione o imóvel e o cliente interessado.' });
    }

    try {
      const [prop] = await db
        .select()
        .from(properties)
        .where(and(eq(properties.agencyId, agencyId), eq(properties.id, propertyId)))
        .limit(1);
      if (!prop) {
        return res.status(400).json({ error: 'Imóvel inválido para esta imobiliária.' });
      }

      const [client] = await db
        .select({ id: people.id, fullName: people.fullName })
        .from(people)
        .where(and(eq(people.agencyId, agencyId), eq(people.id, clientPersonId)))
        .limit(1);
      if (!client) {
        return res.status(400).json({ error: 'Cliente inválido para esta imobiliária.' });
      }

      if (brokerPersonId) {
        const [broker] = await db
          .select({ id: people.id })
          .from(people)
          .where(and(eq(people.agencyId, agencyId), eq(people.id, brokerPersonId)))
          .limit(1);
        if (!broker) {
          return res.status(400).json({ error: 'Corretor inválido.' });
        }
      }

      const dup = await db
        .select({ id: negotiations.id })
        .from(negotiations)
        .where(and(eq(negotiations.agencyId, agencyId), eq(negotiations.code, code)))
        .limit(1);
      if (dup.length > 0) {
        return res.status(409).json({ error: `Código de negociação ${code} já existe.` });
      }

      const created = await db.transaction(async (tx) => {
        const [neg] = await tx
          .insert(negotiations)
          .values({
            agencyId,
            code,
            propertyId,
            clientPersonId,
            brokerPersonId,
            type,
            stage,
            proposedValueCents,
            expectedCloseDate: body.expectedCloseDate ? String(body.expectedCloseDate).trim() : null,
            notes: body.notes ? String(body.notes).trim() : null,
          })
          .returning();

        if (prop.status === 'available' && !['lost', 'closed'].includes(stage)) {
          await tx
            .update(properties)
            .set({ status: 'negotiating', updatedAt: new Date() })
            .where(and(eq(properties.agencyId, agencyId), eq(properties.id, propertyId)));
          await tx.insert(propertyHistory).values({
            agencyId,
            propertyId,
            actorUserId: req.dbUser!.id,
            eventType: 'negotiation',
            description: `Negociação ${code} iniciada com ${client.fullName}.`,
          });
        }

        await tx.insert(auditLogs).values({
          agencyId,
          actorUserId: req.dbUser!.id,
          action: 'create',
          entityType: 'negotiation',
          entityId: String(neg.id),
          summary: `Negociação ${code} criada para ${prop.internalCode} (${client.fullName}).`,
        });

        return neg;
      });

      res.status(201).json({ negotiation: created });
    } catch (error) {
      console.error('Erro ao criar negociação:', error);
      res.status(500).json({ error: 'Falha ao cadastrar negociação.' });
    }
  },
);

router.patch(
  '/negotiations/:id',
  requireAuth,
  requireAgency,
  requirePermission('negotiations_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    const body = req.body ?? {};
    try {
      const [current] = await db
        .select()
        .from(negotiations)
        .where(and(eq(negotiations.agencyId, agencyId), eq(negotiations.id, id)))
        .limit(1);
      if (!current) {
        return res.status(404).json({ error: 'Negociação não encontrada.' });
      }

      const nextStage = body.stage && VALID_STAGES.has(body.stage) ? body.stage : current.stage;
      const nextType = body.type === 'sale' ? 'sale' : body.type === 'rent' ? 'rent' : current.type;
      const nextVal =
        body.proposedValueCents !== undefined
          ? Math.max(0, Math.round(Number(body.proposedValueCents || 0)))
          : current.proposedValueCents;

      const [updated] = await db
        .update(negotiations)
        .set({
          stage: nextStage,
          type: nextType,
          proposedValueCents: nextVal,
          brokerPersonId:
            body.brokerPersonId !== undefined
              ? body.brokerPersonId
                ? Number(body.brokerPersonId)
                : null
              : current.brokerPersonId,
          expectedCloseDate:
            body.expectedCloseDate !== undefined
              ? body.expectedCloseDate
                ? String(body.expectedCloseDate).trim()
                : null
              : current.expectedCloseDate,
          notes:
            body.notes !== undefined
              ? body.notes
                ? String(body.notes).trim()
                : null
              : current.notes,
          updatedAt: new Date(),
        })
        .where(and(eq(negotiations.agencyId, agencyId), eq(negotiations.id, id)))
        .returning();

      await db.insert(auditLogs).values({
        agencyId,
        actorUserId: req.dbUser!.id,
        action: 'update',
        entityType: 'negotiation',
        entityId: String(id),
        summary: `Negociação ${updated.code} atualizada (etapa: ${updated.stage}).`,
      });

      res.json({ negotiation: updated });
    } catch (error) {
      console.error('Erro ao atualizar negociação:', error);
      res.status(500).json({ error: 'Falha ao atualizar negociação.' });
    }
  },
);

router.post(
  '/negotiations/:id/convert-to-contract',
  requireAuth,
  requireAgency,
  requirePermission('contracts_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    try {
      const [neg] = await db
        .select()
        .from(negotiations)
        .where(and(eq(negotiations.agencyId, agencyId), eq(negotiations.id, id)))
        .limit(1);
      if (!neg) {
        return res.status(404).json({ error: 'Negociação não encontrada.' });
      }
      if (neg.convertedContractId) {
        return res.status(409).json({ error: 'Esta negociação já foi convertida em contrato.' });
      }

      const [prop] = await db
        .select()
        .from(properties)
        .where(and(eq(properties.agencyId, agencyId), eq(properties.id, neg.propertyId)))
        .limit(1);
      if (!prop) {
        return res.status(404).json({ error: 'Imóvel da negociação não encontrado.' });
      }

      const contractCode = `CTR-${Date.now().toString().slice(-6)}`;
      const todayIso = new Date().toISOString().slice(0, 10);
      const oneYearLater = new Date();
      oneYearLater.setFullYear(oneYearLater.getFullYear() + 1);
      const endDateIso = neg.type === 'rent' ? oneYearLater.toISOString().slice(0, 10) : null;

      const createdContract = await db.transaction(async (tx) => {
        const [ctr] = await tx
          .insert(contracts)
          .values({
            agencyId,
            code: contractCode,
            type: neg.type,
            status: 'awaiting_docs',
            propertyId: neg.propertyId,
            ownerPersonId: prop.ownerPersonId,
            clientPersonId: neg.clientPersonId,
            brokerPersonId: neg.brokerPersonId,
            startDate: todayIso,
            endDate: endDateIso,
            negotiatedValueCents: neg.proposedValueCents,
            monthlyRentCents: neg.type === 'rent' ? neg.proposedValueCents : 0,
            condoFeeCents: prop.condoFeeCents,
            iptuCents: prop.iptuCents,
            dueDay: 10,
            notes: `Originado da negociação ${neg.code}. ${neg.notes || ''}`.trim(),
          })
          .returning();

        await tx
          .update(negotiations)
          .set({
            stage: 'closed',
            convertedContractId: ctr.id,
            updatedAt: new Date(),
          })
          .where(and(eq(negotiations.agencyId, agencyId), eq(negotiations.id, id)));

        await tx
          .update(properties)
          .set({ status: 'reserved', updatedAt: new Date() })
          .where(and(eq(properties.agencyId, agencyId), eq(properties.id, prop.id)));

        await tx.insert(contractHistory).values({
          agencyId,
          contractId: ctr.id,
          actorUserId: req.dbUser!.id,
          eventType: 'created_from_negotiation',
          description: `Contrato ${contractCode} gerado a partir da negociação ${neg.code}.`,
        });

        await tx.insert(auditLogs).values({
          agencyId,
          actorUserId: req.dbUser!.id,
          action: 'convert',
          entityType: 'negotiation',
          entityId: String(id),
          summary: `Negociação ${neg.code} convertida no contrato ${contractCode}.`,
        });

        return ctr;
      });

      res.status(201).json({ contract: createdContract });
    } catch (error) {
      console.error('Erro ao converter negociação em contrato:', error);
      res.status(500).json({ error: 'Falha ao gerar contrato a partir da negociação.' });
    }
  },
);

router.delete(
  '/negotiations/:id',
  requireAuth,
  requireAgency,
  requirePermission('negotiations_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    try {
      const [deleted] = await db
        .delete(negotiations)
        .where(and(eq(negotiations.agencyId, agencyId), eq(negotiations.id, id)))
        .returning();
      if (!deleted) {
        return res.status(404).json({ error: 'Negociação não encontrada.' });
      }

      await db.insert(auditLogs).values({
        agencyId,
        actorUserId: req.dbUser!.id,
        action: 'delete',
        entityType: 'negotiation',
        entityId: String(id),
        summary: `Negociação ${deleted.code} excluída.`,
      });

      res.json({ deletedId: id });
    } catch (error) {
      console.error('Erro ao excluir negociação:', error);
      res.status(500).json({ error: 'Falha ao excluir negociação.' });
    }
  },
);

export default router;
