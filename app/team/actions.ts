'use server';

import { tr } from '@/lib/tr';
import { randomBytes } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { and, eq } from 'drizzle-orm';
import { getDb } from '@/lib/db';
import { projectAccess, userGroupMembers, userGroups, users } from '@/lib/db/schema';
import { getCurrentUser, isAdmin } from '@/lib/auth';
import { hashPassword } from '@/lib/password';

async function requireAdmin() {
  const user = await getCurrentUser();
  return isAdmin(user) ? user : null;
}

// Alfabeto SENZA caratteri ambigui (0/O/o, 1/l/I): evita errori di digitazione
// quando la password temporanea viene dettata/riscritta a mano.
const PW_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';

function tempPassword(): string {
  // Password temporanea leggibile: 3 blocchi (es. "Kh7m-Rp2q-Wn5x")
  const bytes = randomBytes(12);
  let s = '';
  for (let i = 0; i < 12; i++) s += PW_ALPHABET[bytes[i] % PW_ALPHABET.length];
  return s.replace(/(.{4})(.{4})(.{4})/, '$1-$2-$3');
}

export type TeamActionState = { ok?: boolean; error?: string; tempPassword?: string; email?: string };

export async function addUser(_prev: TeamActionState, formData: FormData): Promise<TeamActionState> {
  if (!(await requireAdmin())) return { error: tr("not authorized") };
  const name = String(formData.get('name') ?? '').trim();
  const email = String(formData.get('email') ?? '').trim().toLowerCase();
  if (!name || !/^[^@]+@[^@]+\.[^@]+$/.test(email)) return { error: tr("Invalid name or email.") };

  const db = await getDb();
  const [exists] = await db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (exists) return { error: tr("A user with this email already exists.") };

  const pw = tempPassword();
  await db.insert(users).values({
    name, email, role: 'member', aiEnabled: 0, mustChangePassword: 1,
    passwordHash: hashPassword(pw),
  });
  revalidatePath('/team');
  return { ok: true, tempPassword: pw, email };
}

export async function resetPassword(_prev: TeamActionState, formData: FormData): Promise<TeamActionState> {
  if (!(await requireAdmin())) return { error: tr("not authorized") };
  const id = Number(formData.get('id'));
  if (!id) return { error: tr("invalid user") };
  const db = await getDb();
  const [u] = await db.select().from(users).where(eq(users.id, id));
  if (!u) return { error: tr("user not found") };
  const pw = tempPassword();
  await db.update(users).set({ passwordHash: hashPassword(pw), mustChangePassword: 1 }).where(eq(users.id, id));
  revalidatePath('/team');
  return { ok: true, tempPassword: pw, email: u.email };
}

export async function toggleAi(formData: FormData) {
  if (!(await requireAdmin())) return;
  const id = Number(formData.get('id'));
  const enable = formData.get('enable') === '1';
  if (!id) return;
  const db = await getDb();
  await db.update(users).set({ aiEnabled: enable ? 1 : 0 }).where(eq(users.id, id));
  revalidatePath('/team');
}

export async function deleteUser(formData: FormData) {
  const admin = await requireAdmin();
  if (!admin) return;
  const id = Number(formData.get('id'));
  if (!id || id === admin.id) return; // non elimina se stesso
  const db = await getDb();
  const [u] = await db.select({ role: users.role }).from(users).where(eq(users.id, id));
  if (u?.role === 'admin') return; // mai eliminare un admin
  await db.delete(userGroupMembers).where(eq(userGroupMembers.userId, id));
  await db.delete(projectAccess).where(eq(projectAccess.userId, id));
  await db.delete(users).where(eq(users.id, id));
  revalidatePath('/team');
}

// ---------------------------------------------------------------------------
// Csoportok (7. fázis): a projekt-hozzáférés csoportnak is kiosztható.
// ---------------------------------------------------------------------------

export async function createGroup(formData: FormData) {
  if (!(await requireAdmin())) return;
  const name = String(formData.get('name') ?? '').trim().slice(0, 80);
  if (!name) return;
  const db = await getDb();
  const [exists] = await db.select({ id: userGroups.id }).from(userGroups).where(eq(userGroups.name, name));
  if (!exists) await db.insert(userGroups).values({ name });
  revalidatePath('/impostazioni/team');
}

export async function renameGroup(formData: FormData) {
  if (!(await requireAdmin())) return;
  const id = Number(formData.get('id'));
  const name = String(formData.get('name') ?? '').trim().slice(0, 80);
  if (!id || !name) return;
  const db = await getDb();
  const [clash] = await db.select({ id: userGroups.id }).from(userGroups).where(eq(userGroups.name, name));
  if (clash && clash.id !== id) return;
  await db.update(userGroups).set({ name }).where(eq(userGroups.id, id));
  revalidatePath('/impostazioni/team');
}

export async function deleteGroup(formData: FormData) {
  if (!(await requireAdmin())) return;
  const id = Number(formData.get('id'));
  if (!id) return;
  const db = await getDb();
  // A tagság és a csoportnak kiosztott projektjogok is megszűnnek.
  await db.delete(userGroupMembers).where(eq(userGroupMembers.groupId, id));
  await db.delete(projectAccess).where(eq(projectAccess.groupId, id));
  await db.delete(userGroups).where(eq(userGroups.id, id));
  revalidatePath('/', 'layout');
}

export async function addGroupMember(formData: FormData) {
  if (!(await requireAdmin())) return;
  const groupId = Number(formData.get('groupId'));
  const userId = Number(formData.get('userId'));
  if (!groupId || !userId) return;
  const db = await getDb();
  const [exists] = await db.select({ id: userGroupMembers.id }).from(userGroupMembers)
    .where(and(eq(userGroupMembers.groupId, groupId), eq(userGroupMembers.userId, userId)));
  if (!exists) await db.insert(userGroupMembers).values({ groupId, userId });
  revalidatePath('/', 'layout');
}

export async function removeGroupMember(formData: FormData) {
  if (!(await requireAdmin())) return;
  const groupId = Number(formData.get('groupId'));
  const userId = Number(formData.get('userId'));
  if (!groupId || !userId) return;
  const db = await getDb();
  await db.delete(userGroupMembers)
    .where(and(eq(userGroupMembers.groupId, groupId), eq(userGroupMembers.userId, userId)));
  revalidatePath('/', 'layout');
}
