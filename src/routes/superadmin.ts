import { Router } from 'express';
import { asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  agencies,
  agencyMembers,
  plans,
  properties,
  saasSubscriptions,
  users,
} from '../db/schema.ts';
import { AuthRequest, requireAuth, requireSaasAdmin } from '../middleware/auth.ts';

const router = Router();

const VALID_AGENCY_STATUSES = new Set(['active', 'suspended', 'cancelled']);
const VALID_SUB_STATUSES = new Set(['trial', 'active', 'past_due', 'cancelled']);

function parsePositiveId(raw: string): number | null {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function sanitizeSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

// Todas as rotas abaixo exigem autenticação + permissão isSaasAdmin verificada no servidor
router.use('/superadmin', requireAuth, requireSaasAdmin);

// Visão geral executiva da plataforma
router.get('/superadmin/overview', async (_req: AuthRequest, res) => {
  try {
    const [[agencyStats], [userStats], [propStats], [planStats], activeSubs] = await Promise.all([
      db
        .select({
          total: sql<number>`count(*)::int`,
          active: sql<number>`count(*) filter (where ${agencies.status} = 'active')::int`,
          suspended: sql<number>`count(*) filter (where ${agencies.status} = 'suspended')::int`,
          cancelled: sql<number>`count(*) filter (where ${agencies.status} = 'cancelled')::int`,
        })
        .from(agencies),
      db
        .select({
          total: sql<number>`count(*)::int`,
          superAdmins: sql<number>`count(*) filter (where ${users.isSaasAdmin} = true)::int`,
        })
        .from(users),
      db.select({ total: sql<number>`count(*)::int` }).from(properties),
      db
        .select({
          total: sql<number>`count(*)::int`,
          active: sql<number>`count(*) filter (where ${plans.isActive} = true)::int`,
        })
        .from(plans),
      db
        .select({
          agencyId: saasSubscriptions.agencyId,
          status: saasSubscriptions.status,
          amountCents: saasSubscriptions.amountCents,
          agencyStatus: agencies.status,
        })
        .from(saasSubscriptions)
        .innerJoin(agencies, eq(saasSubscriptions.agencyId, agencies.id))
        .orderBy(desc(saasSubscriptions.id)),
    ]);

    // Pega apenas a assinatura mais recente de cada imobiliária
    const latestByAgency = new Map<
      number,
      { status: string; amountCents: number; agencyStatus: string }
    >();
    for (const s of activeSubs) {
      if (!latestByAgency.has(s.agencyId)) {
        latestByAgency.set(s.agencyId, s);
      }
    }

    let mrrCents = 0;
    let freeAgencies = 0;
    let paidAgencies = 0;
    let trialAgencies = 0;

    for (const sub of latestByAgency.values()) {
      if (sub.agencyStatus !== 'active') continue;
      if (sub.status === 'trial') {
        trialAgencies += 1;
      } else if (sub.status === 'active') {
        if (sub.amountCents === 0) {
          freeAgencies += 1;
        } else {
          paidAgencies += 1;
          mrrCents += Number(sub.amountCents || 0);
        }
      }
    }

    res.json({
      agencies: agencyStats || { total: 0, active: 0, suspended: 0, cancelled: 0 },
      users: userStats || { total: 0, superAdmins: 0 },
      propertiesTotal: propStats?.total || 0,
      plans: planStats || { total: 0, active: 0 },
      mrrCents,
      paidAgencies,
      freeAgencies,
      trialAgencies,
    });
  } catch (error) {
    console.error('Erro ao carregar resumo Super Admin:', error);
    res.status(500).json({ error: 'Falha ao carregar métricas da plataforma.' });
  }
});

// Listar todos os planos (ativos e inativos) com contagem de imobiliárias
router.get('/superadmin/plans', async (_req: AuthRequest, res) => {
  try {
    const [planRows, subRows] = await Promise.all([
      db.select().from(plans).orderBy(asc(plans.monthlyPriceCents), asc(plans.id)),
      db
        .select({
          agencyId: saasSubscriptions.agencyId,
          planId: saasSubscriptions.planId,
        })
        .from(saasSubscriptions)
        .orderBy(desc(saasSubscriptions.id)),
    ]);

    const latestPlanByAgency = new Map<number, number>();
    for (const s of subRows) {
      if (!latestPlanByAgency.has(s.agencyId)) {
        latestPlanByAgency.set(s.agencyId, s.planId);
      }
    }
    const countByPlan = new Map<number, number>();
    for (const pid of latestPlanByAgency.values()) {
      countByPlan.set(pid, (countByPlan.get(pid) || 0) + 1);
    }

    res.json({
      items: planRows.map((p) => ({
        ...p,
        agenciesCount: countByPlan.get(p.id) || 0,
      })),
    });
  } catch (error) {
    console.error('Erro ao listar planos:', error);
    res.status(500).json({ error: 'Falha ao carregar planos.' });
  }
});

// Criar novo plano SaaS
router.post('/superadmin/plans', async (req: AuthRequest, res) => {
  const { name, code, description, monthlyPriceCents, maxUsers, maxProperties, featuresJson, isActive } =
    req.body || {};

  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanCode = sanitizeSlug(typeof code === 'string' && code.trim() ? code : cleanName);
  const cleanDesc = typeof description === 'string' ? description.trim() : '';
  const price = Math.round(Number(monthlyPriceCents ?? 0));
  const usersLimit = Math.round(Number(maxUsers ?? 5));
  const propsLimit = Math.round(Number(maxProperties ?? 100));

  if (cleanName.length < 2 || cleanName.length > 80) {
    return res.status(400).json({ error: 'Informe um nome de plano entre 2 e 80 caracteres.' });
  }
  if (cleanCode.length < 2) {
    return res.status(400).json({ error: 'Código do plano inválido.' });
  }
  if (!Number.isFinite(price) || price < 0 || price > 100_000_000) {
    return res.status(400).json({ error: 'Valor da mensalidade inválido.' });
  }
  if (!Number.isFinite(usersLimit) || usersLimit < 1 || usersLimit > 100_000) {
    return res.status(400).json({ error: 'Limite de usuários inválido (mínimo 1).' });
  }
  if (!Number.isFinite(propsLimit) || propsLimit < 1 || propsLimit > 1_000_000) {
    return res.status(400).json({ error: 'Limite de imóveis inválido (mínimo 1).' });
  }

  const features = Array.isArray(featuresJson)
    ? featuresJson
        .filter((f): f is string => typeof f === 'string')
        .map((f) => f.trim())
        .filter(Boolean)
        .slice(0, 30)
    : [];

  try {
    const [existing] = await db
      .select({ id: plans.id })
      .from(plans)
      .where(eq(plans.code, cleanCode))
      .limit(1);
    if (existing) {
      return res.status(409).json({ error: 'Já existe um plano com esse código.' });
    }

    const [created] = await db
      .insert(plans)
      .values({
        code: cleanCode,
        name: cleanName,
        description: cleanDesc || `Plano ${cleanName}`,
        monthlyPriceCents: price,
        maxUsers: usersLimit,
        maxProperties: propsLimit,
        featuresJson: features,
        isActive: isActive !== false,
      })
      .returning();

    res.status(201).json({ plan: created });
  } catch (error) {
    console.error('Erro ao criar plano:', error);
    res.status(500).json({ error: 'Falha ao criar plano.' });
  }
});

// Editar plano existente (preço, limites, nome, recursos, ativo/inativo)
router.put('/superadmin/plans/:id', async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Plano inválido.' });

  const { name, description, monthlyPriceCents, maxUsers, maxProperties, featuresJson, isActive } =
    req.body || {};

  const cleanName = typeof name === 'string' ? name.trim() : '';
  const cleanDesc = typeof description === 'string' ? description.trim() : '';
  const price = Math.round(Number(monthlyPriceCents));
  const usersLimit = Math.round(Number(maxUsers));
  const propsLimit = Math.round(Number(maxProperties));

  if (cleanName.length < 2 || cleanName.length > 80) {
    return res.status(400).json({ error: 'Informe um nome de plano entre 2 e 80 caracteres.' });
  }
  if (!Number.isFinite(price) || price < 0 || price > 100_000_000) {
    return res.status(400).json({ error: 'Valor da mensalidade inválido.' });
  }
  if (!Number.isFinite(usersLimit) || usersLimit < 1 || usersLimit > 100_000) {
    return res.status(400).json({ error: 'Limite de usuários inválido (mínimo 1).' });
  }
  if (!Number.isFinite(propsLimit) || propsLimit < 1 || propsLimit > 1_000_000) {
    return res.status(400).json({ error: 'Limite de imóveis inválido (mínimo 1).' });
  }

  const features = Array.isArray(featuresJson)
    ? featuresJson
        .filter((f): f is string => typeof f === 'string')
        .map((f) => f.trim())
        .filter(Boolean)
        .slice(0, 30)
    : undefined;

  try {
    const [updated] = await db
      .update(plans)
      .set({
        name: cleanName,
        description: cleanDesc || `Plano ${cleanName}`,
        monthlyPriceCents: price,
        maxUsers: usersLimit,
        maxProperties: propsLimit,
        ...(features !== undefined ? { featuresJson: features } : {}),
        ...(typeof isActive === 'boolean' ? { isActive } : {}),
        updatedAt: new Date(),
      })
      .where(eq(plans.id, id))
      .returning();

    if (!updated) return res.status(404).json({ error: 'Plano não encontrado.' });
    res.json({ plan: updated });
  } catch (error) {
    console.error('Erro ao atualizar plano:', error);
    res.status(500).json({ error: 'Falha ao atualizar plano.' });
  }
});

// Listar todas as imobiliárias (tenants) com assinatura atual e contagens (sem segredos)
router.get('/superadmin/agencies', async (req: AuthRequest, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  const statusFilter =
    typeof req.query.status === 'string' && VALID_AGENCY_STATUSES.has(req.query.status)
      ? req.query.status
      : '';

  try {
    const agencyRows = await db
      .select({
        id: agencies.id,
        name: agencies.name,
        legalName: agencies.legalName,
        cnpj: agencies.cnpj,
        email: agencies.email,
        phone: agencies.phone,
        city: agencies.city,
        state: agencies.state,
        status: agencies.status,
        createdAt: agencies.createdAt,
      })
      .from(agencies)
      .where(
        search
          ? or(
              ilike(agencies.name, `%${search}%`),
              ilike(agencies.email, `%${search}%`),
              ilike(agencies.cnpj, `%${search}%`),
            )
          : undefined,
      )
      .orderBy(desc(agencies.createdAt));

    const filtered = statusFilter
      ? agencyRows.filter((a) => a.status === statusFilter)
      : agencyRows;

    const [subRows, planRows, memberCounts, propCounts, adminContacts] = await Promise.all([
      db.select().from(saasSubscriptions).orderBy(desc(saasSubscriptions.id)),
      db.select().from(plans),
      db
        .select({
          agencyId: agencyMembers.agencyId,
          count: sql<number>`count(*)::int`,
        })
        .from(agencyMembers)
        .where(eq(agencyMembers.isActive, true))
        .groupBy(agencyMembers.agencyId),
      db
        .select({
          agencyId: properties.agencyId,
          count: sql<number>`count(*)::int`,
        })
        .from(properties)
        .groupBy(properties.agencyId),
      db
        .select({
          agencyId: agencyMembers.agencyId,
          email: users.email,
          fullName: users.fullName,
          role: agencyMembers.role,
        })
        .from(agencyMembers)
        .innerJoin(users, eq(agencyMembers.userId, users.id))
        .where(eq(agencyMembers.isActive, true))
        .orderBy(asc(agencyMembers.id)),
    ]);

    const planMap = new Map(planRows.map((p) => [p.id, p]));
    const latestSubMap = new Map<number, typeof saasSubscriptions.$inferSelect>();
    for (const s of subRows) {
      if (!latestSubMap.has(s.agencyId)) latestSubMap.set(s.agencyId, s);
    }
    const memberCountMap = new Map(memberCounts.map((m) => [m.agencyId, m.count]));
    const propCountMap = new Map(propCounts.map((p) => [p.agencyId, p.count]));
    const ownerMap = new Map<number, { email: string; fullName: string }>();
    for (const c of adminContacts) {
      if (!ownerMap.has(c.agencyId) || c.role === 'admin') {
        ownerMap.set(c.agencyId, { email: c.email, fullName: c.fullName });
      }
    }

    res.json({
      items: filtered.map((a) => {
        const sub = latestSubMap.get(a.id) || null;
        const plan = sub ? planMap.get(sub.planId) || null : null;
        const owner = ownerMap.get(a.id) || null;
        const isLifetime = sub ? new Date(sub.currentPeriodEnd).getUTCFullYear() >= 2090 : false;
        return {
          ...a,
          ownerName: owner?.fullName || null,
          ownerEmail: owner?.email || a.email || null,
          membersCount: memberCountMap.get(a.id) || 0,
          propertiesCount: propCountMap.get(a.id) || 0,
          subscription: sub
            ? {
                id: sub.id,
                planId: sub.planId,
                planCode: plan?.code || null,
                planName: plan?.name || 'Plano',
                planListPriceCents: plan?.monthlyPriceCents ?? sub.amountCents,
                status: sub.status,
                amountCents: sub.amountCents,
                isFree: sub.amountCents === 0 && sub.status === 'active',
                isLifetime,
                currentPeriodStart: sub.currentPeriodStart,
                currentPeriodEnd: sub.currentPeriodEnd,
              }
            : null,
        };
      }),
    });
  } catch (error) {
    console.error('Erro ao listar imobiliárias:', error);
    res.status(500).json({ error: 'Falha ao carregar imobiliárias.' });
  }
});

// Ativar / suspender / cancelar acesso de uma imobiliária
router.put('/superadmin/agencies/:id/status', async (req: AuthRequest, res) => {
  const id = parsePositiveId(req.params.id);
  if (!id) return res.status(400).json({ error: 'Imobiliária inválida.' });

  const status = typeof req.body?.status === 'string' ? req.body.status.trim() : '';
  if (!VALID_AGENCY_STATUSES.has(status)) {
    return res.status(400).json({ error: 'Status inválido (use active, suspended ou cancelled).' });
  }

  try {
    const [updated] = await db
      .update(agencies)
      .set({ status, updatedAt: new Date() })
      .where(eq(agencies.id, id))
      .returning({ id: agencies.id, name: agencies.name, status: agencies.status });

    if (!updated) return res.status(404).json({ error: 'Imobiliária não encontrada.' });
    res.json({ agency: updated });
  } catch (error) {
    console.error('Erro ao alterar status da imobiliária:', error);
    res.status(500).json({ error: 'Falha ao alterar status.' });
  }
});

// Alterar plano, valor personalizado, dar acesso grátis/cortesia ou renovar validade
router.put('/superadmin/agencies/:id/subscription', async (req: AuthRequest, res) => {
  const agencyId = parsePositiveId(req.params.id);
  if (!agencyId) return res.status(400).json({ error: 'Imobiliária inválida.' });

  const { planId, status, amountCents, currentPeriodEnd, grantFree } = req.body || {};

  const numericPlanId = parsePositiveId(String(planId ?? ''));
  if (!numericPlanId) return res.status(400).json({ error: 'Selecione um plano válido.' });

  const cleanStatus =
    typeof status === 'string' && VALID_SUB_STATUSES.has(status) ? status : 'active';

  try {
    const [[agencyRow], [planRow]] = await Promise.all([
      db.select({ id: agencies.id }).from(agencies).where(eq(agencies.id, agencyId)).limit(1),
      db.select().from(plans).where(eq(plans.id, numericPlanId)).limit(1),
    ]);

    if (!agencyRow) return res.status(404).json({ error: 'Imobiliária não encontrada.' });
    if (!planRow) return res.status(404).json({ error: 'Plano não encontrado.' });

    const finalAmount =
      grantFree === true
        ? 0
        : amountCents !== undefined && amountCents !== null && amountCents !== ''
          ? Math.round(Number(amountCents))
          : planRow.monthlyPriceCents;

    if (!Number.isFinite(finalAmount) || finalAmount < 0 || finalAmount > 100_000_000) {
      return res.status(400).json({ error: 'Valor da mensalidade inválido.' });
    }

    let periodEnd: Date;
    if (typeof currentPeriodEnd === 'string' && currentPeriodEnd.trim()) {
      const parsed = new Date(
        /^\d{4}-\d{2}-\d{2}$/.test(currentPeriodEnd.trim())
          ? `${currentPeriodEnd.trim()}T23:59:59.000Z`
          : currentPeriodEnd.trim(),
      );
      if (Number.isNaN(parsed.getTime())) {
        return res.status(400).json({ error: 'Data de validade inválida.' });
      }
      periodEnd = parsed;
    } else {
      periodEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    }

    const [latestSub] = await db
      .select()
      .from(saasSubscriptions)
      .where(eq(saasSubscriptions.agencyId, agencyId))
      .orderBy(desc(saasSubscriptions.id))
      .limit(1);

    let savedSub;
    if (latestSub) {
      const [updated] = await db
        .update(saasSubscriptions)
        .set({
          planId: planRow.id,
          status: cleanStatus,
          amountCents: finalAmount,
          currentPeriodEnd: periodEnd,
          updatedAt: new Date(),
        })
        .where(eq(saasSubscriptions.id, latestSub.id))
        .returning();
      savedSub = updated;
    } else {
      const [inserted] = await db
        .insert(saasSubscriptions)
        .values({
          agencyId,
          planId: planRow.id,
          status: cleanStatus,
          amountCents: finalAmount,
          currentPeriodStart: new Date(),
          currentPeriodEnd: periodEnd,
        })
        .returning();
      savedSub = inserted;
    }

    // Se ativar ou conceder cortesia, garante que a imobiliária esteja ativa
    if (cleanStatus === 'active' || cleanStatus === 'trial') {
      await db
        .update(agencies)
        .set({ status: 'active', updatedAt: new Date() })
        .where(eq(agencies.id, agencyId));
    }

    res.json({ subscription: savedSub });
  } catch (error) {
    console.error('Erro ao atualizar assinatura da imobiliária:', error);
    res.status(500).json({ error: 'Falha ao atualizar assinatura.' });
  }
});

// Listar usuários cadastrados na plataforma (sem passwordHash)
router.get('/superadmin/users', async (req: AuthRequest, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
  try {
    const [userRows, memberships] = await Promise.all([
      db
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          isSaasAdmin: users.isSaasAdmin,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(
          search
            ? or(ilike(users.email, `%${search}%`), ilike(users.fullName, `%${search}%`))
            : undefined,
        )
        .orderBy(desc(users.isSaasAdmin), asc(users.id)),
      db
        .select({
          userId: agencyMembers.userId,
          agencyName: agencies.name,
          role: agencyMembers.role,
        })
        .from(agencyMembers)
        .innerJoin(agencies, eq(agencyMembers.agencyId, agencies.id))
        .where(eq(agencyMembers.isActive, true)),
    ]);

    const agenciesByUser = new Map<number, string[]>();
    for (const m of memberships) {
      const arr = agenciesByUser.get(m.userId) || [];
      arr.push(m.agencyName);
      agenciesByUser.set(m.userId, arr);
    }

    res.json({
      items: userRows.map((u) => ({
        ...u,
        agencies: agenciesByUser.get(u.id) || [],
      })),
    });
  } catch (error) {
    console.error('Erro ao listar usuários:', error);
    res.status(500).json({ error: 'Falha ao carregar usuários.' });
  }
});

// Promover ou remover acesso Super Admin de outro usuário (bloqueia auto-remoção)
router.put('/superadmin/users/:id/superadmin', async (req: AuthRequest, res) => {
  const targetId = parsePositiveId(req.params.id);
  if (!targetId) return res.status(400).json({ error: 'Usuário inválido.' });

  if (typeof req.body?.isSaasAdmin !== 'boolean') {
    return res.status(400).json({ error: 'Parâmetro isSaasAdmin inválido.' });
  }

  if (targetId === req.dbUser!.id && req.body.isSaasAdmin === false) {
    return res.status(400).json({
      error: 'Você não pode remover seu próprio acesso de Super Admin.',
    });
  }

  try {
    const [updated] = await db
      .update(users)
      .set({ isSaasAdmin: req.body.isSaasAdmin, updatedAt: new Date() })
      .where(eq(users.id, targetId))
      .returning({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        isSaasAdmin: users.isSaasAdmin,
      });

    if (!updated) return res.status(404).json({ error: 'Usuário não encontrado.' });
    res.json({ user: updated });
  } catch (error) {
    console.error('Erro ao atualizar permissão Super Admin:', error);
    res.status(500).json({ error: 'Falha ao atualizar permissão.' });
  }
});

export default router;
