import { tr } from '@/lib/tr';
import { KeyRound, Users, User as UserIcon } from 'lucide-react';
import { grantProjectAccess, revokeProjectAccess } from '@/app/settings/actions';
import { SubmitButton } from '@/components/submit-button';

export type AccessGrant = { id: number; kind: 'user' | 'group'; name: string; detail?: string; role: string };
type Opt = { id: number; name: string; detail?: string };

const select = 'rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2 py-2 text-sm outline-none';

/** Ki fér hozzá a projekthez: felhasználók és csoportok, olvasó vagy szerkesztő joggal. */
export function ProjectAccessPanel({ projectId, grants, users, groups, ownerName, shared }: {
  projectId: number; grants: AccessGrant[]; users: Opt[]; groups: Opt[]; ownerName: string | null; shared: boolean;
}) {
  const roleLabel = (r: string) => (r === 'editor' ? tr("Editor") : tr("Viewer"));
  return (
    <>
      <hr className="my-5 border-[var(--border)]" />
      <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-300">
        <KeyRound className="size-4 text-sky-400" /> {tr("Access")}
      </h3>
      <p className="mb-3 text-xs text-slate-500">
        {tr("Who can use this project besides admins. Viewers see the data and reports; editors can also change the settings, queries and sources. Only the owner or an admin can grant access or delete the project.")}
      </p>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
        {ownerName && <span>{tr("Owner:")} <span className="text-slate-200">{ownerName}</span></span>}
        {shared && <span>{tr("Shared with the whole team: everyone can view it.")}</span>}
      </div>

      <div className="flex flex-col gap-2">
        {grants.map((g) => (
          <div key={g.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-xs">
            {g.kind === 'group' ? <Users className="size-3.5 text-sky-300" /> : <UserIcon className="size-3.5 text-slate-400" />}
            <span className="text-slate-200">{g.name}</span>
            {g.detail && <span className="text-slate-500">{g.detail}</span>}
            <span className={`rounded-full px-2 py-0.5 ${g.role === 'editor' ? 'bg-amber-500/15 text-amber-200' : 'bg-sky-500/15 text-sky-200'}`}>
              {roleLabel(g.role)}
            </span>
            <form action={revokeProjectAccess} className="ml-auto">
              <input type="hidden" name="id" value={g.id} />
              <button type="submit" className="rounded-md px-2 py-1 text-red-400/80 hover:bg-red-500/10">{tr("remove")}</button>
            </form>
          </div>
        ))}
        {grants.length === 0 && <p className="text-xs text-slate-600">{tr("No one has been given access yet.")}</p>}
      </div>

      {(users.length > 0 || groups.length > 0) && (
        <form action={grantProjectAccess} className="mt-3 flex flex-wrap items-center gap-2">
          <input type="hidden" name="projectId" value={projectId} />
          <select name="target" required defaultValue="" aria-label={tr("User or group")} className={`${select} min-w-[220px]`}>
            <option value="" disabled>{tr("Choose a user or group…")}</option>
            {groups.length > 0 && (
              <optgroup label={tr("Groups")}>
                {groups.map((g) => <option key={`g${g.id}`} value={`g:${g.id}`}>{g.name}{g.detail ? ` (${g.detail})` : ''}</option>)}
              </optgroup>
            )}
            {users.length > 0 && (
              <optgroup label={tr("Users")}>
                {users.map((u) => <option key={`u${u.id}`} value={`u:${u.id}`}>{u.name}{u.detail ? ` (${u.detail})` : ''}</option>)}
              </optgroup>
            )}
          </select>
          <select name="role" defaultValue="viewer" aria-label={tr("Access level")} className={select}>
            <option value="viewer">{tr("Viewer")}</option>
            <option value="editor">{tr("Editor")}</option>
          </select>
          <SubmitButton pendingLabel={tr("Saving…")}
            className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm text-slate-300 hover:bg-white/5">
            {tr("Give access")}
          </SubmitButton>
        </form>
      )}
      <p className="mt-2 text-[11px] text-slate-600">
        {tr("Giving access again to the same user or group changes their level. Groups are managed in Settings → Team.")}
      </p>
    </>
  );
}
