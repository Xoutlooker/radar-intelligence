import { tr } from '@/lib/tr';
import { redirect } from 'next/navigation';
import { desc, sql } from 'drizzle-orm';
import { getDb } from '@/lib/db';
import { users, projects, userGroups, userGroupMembers } from '@/lib/db/schema';
import { getCurrentUser, isAdmin } from '@/lib/auth';
import { PageHeader } from '@/components/ui';
import { getT } from '@/lib/i18n';
import { TeamManager } from '@/components/team-manager';
import { TeamGroups } from '@/components/team-groups';

export const metadata = { title: tr("Team") };

export default async function TeamPage() {
  const t = await getT();
  const me = await getCurrentUser();
  if (!isAdmin(me)) redirect('/impostazioni/account');
  const db = await getDb();

  const rows = await db.select({
    id: users.id, name: users.name, email: users.email, role: users.role,
    aiEnabled: users.aiEnabled, mustChangePassword: users.mustChangePassword,
  }).from(users).orderBy(desc(sql`${users.role} = 'admin'`), users.name);

  // Conteggio progetti per proprietario (query separata: la subquery correlata è ambigua)
  const counts = await db.select({ ownerId: projects.ownerId, n: sql<number>`count(*)` })
    .from(projects).groupBy(projects.ownerId);
  const countByOwner = new Map(counts.map((c) => [c.ownerId, Number(c.n)]));

  // Csoportok a tagjaikkal
  const groupRows = await db.select().from(userGroups).orderBy(userGroups.name);
  const memberRows = await db.select({ groupId: userGroupMembers.groupId, userId: userGroupMembers.userId }).from(userGroupMembers);
  const byId = new Map(rows.map((r) => [r.id, r]));
  const groups = groupRows.map((g) => ({
    id: g.id, name: g.name,
    members: memberRows.filter((m) => m.groupId === g.id).map((m) => byId.get(m.userId)).filter((u) => u !== undefined)
      .map((u) => ({ id: u.id, name: u.name, email: u.email })),
  }));

  return (
    <>
      <PageHeader
        title={t('page.team.title', 'Team')}
        subtitle={tr("Manage access. Members with AI on “hold” collect data but don’t consume API until you enable them (requires budget).")}
      />
      <div className="flex flex-col gap-4">
        <TeamManager users={rows.map((r) => ({ ...r, projectCount: countByOwner.get(r.id) ?? 0 }))} />
        <TeamGroups groups={groups} users={rows.map((r) => ({ id: r.id, name: r.name, email: r.email }))} />
      </div>
    </>
  );
}
