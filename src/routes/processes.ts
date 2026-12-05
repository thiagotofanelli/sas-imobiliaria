import { Router } from 'express';
import { and, asc, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  ChecklistItem,
  contracts,
  documents,
  people,
  processComments,
  processes,
  processHistory,
  processStages,
  properties,
  users,
} from '../db/schema.ts';
import { AuthRequest, requireAgency, requireAuth, requirePermission } from '../middleware/auth.ts';

const router = Router();

const DEFAULT_STAGES = [
  { code: 'triagem', name: 'Triagem Inicial', sortOrder: 0, isSystem: true },
  { code: 'analise_cadastral', name: 'Análise Cadastral', sortOrder: 1, isSystem: true },
  { code: 'documentacao', name: 'Conferência Documental', sortOrder: 2, isSystem: true },
  { code: 'elaboracao', name: 'Elaboração / Minuta', sortOrder: 3, isSystem: true },
  { code: 'assinatura', name: 'Aguardando Assinatura', sortOrder: 4, isSystem: true },
  { code: 'concluido', name: 'Concluído', sortOrder: 5, isSystem: true },
];

const VALID_STATUSES = new Set(['open', 'in_progress', 'blocked', 'completed', 'cancelled']);
const VALID_PRIORITIES = new Set(['low', 'medium', 'high', 'urgent']);

async function ensureProcessStages(agencyId: number) {
  const existing = await db
    .select()
    .from(processStages)
    .where(eq(processStages.agencyId, agencyId))
    .orderBy(asc(processStages.sortOrder));
  if (existing.length > 0) return existing;

  for (const st of DEFAULT_STAGES) {
    await db
      .insert(processStages)
      .values({
        agencyId,
        code: st.code,
        name: st.name,
        sortOrder: st.sortOrder,
        isSystem: st.isSystem,
      })
      .onConflictDoNothing();
  }
  return await db
    .select()
    .from(processStages)
    .where(eq(processStages.agencyId, agencyId))
    .orderBy(asc(processStages.sortOrder));
}

function sanitizeChecklist(raw: unknown): ChecklistItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item: any) => item && typeof item.label === 'string' && item.label.trim().length > 0)
    .map((item: any, idx: number) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `chk_${Date.now()}_${idx}`,
      label: String(item.label).trim(),
      done: Boolean(item.done),
    }));
}

router.get('/processes', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const status = typeof req.query.status === 'string' ? req.query.status.trim() : '';
  const priority = typeof req.query.priority === 'string' ? req.query.priority.trim() : '';
  const type = typeof req.query.type === 'string' ? req.query.type.trim() : '';

  try {
    const stages = await ensureProcessStages(agencyId);

    const conditions = [eq(processes.agencyId, agencyId)];
    if (status && VALID_STATUSES.has(status)) conditions.push(eq(processes.status, status));
    if (priority && VALID_PRIORITIES.has(priority)) conditions.push(eq(processes.priority, priority));
    if (type) conditions.push(eq(processes.type, type));
    if (search) {
      const pattern = `%${search}%`;
      const cond = or(
        ilike(processes.processNumber, pattern),
        ilike(processes.title, pattern),
        ilike(processes.type, pattern),
      );
      if (cond) conditions.push(cond);
    }

    const rows = await db
      .select()
      .from(processes)
      .where(and(...conditions))
      .orderBy(desc(processes.updatedAt));

    const propIds = Array.from(
      new Set(rows.map((r) => r.propertyId).filter((id): id is number => id !== null)),
    );
    const personIds = Array.from(
      new Set(
        rows
          .flatMap((r) => [r.personId, r.assigneePersonId])
          .filter((id): id is number => id !== null),
      ),
    );
    const contractIds = Array.from(
      new Set(rows.map((r) => r.contractId).filter((id): id is number => id !== null)),
    );

    const [propsRows, peopleRows, contractsRows] = await Promise.all([
      propIds.length > 0
        ? db
            .select({ id: properties.id, internalCode: properties.internalCode, title: properties.title })
            .from(properties)
            .where(and(eq(properties.agencyId, agencyId), inArray(properties.id, propIds)))
        : Promise.resolve([]),
      personIds.length > 0
        ? db
            .select({ id: people.id, fullName: people.fullName })
            .from(people)
            .where(and(eq(people.agencyId, agencyId), inArray(people.id, personIds)))
        : Promise.resolve([]),
      contractIds.length > 0
        ? db
            .select({ id: contracts.id, code: contracts.code })
            .from(contracts)
            .where(and(eq(contracts.agencyId, agencyId), inArray(contracts.id, contractIds)))
        : Promise.resolve([]),
    ]);

    const propMap = new Map(propsRows.map((p) => [p.id, p]));
    const personMap = new Map(peopleRows.map((p) => [p.id, p.fullName]));
    const contractMap = new Map(contractsRows.map((c) => [c.id, c.code]));

    res.json({
      stages,
      items: rows.map((r) => ({
        ...r,
        personName: r.personId ? personMap.get(r.personId) ?? null : null,
        assigneeName: r.assigneePersonId ? personMap.get(r.assigneePersonId) ?? null : null,
        propertyCode: r.propertyId ? propMap.get(r.propertyId)?.internalCode ?? null : null,
        propertyTitle: r.propertyId ? propMap.get(r.propertyId)?.title ?? null : null,
        contractCode: r.contractId ? contractMap.get(r.contractId) ?? null : null,
      })),
    });
  } catch (error) {
    console.error('Erro ao listar processos:', error);
    res.status(500).json({ error: 'Falha ao consultar processos administrativos.' });
  }
});

router.post(
  '/processes/stages',
  requireAuth,
  requireAgency,
  requirePermission('processes_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (name.length < 2) {
      return res.status(400).json({ error: 'Informe o nome da etapa.' });
    }
    const code = name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');

    try {
      const current = await ensureProcessStages(agencyId);
      const maxOrder = current.reduce((m, s) => Math.max(m, s.sortOrder), 0);
      const [stage] = await db
        .insert(processStages)
        .values({
          agencyId,
          code: `${code}_${Date.now().toString().slice(-4)}`,
          name,
          sortOrder: maxOrder + 1,
          isSystem: false,
        })
        .returning();

      res.status(201).json({ stage });
    } catch (error) {
      console.error('Erro ao criar etapa:', error);
      res.status(500).json({ error: 'Falha ao adicionar etapa.' });
    }
  },
);

router.delete(
  '/processes/stages/:id',
  requireAuth,
  requireAgency,
  requirePermission('processes_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    try {
      const [stage] = await db
        .select()
        .from(processStages)
        .where(and(eq(processStages.agencyId, agencyId), eq(processStages.id, id)))
        .limit(1);
      if (!stage) return res.status(404).json({ error: 'Etapa não encontrada.' });
      if (stage.isSystem) {
        return res.status(409).json({ error: 'Etapas padrão do sistema não podem ser excluídas.' });
      }

      const inUse = await db
        .select({ id: processes.id })
        .from(processes)
        .where(and(eq(processes.agencyId, agencyId), eq(processes.stageCode, stage.code)))
        .limit(1);
      if (inUse.length > 0) {
        return res
          .status(409)
          .json({ error: 'Mova os processos desta etapa antes de excluí-la.' });
      }

      await db
        .delete(processStages)
        .where(and(eq(processStages.agencyId, agencyId), eq(processStages.id, id)));
      res.json({ deletedId: id });
    } catch (error) {
      console.error('Erro ao excluir etapa:', error);
      res.status(500).json({ error: 'Falha ao excluir etapa.' });
    }
  },
);

router.get('/processes/:id', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Identificador inválido.' });
  }

  try {
    const [proc] = await db
      .select()
      .from(processes)
      .where(and(eq(processes.agencyId, agencyId), eq(processes.id, id)))
      .limit(1);
    if (!proc) return res.status(404).json({ error: 'Processo não encontrado.' });

    const [comments, history, linkedDocs] = await Promise.all([
      db
        .select({
          id: processComments.id,
          comment: processComments.comment,
          createdAt: processComments.createdAt,
          authorName: users.fullName,
        })
        .from(processComments)
        .leftJoin(users, eq(processComments.authorUserId, users.id))
        .where(and(eq(processComments.agencyId, agencyId), eq(processComments.processId, id)))
        .orderBy(asc(processComments.createdAt)),
      db
        .select({
          id: processHistory.id,
          eventType: processHistory.eventType,
          description: processHistory.description,
          createdAt: processHistory.createdAt,
          actorName: users.fullName,
        })
        .from(processHistory)
        .leftJoin(users, eq(processHistory.actorUserId, users.id))
        .where(and(eq(processHistory.agencyId, agencyId), eq(processHistory.processId, id)))
        .orderBy(desc(processHistory.createdAt)),
      db
        .select({
          id: documents.id,
          title: documents.title,
          category: documents.category,
          fileName: documents.fileName,
          expiresAt: documents.expiresAt,
          createdAt: documents.createdAt,
        })
        .from(documents)
        .where(and(eq(documents.agencyId, agencyId), eq(documents.processId, id))),
    ]);

    res.json({ process: proc, comments, history, documents: linkedDocs });
  } catch (error) {
    console.error('Erro ao buscar detalhes do processo:', error);
    res.status(500).json({ error: 'Falha ao carregar ficha do processo.' });
  }
});

router.post(
  '/processes',
  requireAuth,
  requireAgency,
  requirePermission('processes_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const body = req.body ?? {};
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const type = typeof body.type === 'string' ? body.type.trim() : 'Análise Documental';
    const processNumber =
      typeof body.processNumber === 'string' && body.processNumber.trim()
        ? body.processNumber.trim().toUpperCase()
        : `PROC-${Date.now().toString().slice(-6)}`;

    if (title.length < 3) {
      return res.status(400).json({ error: 'Informe o título do processo administrativo.' });
    }

    try {
      const stages = await ensureProcessStages(agencyId);
      const validStageCode = stages.some((s) => s.code === body.stageCode)
        ? body.stageCode
        : stages[0].code;

      const created = await db.transaction(async (tx) => {
        const [proc] = await tx
          .insert(processes)
          .values({
            agencyId,
            processNumber,
            type,
            title,
            personId: body.personId ? Number(body.personId) : null,
            propertyId: body.propertyId ? Number(body.propertyId) : null,
            contractId: body.contractId ? Number(body.contractId) : null,
            assigneePersonId: body.assigneePersonId ? Number(body.assigneePersonId) : null,
            openedAt: body.openedAt ? String(body.openedAt) : new Date().toISOString().slice(0, 10),
            dueDate: body.dueDate ? String(body.dueDate) : null,
            stageCode: validStageCode,
            status: VALID_STATUSES.has(body.status) ? body.status : 'open',
            priority: VALID_PRIORITIES.has(body.priority) ? body.priority : 'medium',
            checklistJson: sanitizeChecklist(body.checklistJson),
            notes: body.notes ? String(body.notes).trim() : null,
          })
          .returning();

        await tx.insert(processHistory).values({
          agencyId,
          processId: proc.id,
          actorUserId: req.dbUser!.id,
          eventType: 'opened',
          description: `Processo ${proc.processNumber} (${proc.type}) aberto.`,
        });

        await tx.insert(auditLogs).values({
          agencyId,
          actorUserId: req.dbUser!.id,
          action: 'create',
          entityType: 'process',
          entityId: String(proc.id),
          summary: `Processo ${proc.processNumber} — "${proc.title}" criado.`,
        });

        return proc;
      });

      res.status(201).json({ process: created });
    } catch (error) {
      console.error('Erro ao abrir processo:', error);
      res.status(500).json({ error: 'Falha ao cadastrar processo administrativo.' });
    }
  },
);

router.patch(
  '/processes/:id',
  requireAuth,
  requireAgency,
  requirePermission('processes_write'),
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
        .from(processes)
        .where(and(eq(processes.agencyId, agencyId), eq(processes.id, id)))
        .limit(1);
      if (!current) return res.status(404).json({ error: 'Processo não encontrado.' });

      const stages = await ensureProcessStages(agencyId);
      const nextStage =
        body.stageCode && stages.some((s) => s.code === body.stageCode)
          ? body.stageCode
          : current.stageCode;
      const nextStatus =
        body.status && VALID_STATUSES.has(body.status) ? body.status : current.status;
      const nextPriority =
        body.priority && VALID_PRIORITIES.has(body.priority) ? body.priority : current.priority;

      const updated = await db.transaction(async (tx) => {
        const [proc] = await tx
          .update(processes)
          .set({
            title: typeof body.title === 'string' && body.title.trim() ? body.title.trim() : current.title,
            type: typeof body.type === 'string' && body.type.trim() ? body.type.trim() : current.type,
            stageCode: nextStage,
            status: nextStatus,
            priority: nextPriority,
            dueDate:
              body.dueDate !== undefined
                ? body.dueDate
                  ? String(body.dueDate).trim()
                  : null
                : current.dueDate,
            assigneePersonId:
              body.assigneePersonId !== undefined
                ? body.assigneePersonId
                  ? Number(body.assigneePersonId)
                  : null
                : current.assigneePersonId,
            checklistJson:
              body.checklistJson !== undefined
                ? sanitizeChecklist(body.checklistJson)
                : current.checklistJson,
            notes:
              body.notes !== undefined
                ? body.notes
                  ? String(body.notes).trim()
                  : null
                : current.notes,
            updatedAt: new Date(),
          })
          .where(and(eq(processes.agencyId, agencyId), eq(processes.id, id)))
          .returning();

        const descText =
          current.stageCode !== nextStage
            ? `Etapa alterada para "${stages.find((s) => s.code === nextStage)?.name || nextStage}".`
            : current.status !== nextStatus
              ? `Status alterado para "${nextStatus}".`
              : `Processo ${proc.processNumber} atualizado.`;

        await tx.insert(processHistory).values({
          agencyId,
          processId: id,
          actorUserId: req.dbUser!.id,
          eventType: 'updated',
          description: descText,
        });

        await tx.insert(auditLogs).values({
          agencyId,
          actorUserId: req.dbUser!.id,
          action: 'update',
          entityType: 'process',
          entityId: String(id),
          summary: `Processo ${proc.processNumber}: ${descText}`,
        });

        return proc;
      });

      res.json({ process: updated });
    } catch (error) {
      console.error('Erro ao atualizar processo:', error);
      res.status(500).json({ error: 'Falha ao atualizar processo.' });
    }
  },
);

router.post(
  '/processes/:id/comments',
  requireAuth,
  requireAgency,
  requirePermission('processes_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    const comment = typeof req.body?.comment === 'string' ? req.body.comment.trim() : '';
    if (!Number.isInteger(id) || id <= 0 || !comment) {
      return res.status(400).json({ error: 'Informe um comentário válido.' });
    }

    try {
      const [proc] = await db
        .select({ id: processes.id })
        .from(processes)
        .where(and(eq(processes.agencyId, agencyId), eq(processes.id, id)))
        .limit(1);
      if (!proc) return res.status(404).json({ error: 'Processo não encontrado.' });

      const [created] = await db
        .insert(processComments)
        .values({
          agencyId,
          processId: id,
          authorUserId: req.dbUser!.id,
          comment,
        })
        .returning();

      await db.insert(processHistory).values({
        agencyId,
        processId: id,
        actorUserId: req.dbUser!.id,
        eventType: 'comment',
        description: 'Novo comentário interno registrado.',
      });

      res.status(201).json({
        comment: {
          ...created,
          authorName: req.dbUser!.fullName,
        },
      });
    } catch (error) {
      console.error('Erro ao comentar no processo:', error);
      res.status(500).json({ error: 'Falha ao registrar comentário.' });
    }
  },
);

router.delete(
  '/processes/:id',
  requireAuth,
  requireAgency,
  requirePermission('processes_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    try {
      const [deleted] = await db
        .delete(processes)
        .where(and(eq(processes.agencyId, agencyId), eq(processes.id, id)))
        .returning();
      if (!deleted) return res.status(404).json({ error: 'Processo não encontrado.' });

      await db.insert(auditLogs).values({
        agencyId,
        actorUserId: req.dbUser!.id,
        action: 'delete',
        entityType: 'process',
        entityId: String(id),
        summary: `Processo ${deleted.processNumber} excluído.`,
      });

      res.json({ deletedId: id });
    } catch (error) {
      console.error('Erro ao excluir processo:', error);
      res.status(500).json({ error: 'Falha ao excluir processo.' });
    }
  },
);

export default router;
