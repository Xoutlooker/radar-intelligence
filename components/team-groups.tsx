import { tr, trf } from '@/lib/tr';
import { Trash2, Users, UserPlus, X } from 'lucide-react';
import { addGroupMember, createGroup, deleteGroup, removeGroupMember, renameGroup } from '@/app/team/actions';

type Group = { id: number; name: string; members: { id: number; name: string; email: string }[] };
type UserOpt = { id: number; name: string; email: string };

const input = 'rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2 text-sm outline-none placeholder:text-slate-600';
const btn = 'rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-slate-300 hover:bg-white/5';

/**
 * Csoportok a Csapat oldalon. Egy csoportnak projektjog osztható ki
 * (Beállítások → Projektek → Hozzáférés), és a csoport minden tagja megkapja.
 */
export function TeamGroups({ groups, users }: { groups: Group[]; users: UserOpt[] }) {
  return (
    <section className="panel px-5 py-4">
      <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-200">
        <Users className="size-4 text-sky-400" /> {tr("Groups")}
      </h2>
      <p className="mb-4 text-xs text-slate-500">
        {tr("Put users into groups, then give a group access to a project in Settings → Projects → Access. Every member of the group gets that access.")}
      </p>

      <div className="flex flex-col gap-3">
        {groups.map((g) => {
          const others = users.filter((u) => !g.members.some((m) => m.id === u.id));
          return (
            <div key={g.id} className="rounded-lg border border-[var(--border)] px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <form action={renameGroup} className="flex items-center gap-2">
                  <input type="hidden" name="id" value={g.id} />
                  <input name="name" defaultValue={g.name} aria-label={tr("Group name")} className={`${input} w-56 py-1.5 font-medium`} />
                  <button type="submit" className={`${btn} py-1.5 text-xs`}>{tr("Rename")}</button>
                </form>
                <span className="text-xs text-slate-500">{trf("{0} members", g.members.length)}</span>
                <form action={deleteGroup} className="ml-auto">
                  <input type="hidden" name="id" value={g.id} />
                  <button type="submit" title={tr("Delete group (its project access is removed too)")}
                    className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-red-400/80 hover:bg-red-500/10">
                    <Trash2 className="size-3.5" /> {tr("Delete group")}
                  </button>
                </form>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                {g.members.map((m) => (
                  <form key={m.id} action={removeGroupMember}
                    className="flex items-center gap-1 rounded-full bg-white/5 py-1 pl-3 pr-1 text-xs text-slate-300">
                    <input type="hidden" name="groupId" value={g.id} />
                    <input type="hidden" name="userId" value={m.id} />
                    <span title={m.email}>{m.name}</span>
                    <button type="submit" aria-label={trf("Remove {0} from the group", m.name)}
                      className="rounded-full p-0.5 text-slate-500 hover:bg-red-500/15 hover:text-red-300">
                      <X className="size-3" />
                    </button>
                  </form>
                ))}
                {g.members.length === 0 && <span className="text-xs text-slate-600">{tr("No members yet.")}</span>}
              </div>

              {others.length > 0 && (
                <form action={addGroupMember} className="mt-3 flex flex-wrap items-center gap-2">
                  <input type="hidden" name="groupId" value={g.id} />
                  <select name="userId" required defaultValue="" aria-label={tr("User")} className={`${input} py-1.5`}>
                    <option value="" disabled>{tr("Choose a user…")}</option>
                    {others.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.email})</option>)}
                  </select>
                  <button type="submit" className={`${btn} flex items-center gap-1 py-1.5 text-xs`}>
                    <UserPlus className="size-3.5" /> {tr("Add to group")}
                  </button>
                </form>
              )}
            </div>
          );
        })}
        {groups.length === 0 && <p className="text-xs text-slate-600">{tr("No groups yet.")}</p>}
      </div>

      <form action={createGroup} className="mt-4 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-4">
        <input name="name" required maxLength={80} placeholder={tr("New group name (e.g. Communications)")} className={`${input} w-72`} />
        <button type="submit" className={btn}>{tr("Create group")}</button>
      </form>
    </section>
  );
}
