import { Request, Response, NextFunction } from 'express';
import { DecodedIdToken } from 'firebase-admin/auth';
import { and, eq, sql } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from '../lib/crypto.ts';
import { hasPermission, MemberRole, PermissionKey } from '../lib/permissions.ts';
import { db } from '../db/index.ts';
import { agencies, agencyMembers, users } from '../db/schema.ts';

export type { MemberRole };

export interface DbUserRecord {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  isSaasAdmin: boolean;
  hasPassword: boolean;
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  dbUser?: DbUserRecord;
  agencyId?: number;
  memberRole?: MemberRole;
  memberPermissions?: Record<string, boolean>;
}

function toSafeDbUser(row: typeof users.$inferSelect): DbUserRecord {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    fullName: row.fullName,
    avatarUrl: row.avatarUrl,
    isSaasAdmin: row.isSaasAdmin,
    hasPassword: Boolean(row.passwordHash),
  };
}

async function upsertAuthenticatedUser(decoded: DecodedIdToken): Promise<DbUserRecord> {
  try {
    const email = (decoded.email ?? `${decoded.uid}@usuario.local`).trim().toLowerCase();
    const fullName = decoded.name ?? email.split('@')[0];
    const avatarUrl = decoded.picture ?? null;

    const [byUid] = await db
      .select()
      .from(users)
      .where(eq(users.uid, decoded.uid))
      .limit(1);

    if (byUid) {
      const [updated] = await db
        .update(users)
        .set({
          email,
          fullName,
          avatarUrl,
          updatedAt: new Date(),
        })
        .where(eq(users.id, byUid.id))
        .returning();
      return toSafeDbUser(updated);
    }

    if (decoded.email && decoded.email_verified) {
      const [byEmail] = await db
        .select()
        .from(users)
        .where(sql`lower(${users.email}) = ${email}`)
        .limit(1);

      if (byEmail) {
        const [linked] = await db
          .update(users)
          .set({
            uid: decoded.uid,
            fullName: byEmail.fullName || fullName,
            avatarUrl: avatarUrl || byEmail.avatarUrl,
            updatedAt: new Date(),
          })
          .where(eq(users.id, byEmail.id))
          .returning();
        return toSafeDbUser(linked);
      }
    }

    const [inserted] = await db
      .insert(users)
      .values({
        uid: decoded.uid,
        email,
        fullName,
        avatarUrl,
      })
      .returning();

    return toSafeDbUser(inserted);
  } catch (error) {
    console.error('Erro ao sincronizar usuário autenticado:', error);
    throw new Error('Falha ao autenticar perfil de usuário.', { cause: error });
  }
}

export const requireAuth = async (req: AuthRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Não autorizado: token de sessão ausente.' });
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    return res.status(401).json({ error: 'Não autorizado: token inválido.' });
  }

  if (token.startsWith('imob1.')) {
    const payload = verifySessionToken(token);
    if (!payload) {
      return res.status(401).json({ error: 'Sessão expirada ou token inválido.' });
    }
    try {
      const [userRow] = await db
        .select()
        .from(users)
        .where(eq(users.id, payload.userId))
        .limit(1);
      if (!userRow) {
        return res.status(401).json({ error: 'Usuário não encontrado.' });
      }
      req.dbUser = toSafeDbUser(userRow);
      return next();
    } catch (error) {
      console.error('Erro na validação de sessão:', error);
      return res.status(500).json({ error: 'Erro interno de autenticação.' });
    }
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    req.dbUser = await upsertAuthenticatedUser(decoded);
    next();
  } catch (error) {
    console.error('Erro na validação do token Firebase:', error);
    return res.status(401).json({ error: 'Sessão expirada ou token inválido.' });
  }
};

export const requireAgency = async (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.dbUser) {
    return res.status(401).json({ error: 'Usuário não autenticado.' });
  }

  const rawHeader = req.headers['x-agency-id'];
  const requestedAgencyId =
    typeof rawHeader === 'string' && rawHeader.trim() !== '' ? Number(rawHeader) : null;

  if (requestedAgencyId !== null && (!Number.isInteger(requestedAgencyId) || requestedAgencyId <= 0)) {
    return res.status(400).json({ error: 'Identificador de imobiliária inválido.' });
  }

  try {
    const conditions = [
      eq(agencyMembers.userId, req.dbUser.id),
      eq(agencyMembers.isActive, true),
    ];
    if (requestedAgencyId !== null) {
      conditions.push(eq(agencyMembers.agencyId, requestedAgencyId));
    }

    const membership = await db
      .select({
        agencyId: agencyMembers.agencyId,
        role: agencyMembers.role,
        permissionsJson: agencyMembers.permissionsJson,
        agencyStatus: agencies.status,
      })
      .from(agencyMembers)
      .innerJoin(agencies, eq(agencyMembers.agencyId, agencies.id))
      .where(and(...conditions))
      .limit(1);

    if (!membership.length) {
      return res.status(403).json({
        error: 'Acesso negado: você não possui vínculo ativo com esta imobiliária.',
      });
    }

    if (membership[0].agencyStatus !== 'active') {
      return res.status(403).json({
        error: 'Esta imobiliária está suspensa ou cancelada. Contate o administrador.',
      });
    }

    req.agencyId = membership[0].agencyId;
    req.memberRole = membership[0].role as MemberRole;
    req.memberPermissions = membership[0].permissionsJson ?? {};
    next();
  } catch (error) {
    console.error('Erro ao validar vínculo multiempresa:', error);
    return res.status(500).json({ error: 'Erro interno ao verificar permissões da imobiliária.' });
  }
};

export const requireRole = (allowedRoles: MemberRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.memberRole || !allowedRoles.includes(req.memberRole)) {
      return res.status(403).json({
        error: 'Seu perfil de acesso não possui permissão para executar esta operação.',
      });
    }
    next();
  };
};

export const requirePermission = (permission: PermissionKey) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!hasPermission(req.memberRole, req.memberPermissions, permission)) {
      return res.status(403).json({
        error: 'Você não possui permissão configurada para esta funcionalidade. Solicite acesso ao gestor.',
      });
    }
    next();
  };
};

export const requireSaasAdmin = (req: AuthRequest, res: Response, next: NextFunction) => {
  if (!req.dbUser) {
    return res.status(401).json({ error: 'Usuário não autenticado.' });
  }
  if (!req.dbUser.isSaasAdmin) {
    return res.status(403).json({
      error: 'Acesso restrito ao administrador geral (Super Admin) da plataforma.',
    });
  }
  next();
};

