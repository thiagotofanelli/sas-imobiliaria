import crypto from 'node:crypto';
import { Router } from 'express';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  agencyMembers,
  auditLogs,
  plans,
  saasSubscriptions,
  users,
} from '../db/schema.ts';
import { hashPassword } from '../lib/crypto.ts';
import {
  ALL_PERMISSION_KEYS,
  MemberRole,
  ROLE_DEFAULT_PERMISSIONS,
} from '../lib/permissions.ts';
import {
  AuthRequest,
  requireAgency,
  requireAuth,
  requirePermission,
} from '../middleware/auth.ts';

const router = Router();

const VALID_ROLES: Set<MemberRole> = new Set([
  'admin',
  'manager',
  'broker',
  'financial',
  'assistant',
  'viewer',
]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sanitizePermissions(
  role: MemberRole,
  raw: unknown,
): Record<string, boolean> {
  const defaults = ROLE_DEFAULT_PERMISSIONS[role];
  const result: Record<string, boolean> = {};
  const input =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  for (const key of ALL_PERMISSION_KEYS) {
    if (role === 'admin') {
      result[key] = true;
    } else if (typeof input[key] === 'boolean') {
      result[key] = input[key] as boolean;
    } else {
      result[key] = defaults[key];
    }
  }
  return result;
}

router.get(
  '/team/members',
  requireAuth,
  requireAgency,
  requirePermission('team_manage'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    try {
      const rows = await db
        .select({
          memberId: agencyMembers.id,
          userId: users.id,
          fullName: users.fullName,
          email: users.email,
          role: agencyMembers.role,
          permissionsJson: agencyMembers.permissionsJson,
          isActive: agencyMembers.isActive,
          passwordHash: users.passwordHash,
          createdAt: agencyMembers.createdAt,
        })
        .from(agencyMembers)
        .innerJoin(users, eq(agencyMembers.userId, users.id))
        .where(eq(agencyMembers.agencyId, agencyId))
        .orderBy(asc(agencyMembers.id));

      res.json({
        items: rows.map((r) => ({
          memberId: r.memberId,
          userId: r.userId,
          fullName: r.fullName,
          email: r.email,
          role: r.role as MemberRole,
          permissionsJson: r.permissionsJson || {},
          isActive: r.isActive,
          hasPassword: Boolean(r.passwordHash),
          createdAt: r.createdAt,
        })),
      });
    } catch (error) {
      console.error('Erro ao listar equipe:', error);
      res.status(500).json({ error: 'Falha ao carregar funcionários da imobiliária.' });
    }
  },
);

router.post(
  '/team/members',
  requireAuth,
  requireAgency,
  requirePermission('team_manage'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const body = req.body ?? {};
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    const role = (typeof body.role === 'string' && VALID_ROLES.has(body.role as MemberRole)
      ? body.role
      : 'assistant') as MemberRole;

    if (role === 'admin' && req.memberRole !== 'admin') {
      return res.status(403).json({
        error: 'Apenas administradores gerais podem atribuir o perfil Administrador.',
      });
    }

    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'Informe um e-mail válido para o funcionário.' });
    }

    try {
      // Verifica limite de usuários do plano ativo
      const [sub] = await db
        .select({ maxUsers: plans.maxUsers })
        .from(saasSubscriptions)
        .innerJoin(plans, eq(saasSubscriptions.planId, plans.id))
        .where(eq(saasSubscriptions.agencyId, agencyId))
        .orderBy(desc(saasSubscriptions.createdAt))
        .limit(1);

      const [{ activeCount }] = await db
        .select({ activeCount: sql<number>`count(*)::int` })
        .from(agencyMembers)
        .where(and(eq(agencyMembers.agencyId, agencyId), eq(agencyMembers.isActive, true)));

      if (sub && activeCount >= sub.maxUsers) {
        return res.status(409).json({
          error: `Limite de ${sub.maxUsers} usuário(s) ativos do plano atingido.`,
        });
      }

      const [existingUser] = await db
        .select()
        .from(users)
        .where(sql`lower(${users.email}) = ${email}`)
        .limit(1);

      let targetUserId: number;
      if (existingUser) {
        const [alreadyMember] = await db
          .select({ id: agencyMembers.id })
          .from(agencyMembers)
          .where(
            and(
              eq(agencyMembers.agencyId, agencyId),
              eq(agencyMembers.userId, existingUser.id),
            ),
          )
          .limit(1);
        if (alreadyMember) {
          return res.status(409).json({
            error: 'Este usuário já faz parte da equipe desta imobiliária.',
          });
        }
        targetUserId = existingUser.id;
      } else {
        if (fullName.length < 2) {
          return res.status(400).json({ error: 'Informe o nome completo do funcionário.' });
        }
        if (password.length < 6) {
          return res.status(400).json({
            error: 'Defina uma senha inicial com pelo menos 6 caracteres.',
          });
        }
        const [newUser] = await db
          .insert(users)
          .values({
            uid: `local:${crypto.randomUUID()}`,
            email,
            fullName,
            passwordHash: hashPassword(password),
          })
          .returning();
        targetUserId = newUser.id;
      }

      const permissionsJson = sanitizePermissions(role, body.permissionsJson);
      const [createdMember] = await db
        .insert(agencyMembers)
        .values({
          agencyId,
          userId: targetUserId,
          role,
          permissionsJson,
          isActive: body.isActive !== false,
        })
        .returning();

      await db.insert(auditLogs).values({
        agencyId,
        actorUserId: req.dbUser!.id,
        action: 'create',
        entityType: 'agency_member',
        entityId: String(createdMember.id),
        summary: `Funcionário "${fullName || email}" adicionado com perfil ${role}.`,
      });

      res.status(201).json({ member: createdMember });
    } catch (error) {
      console.error('Erro ao cadastrar funcionário:', error);
      res.status(500).json({ error: 'Falha ao cadastrar funcionário na equipe.' });
    }
  },
);

router.patch(
  '/team/members/:memberId',
  requireAuth,
  requireAgency,
  requirePermission('team_manage'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const memberId = Number(req.params.memberId);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    const body = req.body ?? {};
    try {
      const [current] = await db
        .select()
        .from(agencyMembers)
        .where(and(eq(agencyMembers.agencyId, agencyId), eq(agencyMembers.id, memberId)))
        .limit(1);

      if (!current) {
        return res.status(404).json({ error: 'Funcionário não encontrado nesta imobiliária.' });
      }

      const nextRole = (
        typeof body.role === 'string' && VALID_ROLES.has(body.role as MemberRole)
          ? body.role
          : current.role
      ) as MemberRole;

      if (
        (nextRole === 'admin' || current.role === 'admin') &&
        req.memberRole !== 'admin'
      ) {
        return res.status(403).json({
          error: 'Apenas administradores gerais podem alterar contas Administrador.',
        });
      }

      const nextIsActive =
        typeof body.isActive === 'boolean' ? body.isActive : current.isActive;

      // Impede remover ou desativar o último administrador ativo
      if (
        current.role === 'admin' &&
        (nextRole !== 'admin' || !nextIsActive)
      ) {
        const [{ adminCount }] = await db
          .select({ adminCount: sql<number>`count(*)::int` })
          .from(agencyMembers)
          .where(
            and(
              eq(agencyMembers.agencyId, agencyId),
              eq(agencyMembers.role, 'admin'),
              eq(agencyMembers.isActive, true),
            ),
          );
        if (adminCount <= 1) {
          return res.status(409).json({
            error: 'A imobiliária precisa manter pelo menos um administrador ativo.',
          });
        }
      }

      if (typeof body.newPassword === 'string' && body.newPassword.length > 0 && body.newPassword.length < 6) {
        return res.status(400).json({ error: 'A nova senha deve ter pelo menos 6 caracteres.' });
      }

      const nextPermissions =
        body.permissionsJson !== undefined
          ? sanitizePermissions(nextRole, body.permissionsJson)
          : current.permissionsJson;

      const [updatedMember] = await db
        .update(agencyMembers)
        .set({
          role: nextRole,
          permissionsJson: nextPermissions,
          isActive: nextIsActive,
          updatedAt: new Date(),
        })
        .where(and(eq(agencyMembers.agencyId, agencyId), eq(agencyMembers.id, memberId)))
        .returning();

      const userUpdates: Record<string, any> = {};
      if (typeof body.fullName === 'string' && body.fullName.trim().length >= 2) {
        userUpdates.fullName = body.fullName.trim();
      }
      if (typeof body.newPassword === 'string' && body.newPassword.length > 0) {
        userUpdates.passwordHash = hashPassword(body.newPassword);
      }
      if (Object.keys(userUpdates).length > 0) {
        userUpdates.updatedAt = new Date();
        await db.update(users).set(userUpdates).where(eq(users.id, current.userId));
      }

      await db.insert(auditLogs).values({
        agencyId,
        actorUserId: req.dbUser!.id,
        action: 'update',
        entityType: 'agency_member',
        entityId: String(memberId),
        summary: `Permissões e perfil de acesso atualizados (cargo: ${nextRole}, ativo: ${nextIsActive ? 'sim' : 'não'}).`,
      });

      res.json({ member: updatedMember });
    } catch (error) {
      console.error('Erro ao atualizar permissões do funcionário:', error);
      res.status(500).json({ error: 'Falha ao salvar permissões do funcionário.' });
    }
  },
);

router.delete(
  '/team/members/:memberId',
  requireAuth,
  requireAgency,
  requirePermission('team_manage'),
  async (req: AuthRequest, res) => {
    const agencyId = req.agencyId!;
    const memberId = Number(req.params.memberId);
    if (!Number.isInteger(memberId) || memberId <= 0) {
      return res.status(400).json({ error: 'Identificador inválido.' });
    }

    try {
      const [current] = await db
        .select()
        .from(agencyMembers)
        .where(and(eq(agencyMembers.agencyId, agencyId), eq(agencyMembers.id, memberId)))
        .limit(1);

      if (!current) {
        return res.status(404).json({ error: 'Funcionário não encontrado.' });
      }
      if (current.userId === req.dbUser!.id) {
        return res.status(409).json({ error: 'Você não pode remover seu próprio acesso.' });
      }
      if (current.role === 'admin' && req.memberRole !== 'admin') {
        return res.status(403).json({ error: 'Apenas administradores podem remover outro administrador.' });
      }
      if (current.role === 'admin' && current.isActive) {
        const [{ adminCount }] = await db
          .select({ adminCount: sql<number>`count(*)::int` })
          .from(agencyMembers)
          .where(
            and(
              eq(agencyMembers.agencyId, agencyId),
              eq(agencyMembers.role, 'admin'),
              eq(agencyMembers.isActive, true),
            ),
          );
        if (adminCount <= 1) {
          return res.status(409).json({
            error: 'A imobiliária precisa manter pelo menos um administrador ativo.',
          });
        }
      }

      await db
        .delete(agencyMembers)
        .where(and(eq(agencyMembers.agencyId, agencyId), eq(agencyMembers.id, memberId)));

      await db.insert(auditLogs).values({
        agencyId,
        actorUserId: req.dbUser!.id,
        action: 'delete',
        entityType: 'agency_member',
        entityId: String(memberId),
        summary: `Vínculo de acesso #${memberId} removido da imobiliária.`,
      });

      res.json({ deletedMemberId: memberId });
    } catch (error) {
      console.error('Erro ao remover funcionário:', error);
      res.status(500).json({ error: 'Falha ao remover funcionário.' });
    }
  },
);

export default router;
