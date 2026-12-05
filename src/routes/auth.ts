import crypto from 'node:crypto';
import { Router } from 'express';
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { agencyMembers, users } from '../db/schema.ts';
import { hashPassword, signSessionToken, verifyPassword } from '../lib/crypto.ts';
import { isManagerRole } from '../lib/permissions.ts';
import { AuthRequest, requireAuth } from '../middleware/auth.ts';

const router = Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

router.post('/auth/login', async (req, res) => {
  const body = req.body ?? {};
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const portal = body.portal === 'manager' ? 'manager' : 'staff';

  if (!EMAIL_RE.test(email) || !password) {
    return res.status(400).json({ error: 'Informe um e-mail válido e sua senha.' });
  }

  try {
    const [userRow] = await db
      .select()
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1);

    if (!userRow || !userRow.passwordHash || !verifyPassword(password, userRow.passwordHash)) {
      return res.status(401).json({
        error: 'E-mail ou senha inválidos. Verifique suas credenciais.',
      });
    }

    const memberships = await db
      .select({
        agencyId: agencyMembers.agencyId,
        role: agencyMembers.role,
        permissionsJson: agencyMembers.permissionsJson,
        isActive: agencyMembers.isActive,
      })
      .from(agencyMembers)
      .where(and(eq(agencyMembers.userId, userRow.id), eq(agencyMembers.isActive, true)));

    if (portal === 'manager' && memberships.length > 0) {
      const hasManagerAccess = memberships.some((m) =>
        isManagerRole(m.role, m.permissionsJson),
      );
      if (!hasManagerAccess) {
        return res.status(403).json({
          error:
            'Esta conta possui perfil operacional de funcionário. Utilize a aba "Acesso Colaborador".',
        });
      }
    }

    const token = signSessionToken({
      userId: userRow.id,
      uid: userRow.uid,
      email: userRow.email,
    });

    res.json({
      token,
      portal,
      user: {
        id: userRow.id,
        uid: userRow.uid,
        email: userRow.email,
        fullName: userRow.fullName,
        avatarUrl: userRow.avatarUrl,
        isSaasAdmin: userRow.isSaasAdmin,
        hasPassword: true,
      },
    });
  } catch (error) {
    console.error('Erro no login por e-mail/senha:', error);
    res.status(500).json({ error: 'Falha interna ao realizar autenticação.' });
  }
});

router.post('/auth/register-manager', async (req, res) => {
  const body = req.body ?? {};
  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (fullName.length < 2) {
    return res.status(400).json({ error: 'Informe seu nome completo.' });
  }
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'Informe um e-mail corporativo válido.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'A senha deve ter no mínimo 6 caracteres.' });
  }

  try {
    const [existing] = await db
      .select({ id: users.id, passwordHash: users.passwordHash })
      .from(users)
      .where(sql`lower(${users.email}) = ${email}`)
      .limit(1);

    if (existing) {
      return res.status(409).json({
        error: existing.passwordHash
          ? 'Já existe uma conta cadastrada com este e-mail. Utilize a opção de entrar.'
          : 'Este e-mail já está vinculado ao acesso via Google. Entre com Google e defina uma senha nas Configurações.',
      });
    }

    const uid = `local:${crypto.randomUUID()}`;
    const [created] = await db
      .insert(users)
      .values({
        uid,
        email,
        fullName,
        passwordHash: hashPassword(password),
      })
      .returning();

    const token = signSessionToken({
      userId: created.id,
      uid: created.uid,
      email: created.email,
    });

    res.status(201).json({
      token,
      user: {
        id: created.id,
        uid: created.uid,
        email: created.email,
        fullName: created.fullName,
        avatarUrl: created.avatarUrl,
        isSaasAdmin: created.isSaasAdmin,
        hasPassword: true,
      },
    });
  } catch (error) {
    console.error('Erro ao cadastrar conta de gestor:', error);
    res.status(500).json({ error: 'Falha ao criar conta de gestor.' });
  }
});

router.post('/auth/set-password', requireAuth, async (req: AuthRequest, res) => {
  const body = req.body ?? {};
  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';

  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'A nova senha deve ter pelo menos 6 caracteres.' });
  }

  try {
    const [userRow] = await db
      .select()
      .from(users)
      .where(eq(users.id, req.dbUser!.id))
      .limit(1);

    if (!userRow) {
      return res.status(404).json({ error: 'Usuário não encontrado.' });
    }

    if (userRow.passwordHash && !verifyPassword(currentPassword, userRow.passwordHash)) {
      return res.status(401).json({ error: 'A senha atual informada está incorreta.' });
    }

    await db
      .update(users)
      .set({
        passwordHash: hashPassword(newPassword),
        updatedAt: new Date(),
      })
      .where(eq(users.id, userRow.id));

    res.json({ ok: true, hasPassword: true });
  } catch (error) {
    console.error('Erro ao atualizar senha:', error);
    res.status(500).json({ error: 'Falha ao salvar senha.' });
  }
});

export default router;
