// ---------------------------------------------------------------------------
// Projekt-hozzáférés: ki látja és ki szerkesztheti a projektet.
//
//   admin          minden projektet lát és szerkeszt
//   tulajdonos     a saját projektjét látja, szerkeszti, törli, és kiosztja a jogokat
//   szerkesztő     kiosztott jog (közvetlenül vagy csoporton át): lát és szerkeszt
//   olvasó         kiosztott jog, vagy „megosztás az egész csapattal”: csak lát
//
// A jog adható egy felhasználónak vagy egy csoportnak; ha valaki több úton
// is kap jogot, a legerősebb érvényes.
// ---------------------------------------------------------------------------

import { eq, inArray, or } from 'drizzle-orm';
import { getDb } from '@/lib/db';
import { projectAccess, projects, userGroupMembers, type users } from '@/lib/db/schema';

type User = typeof users.$inferSelect;
export type AccessRole = 'viewer' | 'editor';
export type ProjectPermission = 'admin' | 'owner' | 'editor' | 'viewer' | null;

export const isAccessRole = (v: unknown): v is AccessRole => v === 'viewer' || v === 'editor';

/** A jogosultság a tényekből: tiszta függvény, hogy tesztelhető legyen. */
export function resolvePermission(f: { admin: boolean; owner: boolean; shared: boolean; grants: AccessRole[] }): ProjectPermission {
  if (f.admin) return 'admin';
  if (f.owner) return 'owner';
  if (f.grants.includes('editor')) return 'editor';
  if (f.grants.length > 0 || f.shared) return 'viewer';
  return null;
}

export const canEdit = (p: ProjectPermission) => p === 'admin' || p === 'owner' || p === 'editor';
export const canManage = (p: ProjectPermission) => p === 'admin' || p === 'owner';

/** A felhasználó csoportjainak azonosítói. */
export async function userGroupIds(userId: number): Promise<number[]> {
  const db = await getDb();
  const rows = await db.select({ g: userGroupMembers.groupId }).from(userGroupMembers).where(eq(userGroupMembers.userId, userId));
  return rows.map((r) => r.g);
}

/** Projektenként a felhasználónak (közvetlenül vagy csoporton át) kiosztott jogok. */
export async function grantsByProject(userId: number): Promise<Map<number, AccessRole[]>> {
  const db = await getDb();
  const groups = await userGroupIds(userId);
  const cond = groups.length
    ? or(eq(projectAccess.userId, userId), inArray(projectAccess.groupId, groups))
    : eq(projectAccess.userId, userId);
  const rows = await db.select({ projectId: projectAccess.projectId, role: projectAccess.role }).from(projectAccess).where(cond);
  const out = new Map<number, AccessRole[]>();
  for (const r of rows) {
    if (!isAccessRole(r.role)) continue;
    out.set(r.projectId, [...(out.get(r.projectId) ?? []), r.role]);
  }
  return out;
}

/** A felhasználó joga egy projekthez. */
export async function projectPermission(user: User | null, projectId: number): Promise<ProjectPermission> {
  if (!user) return null;
  const db = await getDb();
  const [p] = await db.select({ ownerId: projects.ownerId, visibility: projects.visibility })
    .from(projects).where(eq(projects.id, projectId));
  if (!p) return null;
  const grants = user.role === 'admin' ? [] : (await grantsByProject(user.id)).get(projectId) ?? [];
  return resolvePermission({
    admin: user.role === 'admin', owner: p.ownerId === user.id, shared: p.visibility === 'shared', grants,
  });
}

export async function canEditProject(user: User | null, projectId: number): Promise<boolean> {
  return canEdit(await projectPermission(user, projectId));
}

export async function canManageProject(user: User | null, projectId: number): Promise<boolean> {
  return canManage(await projectPermission(user, projectId));
}
