import { Router } from 'express';
import { and, asc, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  contracts,
  financialTransactions,
  negotiations,
  people,
  personRoles,
  properties,
} from '../db/schema.ts';
import { AuthRequest, requireAgency, requireAuth, requirePermission } from '../middleware/auth.ts';
import { isValidCNPJ, isValidCPF, normalizeDigits } from '../lib/crypto.ts';

const router = Router();

const VALID_ROLES = new Set([
  'owner',
  'tenant',
  'buyer',
  'seller',
  'guarantor',
  'broker',
  'employee',
  'provider',
]);

function sanitizeRoles(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  const filtered = input
    .map((r) => String(r))
    .filter((r) => VALID_ROLES.has(r));
  return Array.from(new Set(filtered));
}

function validateDocument(documentNumber: string, personType: string): string | null {
  if (!documentNumber) return null;
  if (personType === 'PJ') {
    return isValidCNPJ(documentNumber) ? null : 'CNPJ informado não é válido.';
  }
  return isValidCPF(documentNumber) ? null : 'CPF informado não é válido.';
}

router.get('/people', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const role = typeof req.query.role === 'string' ? req.query.role.trim() : '';
  const personType = typeof req.query.personType === 'string' ? req.query.personType.trim() : '';
  const sortBy = typeof req.query.sortBy === 'string' ? req.query.sortBy : 'createdAt';
  const sortDir = req.query.sortDir === 'asc' ? 'asc' : 'desc';
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.min(100, Math.max(5, Number(req.query.limit || 20)));

  try {
    let roleFilteredIds: number[] | null = null;
    if (role && VALID_ROLES.has(role)) {
      const matchedRoles = await db
        .select({ personId: personRoles.personId })
        .from(personRoles)
        .where(and(eq(personRoles.agencyId, agencyId), eq(personRoles.roleType, role)));
      roleFilteredIds = matchedRoles.map((r) => r.personId);
      if (roleFilteredIds.length === 0) {
        return res.json({
          items: [],
          total: 0,
          page,
          limit,
          totalPages: 1,
        });
      }
    }

    const conditions = [eq(people.agencyId, agencyId)];
    if (personType === 'PF' || personType === 'PJ') {
      conditions.push(eq(people.personType, personType));
    }
    if (roleFilteredIds !== null) {
      conditions.push(inArray(people.id, roleFilteredIds));
    }
    if (search) {
      const digits = normalizeDigits(search);
      const pattern = `%${search}%`;
      const searchCond = digits
        ? or(
            ilike(people.fullName, pattern),
            ilike(people.email, pattern),
            ilike(people.phone, pattern),
            ilike(people.documentNumber, `%${digits}%`),
          )
        : or(
            ilike(people.fullName, pattern),
            ilike(people.email, pattern),
            ilike(people.phone, pattern),
            ilike(people.city, pattern),
          );
      if (searchCond) conditions.push(searchCond);
    }

    const orderColumn =
      sortBy === 'fullName'
        ? people.fullName
        : sortBy === 'city'
          ? people.city
          : people.createdAt;
    const orderExpr = sortDir === 'asc' ? asc(orderColumn) : desc(orderColumn);

    const allMatched = await db
      .select()
      .from(people)
      .where(and(...conditions))
      .orderBy(orderExpr);

    const total = allMatched.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;
    const pagedPeople = allMatched.slice(offset, offset + limit);

    const pagedIds = pagedPeople.map((p) => p.id);
    const rolesMap = new Map<number, string[]>();
    if (pagedIds.length > 0) {
      const rolesRows = await db
        .select()
        .from(personRoles)
        .where(and(eq(personRoles.agencyId, agencyId), inArray(personRoles.personId, pagedIds)));
      for (const r of rolesRows) {
        const current = rolesMap.get(r.personId) ?? [];
        current.push(r.roleType);
        rolesMap.set(r.personId, current);
      }
    }

    res.json({
      items: pagedPeople.map((p) => ({
        ...p,
        roles: rolesMap.get(p.id) ?? [],
      })),
      total,
      page,
      limit,
      totalPages,
    });
  } catch (error) {
    console.error('Erro ao listar pessoas:', error);
    res.status(500).json({ error: 'Falha ao consultar cadastro de pessoas.' });
  }
});

router.get('/people/:id', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  const personId = Number(req.params.id);
  const agencyId = req.agencyId!;
  if (!Number.isInteger(personId) || personId <= 0) {
    return res.status(400).json({ error: 'Identificador de pessoa inválido.' });
  }

  try {
    const [person] = await db
      .select()
      .from(people)
      .where(and(eq(people.agencyId, agencyId), eq(people.id, personId)))
      .limit(1);

    if (!person) {
      return res.status(404).json({ error: 'Pessoa não encontrada nesta imobiliária.' });
    }

    const [roles, ownedProps, brokeredProps, relatedContracts, relatedNegotiations, relatedTx, logs] =
      await Promise.all([
        db
          .select()
          .from(personRoles)
          .where(and(eq(personRoles.agencyId, agencyId), eq(personRoles.personId, personId))),
        db
          .select()
          .from(properties)
          .where(and(eq(properties.agencyId, agencyId), eq(properties.ownerPersonId, personId))),
        db
          .select()
          .from(properties)
          .where(and(eq(properties.agencyId, agencyId), eq(properties.brokerPersonId, personId))),
        db
          .select()
          .from(contracts)
          .where(
            and(
              eq(contracts.agencyId, agencyId),
              or(
                eq(contracts.clientPersonId, personId),
                eq(contracts.ownerPersonId, personId),
                eq(contracts.guarantorPersonId, personId),
                eq(contracts.brokerPersonId, personId),
              ),
            ),
          ),
        db
          .select()
          .from(negotiations)
          .where(
            and(
              eq(negotiations.agencyId, agencyId),
              or(
                eq(negotiations.clientPersonId, personId),
                eq(negotiations.brokerPersonId, personId),
              ),
            ),
          ),
        db
          .select()
          .from(financialTransactions)
          .where(and(eq(financialTransactions.agencyId, agencyId), eq(financialTransactions.personId, personId))),
        db
          .select()
          .from(auditLogs)
          .where(
            and(
              eq(auditLogs.agencyId, agencyId),
              eq(auditLogs.entityType, 'person'),
              eq(auditLogs.entityId, String(personId)),
            ),
          )
          .orderBy(desc(auditLogs.createdAt))
          .limit(20),
      ]);

    res.json({
      person: {
        ...person,
        roles: roles.map((r) => r.roleType),
      },
      relationships: {
        ownedProperties: ownedProps,
        brokeredProperties: brokeredProps,
        contracts: relatedContracts,
        negotiations: relatedNegotiations,
        financialTransactions: relatedTx,
        history: logs,
      },
    });
  } catch (error) {
    console.error('Erro ao buscar ficha da pessoa:', error);
    res.status(500).json({ error: 'Falha ao carregar ficha completa da pessoa.' });
  }
});

router.post(
  '/people',
  requireAuth,
  requireAgency,
  requirePermission('people_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const body = req.body ?? {};
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const personType = body.personType === 'PJ' ? 'PJ' : 'PF';
    const normalizedDoc = normalizeDigits(body.documentNumber);
    const roles = sanitizeRoles(body.roles);

    if (fullName.length < 2) {
      return res.status(400).json({ error: 'Informe o nome completo ou razão social.' });
    }

    const docError = validateDocument(normalizedDoc, personType);
    if (docError) {
      return res.status(400).json({ error: docError });
    }

    if (roles.length === 0) {
      return res.status(400).json({ error: 'Selecione ao menos uma categoria/papel para o cadastro.' });
    }

    try {
      if (normalizedDoc) {
        const existing = await db
          .select()
          .from(people)
          .where(and(eq(people.agencyId, agencyId), eq(people.documentNumber, normalizedDoc)))
          .limit(1);

        if (existing.length > 0) {
          return res.status(409).json({
            error: `Já existe um cadastro com este ${personType === 'PJ' ? 'CNPJ' : 'CPF'}: ${existing[0].fullName}.`,
            existingPersonId: existing[0].id,
            existingPersonName: existing[0].fullName,
          });
        }
      }

      const created = await db.transaction(async (tx) => {
        const [person] = await tx
          .insert(people)
          .values({
            agencyId,
            fullName,
            personType,
            documentNumber: normalizedDoc || null,
            birthDate: body.birthDate ? String(body.birthDate).trim() : null,
            phone: body.phone ? String(body.phone).trim() : null,
            whatsapp: body.whatsapp ? String(body.whatsapp).trim() : null,
            email: body.email ? String(body.email).trim() : null,
            zipCode: body.zipCode ? String(body.zipCode).trim() : null,
            street: body.street ? String(body.street).trim() : null,
            number: body.number ? String(body.number).trim() : null,
            complement: body.complement ? String(body.complement).trim() : null,
            neighborhood: body.neighborhood ? String(body.neighborhood).trim() : null,
            city: body.city ? String(body.city).trim() : null,
            state: body.state ? String(body.state).trim().toUpperCase().slice(0, 2) : null,
            maritalStatus: body.maritalStatus ? String(body.maritalStatus).trim() : null,
            profession: body.profession ? String(body.profession).trim() : null,
            internalNotes: body.internalNotes ? String(body.internalNotes).trim() : null,
          })
          .returning();

        await tx.insert(personRoles).values(
          roles.map((roleType) => ({
            agencyId,
            personId: person.id,
            roleType,
          })),
        );

        await tx.insert(auditLogs).values({
          agencyId,
          actorUserId: req.dbUser!.id,
          action: 'create',
          entityType: 'person',
          entityId: String(person.id),
          summary: `Pessoa "${person.fullName}" cadastrada (${roles.join(', ')}).`,
        });

        return { ...person, roles };
      });

      res.status(201).json({ person: created });
    } catch (error: any) {
      console.error('Erro ao cadastrar pessoa:', error);
      res.status(500).json({ error: error.message || 'Falha ao cadastrar pessoa.' });
    }
  },
);

router.patch(
  '/people/:id',
  requireAuth,
  requireAgency,
  requirePermission('people_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const personId = Number(req.params.id);
    if (!Number.isInteger(personId) || personId <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    const body = req.body ?? {};
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const personType = body.personType === 'PJ' ? 'PJ' : 'PF';
    const normalizedDoc = normalizeDigits(body.documentNumber);
    const roles = sanitizeRoles(body.roles);

    if (fullName.length < 2) {
      return res.status(400).json({ error: 'Nome completo é obrigatório.' });
    }
    const docError = validateDocument(normalizedDoc, personType);
    if (docError) {
      return res.status(400).json({ error: docError });
    }
    if (roles.length === 0) {
      return res.status(400).json({ error: 'Selecione ao menos um papel para esta pessoa.' });
    }

    try {
      const [current] = await db
        .select()
        .from(people)
        .where(and(eq(people.agencyId, agencyId), eq(people.id, personId)))
        .limit(1);

      if (!current) {
        return res.status(404).json({ error: 'Pessoa não encontrada.' });
      }

      if (normalizedDoc) {
        const duplicate = await db
          .select()
          .from(people)
          .where(and(eq(people.agencyId, agencyId), eq(people.documentNumber, normalizedDoc)))
          .limit(1);
        if (duplicate.length > 0 && duplicate[0].id !== personId) {
          return res.status(409).json({
            error: `Este documento já pertence a ${duplicate[0].fullName}.`,
          });
        }
      }

      const updated = await db.transaction(async (tx) => {
        const [person] = await tx
          .update(people)
          .set({
            fullName,
            personType,
            documentNumber: normalizedDoc || null,
            birthDate: body.birthDate ? String(body.birthDate).trim() : null,
            phone: body.phone ? String(body.phone).trim() : null,
            whatsapp: body.whatsapp ? String(body.whatsapp).trim() : null,
            email: body.email ? String(body.email).trim() : null,
            zipCode: body.zipCode ? String(body.zipCode).trim() : null,
            street: body.street ? String(body.street).trim() : null,
            number: body.number ? String(body.number).trim() : null,
            complement: body.complement ? String(body.complement).trim() : null,
            neighborhood: body.neighborhood ? String(body.neighborhood).trim() : null,
            city: body.city ? String(body.city).trim() : null,
            state: body.state ? String(body.state).trim().toUpperCase().slice(0, 2) : null,
            maritalStatus: body.maritalStatus ? String(body.maritalStatus).trim() : null,
            profession: body.profession ? String(body.profession).trim() : null,
            internalNotes: body.internalNotes ? String(body.internalNotes).trim() : null,
            updatedAt: new Date(),
          })
          .where(and(eq(people.agencyId, agencyId), eq(people.id, personId)))
          .returning();

        await tx
          .delete(personRoles)
          .where(and(eq(personRoles.agencyId, agencyId), eq(personRoles.personId, personId)));

        await tx.insert(personRoles).values(
          roles.map((roleType) => ({
            agencyId,
            personId,
            roleType,
          })),
        );

        await tx.insert(auditLogs).values({
          agencyId,
          actorUserId: req.dbUser!.id,
          action: 'update',
          entityType: 'person',
          entityId: String(personId),
          summary: `Cadastro de "${person.fullName}" atualizado.`,
        });

        return { ...person, roles };
      });

      res.json({ person: updated });
    } catch (error) {
      console.error('Erro ao atualizar pessoa:', error);
      res.status(500).json({ error: 'Falha ao atualizar cadastro.' });
    }
  },
);

router.delete(
  '/people/:id',
  requireAuth,
  requireAgency,
  requirePermission('people_delete'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const personId = Number(req.params.id);
    if (!Number.isInteger(personId) || personId <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    try {
      const linkedContracts = await db
        .select({ id: contracts.id })
        .from(contracts)
        .where(and(eq(contracts.agencyId, agencyId), eq(contracts.clientPersonId, personId)))
        .limit(1);

      if (linkedContracts.length > 0) {
        return res.status(409).json({
          error: 'Não é possível excluir esta pessoa pois há contratos vinculados.',
        });
      }

      const [deleted] = await db
        .delete(people)
        .where(and(eq(people.agencyId, agencyId), eq(people.id, personId)))
        .returning();

      if (!deleted) {
        return res.status(404).json({ error: 'Pessoa não encontrada.' });
      }

      await db.insert(auditLogs).values({
        agencyId,
        actorUserId: req.dbUser!.id,
        action: 'delete',
        entityType: 'person',
        entityId: String(personId),
        summary: `Cadastro de "${deleted.fullName}" excluído.`,
      });

      res.json({ deletedId: personId });
    } catch (error) {
      console.error('Erro ao excluir pessoa:', error);
      res.status(500).json({ error: 'Falha ao excluir cadastro.' });
    }
  },
);

export default router;
