import { Router } from 'express';
import { and, desc, eq, ilike, inArray, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  auditLogs,
  contracts,
  documents,
  people,
  processes,
  properties,
  users,
} from '../db/schema.ts';
import { AuthRequest, MemberRole, requireAgency, requireAuth, requirePermission } from '../middleware/auth.ts';

const router = Router();

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const VALID_CATEGORIES = new Set([
  'rg_cnh',
  'cpf',
  'address_proof',
  'income_proof',
  'registry',
  'deed',
  'contract',
  'proxy',
  'inspection',
  'property_doc',
  'other',
]);

const VALID_ACCESS_LEVELS = new Set(['all', 'staff_only', 'managers_only', 'financial_only']);

function canAccessDocument(role: MemberRole, accessLevel: string): boolean {
  if (role === 'admin') return true;
  if (accessLevel === 'all') return true;
  if (accessLevel === 'staff_only') return role !== 'viewer';
  if (accessLevel === 'financial_only') return role === 'manager' || role === 'financial';
  if (accessLevel === 'managers_only') return role === 'manager';
  return false;
}

router.get('/documents', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
  const expiryFilter =
    typeof req.query.expiryFilter === 'string' ? req.query.expiryFilter.trim() : '';

  try {
    const conditions = [eq(documents.agencyId, agencyId)];
    if (category && VALID_CATEGORIES.has(category)) {
      conditions.push(eq(documents.category, category));
    }
    if (search) {
      const pattern = `%${search}%`;
      const cond = or(ilike(documents.title, pattern), ilike(documents.fileName, pattern));
      if (cond) conditions.push(cond);
    }

    const rows = await db
      .select({
        id: documents.id,
        agencyId: documents.agencyId,
        title: documents.title,
        category: documents.category,
        fileName: documents.fileName,
        mimeType: documents.mimeType,
        fileSize: documents.fileSize,
        expiresAt: documents.expiresAt,
        accessLevel: documents.accessLevel,
        personId: documents.personId,
        propertyId: documents.propertyId,
        contractId: documents.contractId,
        processId: documents.processId,
        notes: documents.notes,
        createdAt: documents.createdAt,
        uploadedByName: users.fullName,
      })
      .from(documents)
      .leftJoin(users, eq(documents.uploadedByUserId, users.id))
      .where(and(...conditions))
      .orderBy(desc(documents.createdAt));

    const permitted = rows.filter((d) => canAccessDocument(req.memberRole!, d.accessLevel));

    const todayIso = new Date().toISOString().slice(0, 10);
    const in30DaysIso = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);

    const withExpiry = permitted.filter((d) => {
      if (!expiryFilter) return true;
      if (expiryFilter === 'expired') return Boolean(d.expiresAt && d.expiresAt < todayIso);
      if (expiryFilter === 'expiring_soon') {
        return Boolean(d.expiresAt && d.expiresAt >= todayIso && d.expiresAt <= in30DaysIso);
      }
      return true;
    });

    const personIds = Array.from(
      new Set(withExpiry.map((d) => d.personId).filter((id): id is number => id !== null)),
    );
    const propIds = Array.from(
      new Set(withExpiry.map((d) => d.propertyId).filter((id): id is number => id !== null)),
    );
    const contractIds = Array.from(
      new Set(withExpiry.map((d) => d.contractId).filter((id): id is number => id !== null)),
    );
    const processIds = Array.from(
      new Set(withExpiry.map((d) => d.processId).filter((id): id is number => id !== null)),
    );

    const [peopleRows, propRows, contractRows, procRows] = await Promise.all([
      personIds.length > 0
        ? db
            .select({ id: people.id, fullName: people.fullName })
            .from(people)
            .where(and(eq(people.agencyId, agencyId), inArray(people.id, personIds)))
        : Promise.resolve([]),
      propIds.length > 0
        ? db
            .select({ id: properties.id, internalCode: properties.internalCode })
            .from(properties)
            .where(and(eq(properties.agencyId, agencyId), inArray(properties.id, propIds)))
        : Promise.resolve([]),
      contractIds.length > 0
        ? db
            .select({ id: contracts.id, code: contracts.code })
            .from(contracts)
            .where(and(eq(contracts.agencyId, agencyId), inArray(contracts.id, contractIds)))
        : Promise.resolve([]),
      processIds.length > 0
        ? db
            .select({ id: processes.id, processNumber: processes.processNumber })
            .from(processes)
            .where(and(eq(processes.agencyId, agencyId), inArray(processes.id, processIds)))
        : Promise.resolve([]),
    ]);

    const personMap = new Map(peopleRows.map((p) => [p.id, p.fullName]));
    const propMap = new Map(propRows.map((p) => [p.id, p.internalCode]));
    const contractMap = new Map(contractRows.map((c) => [c.id, c.code]));
    const procMap = new Map(procRows.map((p) => [p.id, p.processNumber]));

    res.json({
      items: withExpiry.map((d) => ({
        ...d,
        personName: d.personId ? personMap.get(d.personId) ?? null : null,
        propertyCode: d.propertyId ? propMap.get(d.propertyId) ?? null : null,
        contractCode: d.contractId ? contractMap.get(d.contractId) ?? null : null,
        processNumber: d.processId ? procMap.get(d.processId) ?? null : null,
        isExpired: Boolean(d.expiresAt && d.expiresAt < todayIso),
        isExpiringSoon: Boolean(d.expiresAt && d.expiresAt >= todayIso && d.expiresAt <= in30DaysIso),
      })),
    });
  } catch (error) {
    console.error('Erro ao listar documentos:', error);
    res.status(500).json({ error: 'Falha ao carregar repositório de documentos.' });
  }
});

router.get('/documents/:id/download', requireAuth, requireAgency, async (req: AuthRequest, res) => {
  const agencyId = req.agencyId!;
  const id = Number(req.params.id);
  const inline = req.query.inline === '1';

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: 'Identificador inválido.' });
  }

  try {
    const [doc] = await db
      .select()
      .from(documents)
      .where(and(eq(documents.agencyId, agencyId), eq(documents.id, id)))
      .limit(1);

    if (!doc) return res.status(404).json({ error: 'Documento não encontrado.' });

    if (!canAccessDocument(req.memberRole!, doc.accessLevel)) {
      return res.status(403).json({
        error: 'Seu perfil não possui permissão para visualizar ou baixar este documento.',
      });
    }

    const buffer = Buffer.from(doc.contentBase64, 'base64');
    const safeName = doc.fileName.replace(/[^\w.\-() ]+/g, '_');

    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${safeName}"`,
    );
    res.send(buffer);
  } catch (error) {
    console.error('Erro ao baixar documento:', error);
    res.status(500).json({ error: 'Falha ao processar arquivo.' });
  }
});

router.post(
  '/documents',
  requireAuth,
  requireAgency,
  requirePermission('documents_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const body = req.body ?? {};
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const category = VALID_CATEGORIES.has(body.category) ? body.category : 'other';
    const accessLevel = VALID_ACCESS_LEVELS.has(body.accessLevel) ? body.accessLevel : 'all';
    const fileName = typeof body.fileName === 'string' ? body.fileName.trim() : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim() : '';
    const contentBase64 = typeof body.contentBase64 === 'string' ? body.contentBase64.trim() : '';

    if (!title || !fileName || !contentBase64) {
      return res.status(400).json({ error: 'Informe título e selecione o arquivo para envio.' });
    }
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return res.status(400).json({
        error: 'Formato não permitido. Envie PDF, PNG, JPG, WEBP, DOCX ou TXT.',
      });
    }

    const cleanBase64 = contentBase64.replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) {
      return res.status(400).json({ error: 'O arquivo deve ter tamanho entre 1 byte e 5 MB.' });
    }

    try {
      const [created] = await db
        .insert(documents)
        .values({
          agencyId,
          title,
          category,
          fileName,
          mimeType,
          fileSize: buffer.length,
          contentBase64: cleanBase64,
          expiresAt: body.expiresAt ? String(body.expiresAt).trim() : null,
          accessLevel,
          personId: body.personId ? Number(body.personId) : null,
          propertyId: body.propertyId ? Number(body.propertyId) : null,
          contractId: body.contractId ? Number(body.contractId) : null,
          processId: body.processId ? Number(body.processId) : null,
          notes: body.notes ? String(body.notes).trim() : null,
          uploadedByUserId: req.dbUser!.id,
        })
        .returning({
          id: documents.id,
          title: documents.title,
          category: documents.category,
          fileName: documents.fileName,
          mimeType: documents.mimeType,
          fileSize: documents.fileSize,
          expiresAt: documents.expiresAt,
          accessLevel: documents.accessLevel,
          createdAt: documents.createdAt,
        });

      await db.insert(auditLogs).values({
        agencyId,
        actorUserId: req.dbUser!.id,
        action: 'upload',
        entityType: 'document',
        entityId: String(created.id),
        summary: `Documento "${created.title}" (${created.fileName}) anexado.`,
      });

      res.status(201).json({ document: created });
    } catch (error) {
      console.error('Erro ao salvar documento:', error);
      res.status(500).json({ error: 'Falha ao armazenar documento.' });
    }
  },
);

router.delete(
  '/documents/:id',
  requireAuth,
  requireAgency,
  requirePermission('documents_write'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    try {
      const [deleted] = await db
        .delete(documents)
        .where(and(eq(documents.agencyId, agencyId), eq(documents.id, id)))
        .returning({ id: documents.id, title: documents.title });

      if (!deleted) return res.status(404).json({ error: 'Documento não encontrado.' });

      await db.insert(auditLogs).values({
        agencyId,
        actorUserId: req.dbUser!.id,
        action: 'delete',
        entityType: 'document',
        entityId: String(id),
        summary: `Documento "${deleted.title}" excluído do repositório.`,
      });

      res.json({ deletedId: id });
    } catch (error) {
      console.error('Erro ao excluir documento:', error);
      res.status(500).json({ error: 'Falha ao excluir documento.' });
    }
  },
);

export default router;
