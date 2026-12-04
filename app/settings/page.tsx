import { tr, trf, uiLocale } from '@/lib/tr';
import Link from 'next/link';
import { Plus, Trash2, Link2, Star, Radar, UploadCloud, Antenna } from 'lucide-react';
import { and, eq, gte } from 'drizzle-orm';
import { getDb } from '@/lib/db';
import { projectAccess, shareLinks, userGroupMembers, userGroups, users } from '@/lib/db/schema';
import { CopyButton } from '@/components/copy-button';
import { DeleteProject } from '@/components/delete-project';
import { SubmitButton } from '@/components/submit-button';
import { getBenchmarkEntities, getCurrentProject, getProjects } from '@/lib/data';
import { PageHeader, EmptyState } from '@/components/ui';
import { getT } from '@/lib/i18n';
import type { projects as projectsTable } from '@/lib/db/schema';
import { EditableEntity } from '@/components/editable-entity';
import { ProjectAccessPanel, type AccessGrant } from '@/components/project-access-panel';
import { getCurrentUser } from '@/lib/auth';
import { canManage, projectPermission } from '@/lib/project-access';
import {
  addEntity, createProject, createImportProject, createTalkwalkerProject, createShareLink, deleteEntity,
  revokeShareLink, setOwnBrand, updateEntity, updateProject, updateImportProject,
  updateTalkwalkerProject,
} from './actions';
import { listTalkwalkerTopics } from '@/lib/connectors/talkwalker';
import { RSS_MAX_FEEDS } from '@/lib/connectors/rss';
import { hydrateConnectorCredentials } from '@/lib/connector-credentials';

type Project = typeof projectsTable.$inferSelect;

const LANGS = [
  ['it', tr("Italian")], ['en', tr("English")], ['es', tr("Spanish")],
  ['fr', tr("French")], ['de', tr("German")], ['pt', tr("Portuguese")], ['hu', tr("Hungarian")],
] as const;

const COUNTRIES = [
  ['IT', tr("Italy")], ['US', tr("United States")], ['GB', tr("United Kingdom")], ['FR', tr("France")],
  ['DE', tr("Germany")], ['ES', tr("Spain")], ['BR', tr("Brazil")], ['MX', tr("Mexico")],
  ['CA', tr("Canada")], ['AU', tr("Australia")], ['IN', tr("India")], ['NL', tr("Netherlands")],
  ['PL', tr("Poland")], ['JP', tr("Japan")], ['HU', tr("Hungary")],
] as const;

const inputCls = 'w-full rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2 text-sm outline-none placeholder:text-slate-600';
const btnCls = 'rounded-lg bg-sky-500/90 px-5 py-2 text-sm font-medium text-slate-950 transition hover:bg-sky-400';

export const metadata = { title: tr("Projects") };

export default async function SettingsPage({ searchParams }: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const t = await getT();
  const sp = await searchParams;
  const [allProjects, current] = await Promise.all([getProjects(), getCurrentProject()]);
  if (allProjects.length === 0) return <EmptyState message={tr("No project.")} />;

  const isNew = sp.p === 'new';
  const newType = sp.type; // 'listening' | 'import' | 'talkwalker' | undefined (chooser)
  const selected = isNew
    ? null
    : allProjects.find((p) => p.id === Number(sp.p)) ?? current ?? allProjects[0];
  const entities = selected ? await getBenchmarkEntities(selected.id) : [];
  const perm = selected ? await projectPermission(await getCurrentUser(), selected.id) : null;
  const access = selected && canManage(perm) ? await loadAccess(selected) : null;

  // I topic si leggono da Talkwalker solo quando servono davvero: chiamata
  // gratuita ma con rate limit stretto (20/min), e un errore qui non deve
  // impedire di aprire le impostazioni — si mostra il motivo e si va avanti.
  let twTopics: { id: string; label: string }[] = [];
  let twTopicsError: string | null = null;
  if (selected?.mode === 'talkwalker' && selected.talkwalkerProject) {
    try {
      await hydrateConnectorCredentials();
      twTopics = await listTalkwalkerTopics(selected.talkwalkerProject);
    } catch (e) {
      twTopicsError = (e as Error).message;
    }
  }
  const db = await getDb();
  const activeShares = selected
    ? await db.select().from(shareLinks)
      .where(and(eq(shareLinks.projectId, selected.id), gte(shareLinks.expiresAt, new Date())))
    : [];
  const shareBase = process.env.APP_URL ?? '';

  return (
    <>
      <PageHeader
        title={t('page.settings.title', 'Projects')}
        subtitle={tr("Each project is an independent listening scope: query, languages, geographies and entities to compare")}
      />

      {/* Project tabs */}
      <div className="mb-0 flex flex-wrap items-end gap-1 border-b border-[var(--border)]">
        {allProjects.map((p) => {
          const active = !isNew && selected?.id === p.id;
          return (
            <Link
              key={p.id}
              href={`/settings?p=${p.id}`}
              className={`rounded-t-lg border border-b-0 px-4 py-2 text-sm transition ${
                active
                  ? 'border-[var(--border)] bg-[var(--panel)] font-medium text-sky-300'
                  : 'border-transparent text-slate-400 hover:bg-white/5 hover:text-slate-200'
              }`}
            >
              {p.name}
            </Link>
          );
        })}
        <Link
          href="/settings?p=new"
          className={`flex items-center gap-1.5 rounded-t-lg border border-b-0 px-4 py-2 text-sm transition ${
            isNew
              ? 'border-[var(--border)] bg-[var(--panel)] font-medium text-sky-300'
              : 'border-transparent text-slate-400 hover:bg-white/5 hover:text-slate-200'
          }`}
        >
          <Plus className="size-4" /> {tr("New project")}
        </Link>
      </div>

      <div className="mx-auto max-w-3xl">
        <div>
          {/* key legata al progetto: forza il remount dei campi (defaultValue) quando
              si cambia scheda, altrimenti gli input non controllati restano coi valori vecchi. */}
          <section key={isNew ? `new-${newType ?? 'choose'}` : selected?.id ?? 'none'} className="panel rounded-t-none border-t-0 px-5 py-5">
            {isNew ? (
              !newType ? (
                /* Passo 0: che tipo di progetto? */
                <div>
                  <h2 className="mb-3 text-sm font-semibold text-slate-300">{tr("What kind of project?")}</h2>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Link href="/settings?p=new&type=listening"
                      className="group flex flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-white/[0.02] px-4 py-4 transition hover:border-sky-500/50 hover:bg-sky-500/[0.05]">
                      <span className="flex items-center gap-2 text-sm font-semibold text-slate-100"><Radar className="size-4 text-sky-400" /> {tr("Listening")}</span>
                      <span className="text-xs leading-snug text-slate-400">{tr("Radar collects mentions automatically from the web — news, social, RSS. You set the keywords and sources.")}</span>
                    </Link>
                    <Link href="/settings?p=new&type=import"
                      className="group flex flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-white/[0.02] px-4 py-4 transition hover:border-sky-500/50 hover:bg-sky-500/[0.05]">
                      <span className="flex items-center gap-2 text-sm font-semibold text-slate-100"><UploadCloud className="size-4 text-sky-400" /> {tr("Import file")}</span>
                      <span className="text-xs leading-snug text-slate-400">{tr("Bring your own data from an Excel or CSV file — surveys, exports. Radar analyzes it the same way. No scraping.")}</span>
                    </Link>
                    <Link href="/settings?p=new&type=talkwalker"
                      className="group flex flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-white/[0.02] px-4 py-4 transition hover:border-teal-500/50 hover:bg-teal-500/[0.05]">
                      <span className="flex items-center gap-2 text-sm font-semibold text-slate-100"><Antenna className="size-4 text-teal-400" /> {tr("Talkwalker")}</span>
                      <span className="text-xs leading-snug text-slate-400">{tr("Read mentions live from your corporate Talkwalker account through its API. No scraping, no files — and it spends Talkwalker credits.")}</span>
                    </Link>
                  </div>
                </div>
              ) : newType === 'talkwalker' ? (
                <form action={createTalkwalkerProject} className="flex flex-col gap-4">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-300"><Antenna className="size-4 text-teal-400" /> {tr("New Talkwalker project")}</h2>
                  <p className="text-xs leading-relaxed text-slate-400">
                    {tr("No keywords here: the search is already written in Talkwalker. Point at the project, and Radar takes what it collects — including the tags and corrections made over there.")}
                  </p>
                  <TalkwalkerFields project={null} topics={[]} topicsError={null} />
                  <TalkwalkerNotice />
                  <p className="text-xs text-slate-500">{tr("Once created, you can narrow it down to specific topics of that Talkwalker project.")}</p>
                  <div className="mt-2 flex items-center gap-3 border-t border-[var(--border)] pt-4">
                    <SubmitButton className={btnCls} pendingLabel={tr("Creating project…")}>{tr("Create and build the queries →")}</SubmitButton>
                    <Link href="/settings?p=new" className="text-xs text-slate-500 hover:text-slate-300">{tr("← back")}</Link>
                  </div>
                </form>
              ) : newType === 'import' ? (
                <form action={createImportProject} className="flex flex-col gap-4">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-300"><UploadCloud className="size-4 text-sky-400" /> {tr("New import project")}</h2>
                  <label className="text-xs text-slate-400">
                    {tr("Project name")}
                    <input name="name" className={`${inputCls} mt-1`} placeholder={tr("e.g. Q2 survey exports")} required />
                  </label>
                  <label className="flex items-center gap-2 text-sm text-slate-300">
                    <input type="checkbox" name="shared" className="accent-sky-500" />
                    {tr("Share this project with the whole team (read-only for others)")}
                  </label>
                  <p className="text-xs text-slate-500">{tr("Next you’ll upload an Excel/CSV file and map its columns to Radar’s fields.")}</p>
                  <div className="mt-2 flex items-center gap-3 border-t border-[var(--border)] pt-4">
                    <SubmitButton className={btnCls} pendingLabel={tr("Creating…")}>{tr("Create & upload file")}</SubmitButton>
                    <Link href="/settings?p=new" className="text-xs text-slate-500 hover:text-slate-300">{tr("← back")}</Link>
                  </div>
                </form>
              ) : (
                <form action={createProject} className="flex flex-col gap-4">
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-300"><Radar className="size-4 text-sky-400" /> {tr("New listening project")}</h2>
                  <ProjectFields project={null} />
                  <div className="mt-2 flex items-center gap-3 border-t border-[var(--border)] pt-4">
                    <SubmitButton className={btnCls} pendingLabel={tr("Creating project…")}>{tr("Create and build the queries →")}</SubmitButton>
                    <Link href="/settings?p=new" className="text-xs text-slate-500 hover:text-slate-300">{tr("← back")}</Link>
                  </div>
                </form>
              )
            ) : selected && (
              <>
                {perm === 'viewer' && (
                  <p className="mb-4 rounded-lg border border-sky-500/25 bg-sky-500/[0.05] px-4 py-3 text-xs text-sky-200">
                    {tr("You can view this project, but you cannot change its settings. Ask the owner or an admin for editor access.")}
                  </p>
                )}
                {selected.mode === 'talkwalker' ? (
                  <>
                    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-teal-500/25 bg-teal-500/[0.05] px-4 py-3">
                      <span className="flex items-center gap-1.5 text-sm font-medium text-teal-200"><Antenna className="size-4" /> {tr("Talkwalker project")}</span>
                      <span className="text-xs text-slate-400">{tr("— mentions come from the corporate Talkwalker API. No other source is queried.")}</span>
                    </div>
                    <form action={updateTalkwalkerProject} className="flex flex-col gap-4">
                      <input type="hidden" name="id" value={selected.id} />
                      <TalkwalkerFields project={selected} topics={twTopics} topicsError={twTopicsError} />
                      <TalkwalkerNotice />
                      <div className="mt-2 border-t border-[var(--border)] pt-4">
                        <SubmitButton className={btnCls} pendingLabel={tr("Saving…")}>{tr("Save changes")}</SubmitButton>
                      </div>
                    </form>
                  </>
                ) : selected.mode === 'upload' ? (
                  <>
                    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-sky-500/25 bg-sky-500/[0.05] px-4 py-3">
                      <span className="flex items-center gap-1.5 text-sm font-medium text-sky-200"><UploadCloud className="size-4" /> {tr("Import project")}</span>
                      <span className="text-xs text-slate-400">{tr("— data comes from files you upload, not scraping.")}</span>
                      <Link href={`/import?project=${selected.id}`}
                        className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400">
                        <UploadCloud className="size-3.5" /> {tr("Import a file")}
                      </Link>
                    </div>
                    <form action={updateImportProject} className="flex flex-col gap-4">
                      <input type="hidden" name="id" value={selected.id} />
                      <label className="text-xs text-slate-400">
                        {tr("Project name")}
                        <input name="name" defaultValue={selected.name} className={`${inputCls} mt-1`} required />
                      </label>
                      <label className="flex items-center gap-2 text-sm text-slate-300">
                        <input type="checkbox" name="shared" defaultChecked={selected.visibility === 'shared'} className="accent-sky-500" />
                        {tr("Share this project with the whole team (read-only for others)")}
                      </label>
                      <div className="mt-2 border-t border-[var(--border)] pt-4">
                        <SubmitButton className={btnCls} pendingLabel={tr("Saving…")}>{tr("Save changes")}</SubmitButton>
                      </div>
                    </form>
                  </>
                ) : (
                  <form action={updateProject} className="flex flex-col gap-4">
                    <input type="hidden" name="id" value={selected.id} />
                    <ProjectFields project={selected} />
                    <div className="mt-2 flex flex-wrap items-center gap-3 border-t border-[var(--border)] pt-4">
                      <SubmitButton className={btnCls} pendingLabel={tr("Saving…")}>{tr("Save changes")}</SubmitButton>
                    </div>
                  </form>
                )}

                <hr className="my-5 border-[var(--border)]" />

                <h3 className="mb-1 text-sm font-semibold text-slate-300">{tr("Benchmark entities")}</h3>
                <p className="mb-3 text-xs text-slate-500">
                  {tr("Brands or competitors to compare on the Benchmark page: mentions citing these keywords are attributed to the entity. Saving a query plan updates the subject and the competitors here automatically; the others stay as they are. Mark one with the")} <Star className="inline size-3 -translate-y-px text-amber-400" /> {tr("to set it as")} <span className="text-amber-300">{tr("your brand")}</span> {tr("— this unlocks the Brand Health Index (your brand vs the market and the competitors).")}
                </p>
                <div className="flex flex-col gap-2">
                  {entities.map((e) => (
                    <EditableEntity
                      key={e.id} entity={e} projectId={selected.id} inputCls={inputCls}
                      updateEntity={updateEntity} setOwnBrand={setOwnBrand} deleteEntity={deleteEntity}
                    />
                  ))}
                  {entities.length === 0 && (
                    <p className="text-xs text-slate-600">{tr("No entities: add one to use Benchmark.")}</p>
                  )}
                </div>
                <form action={addEntity} className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <input type="hidden" name="projectId" value={selected.id} />
                  <input name="name" placeholder={tr("Entity name")} className={inputCls} required />
                  <input name="keywords" placeholder={tr("associated keywords (optional)")} className={inputCls} />
                  <SubmitButton pendingLabel={tr("Adding…")}
                    className="shrink-0 rounded-lg border border-[var(--border)] px-4 py-2 text-sm text-slate-300 hover:bg-white/5">
                    {tr("Add")}
                  </SubmitButton>
                </form>

                {access && <ProjectAccessPanel projectId={selected.id} {...access} />}

                <hr className="my-5 border-[var(--border)]" />

                <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-300">
                  <Link2 className="size-4 text-sky-400" /> {tr("Sharing")}
                </h3>
                <p className="mb-3 text-xs text-slate-500">
                  {tr("Create a read-only link to show the report to managers or clients without sharing the password. It expires on its own.")}
                </p>
                <div className="flex flex-col gap-2">
                  {activeShares.map((s) => (
                    <div key={s.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-white/5 px-3 py-2 text-xs">
                      <code className="truncate text-sky-300">{shareBase ? `${shareBase}/share/${s.token}` : `/share/${s.token}`}</code>
                      <span className="text-slate-500">{tr("expires ")}{s.expiresAt.toLocaleDateString(uiLocale())}</span>
                      <span className="ml-auto flex items-center gap-1">
                        <CopyButton text={shareBase ? `${shareBase}/share/${s.token}` : `/share/${s.token}`} />
                        <form action={revokeShareLink}>
                          <input type="hidden" name="id" value={s.id} />
                          <button type="submit" className="rounded-md px-2 py-1 text-red-400/80 hover:bg-red-500/10">{tr("revoke")}</button>
                        </form>
                      </span>
                    </div>
                  ))}
                  {activeShares.length === 0 && (
                    <p className="text-xs text-slate-600">{tr("No active link.")}</p>
                  )}
                </div>
                <form action={createShareLink} className="mt-3 flex items-center gap-2">
                  <input type="hidden" name="projectId" value={selected.id} />
                  <select name="days" defaultValue="7"
                    className="rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2 py-2 text-sm outline-none">
                    <option value="1">{tr("1 day")}</option>
                    <option value="7">{tr("7 days")}</option>
                    <option value="30">{tr("30 days")}</option>
                  </select>
                  <SubmitButton pendingLabel={tr("Creating link…")}
                    className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm text-slate-300 hover:bg-white/5">
                    {tr("Create shareable link")}
                  </SubmitButton>
                </form>

                {allProjects.length > 1 && (
                  <div className="mt-6 border-t border-red-500/20 pt-4">
                    <DeleteProject id={selected.id} name={selected.name} />
                  </div>
                )}
              </>
            )}
          </section>
          <p className="mt-2 px-1 text-[11px] text-slate-600">
            {tr("Note: every active project consumes API quota on each update — with the current budget, keep few of them. Source status and budget are now in")} <span className="text-slate-400">{tr("Settings → Sources & budget")}</span>.
          </p>
        </div>
      </div>
    </>
  );
}

/**
 * A Hozzáférés panel adatai. Csak a tulajdonos és az admin látja
 * (ők oszthatnak ki jogot).
 */
async function loadAccess(project: Project) {
  const db = await getDb();
  const allUsers = await db.select({ id: users.id, name: users.name, email: users.email, role: users.role }).from(users).orderBy(users.name);
  const groups = await db.select({ id: userGroups.id, name: userGroups.name }).from(userGroups).orderBy(userGroups.name);
  const members = await db.select({ groupId: userGroupMembers.groupId }).from(userGroupMembers);
  const rows = await db.select().from(projectAccess).where(eq(projectAccess.projectId, project.id)).orderBy(projectAccess.id);
  const userById = new Map(allUsers.map((u) => [u.id, u]));
  const groupById = new Map(groups.map((g) => [g.id, g]));
  const memberCount = (gid: number) => members.filter((m) => m.groupId === gid).length;
  const grants: AccessGrant[] = rows.flatMap((r): AccessGrant[] => {
    if (r.userId != null) {
      const u = userById.get(r.userId);
      return u ? [{ id: r.id, kind: 'user', name: u.name, detail: u.email, role: r.role }] : [];
    }
    const g = r.groupId != null ? groupById.get(r.groupId) : undefined;
    return g ? [{ id: r.id, kind: 'group', name: g.name, detail: trf("{0} members", memberCount(g.id)), role: r.role }] : [];
  });
  return {
    grants,
    // Az admin és a tulajdonos amúgy is mindent lát: őket nem kínáljuk fel.
    users: allUsers.filter((u) => u.role !== 'admin' && u.id !== project.ownerId).map((u) => ({ id: u.id, name: u.name, detail: u.email })),
    groups: groups.map((g) => ({ id: g.id, name: g.name, detail: trf("{0} members", memberCount(g.id)) })),
    ownerName: project.ownerId != null ? userById.get(project.ownerId)?.name ?? null : null,
    shared: project.visibility === 'shared',
  };
}

/** Project fields, shared between create and edit. */
/**
 * I campi di un progetto Talkwalker: da dove prendere i dati, non cosa cercare.
 *
 * I topic sono quelli già configurati in Talkwalker, letti dalla sua Resources
 * API: si spuntano, non si scrivono. Nessuna spunta = tutto quello che il
 * progetto raccoglie, che è il caso di chi vuole i dati prima delle domande.
 */
function TalkwalkerFields({ project, topics, topicsError }: {
  project: Project | null;
  topics: { id: string; label: string }[];
  topicsError: string | null;
}) {
  const chosen = new Set(project?.talkwalkerTopics ?? []);
  return (
    <>
      <label className="text-xs text-slate-400">
        {tr("Project name (in Radar)")}
        <input name="name" defaultValue={project?.name} className={`${inputCls} mt-1`}
          placeholder={tr("e.g. Corporate reputation")} required />
      </label>
      <label className="flex items-center gap-2 text-sm text-slate-300">
        <input type="checkbox" name="shared" defaultChecked={project?.visibility === 'shared'} className="accent-sky-500" />
        {tr("Share this project with the whole team (read-only for others)")}
      </label>
      <label className="text-xs text-slate-400">
        {tr("Talkwalker project id")}
        <input name="talkwalkerProject" defaultValue={project?.talkwalkerProject ?? ''}
          className={`${inputCls} mt-1`} placeholder={tr("e.g. kpnutesu_123456")} required />
        <span className="mt-1 block text-[11px] text-slate-500">
          {tr("Ask your CSM, or read it from the URL of the project inside Talkwalker.")}
        </span>
      </label>

      {project && (
      <fieldset className="rounded-lg border border-[var(--border)] bg-[var(--panel-2)]/40 px-4 py-3">
        <legend className="px-1 text-xs text-slate-400">{tr("Where the data comes from")}</legend>
        {topics.length > 0 ? (
          <>
            <p className="mb-2 text-[11px] text-slate-500">
              {tr("Topics configured in that Talkwalker project.")} <strong>{tr("Tick none to take everything")}</strong> {tr("it collects — you can always narrow later.")}
            </p>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {topics.map((t) => (
                <label key={t.id} className="flex items-center gap-1.5 text-sm text-slate-300">
                  <input type="checkbox" name="talkwalkerTopics" value={t.id}
                    defaultChecked={chosen.has(t.id)} className="accent-teal-500" />
                  <span className="truncate" title={t.label}>{t.label}</span>
                </label>
              ))}
            </div>
          </>
        ) : (
          <p className="text-[11px] leading-relaxed text-slate-500">
            {topicsError
              ? trf("Topics could not be read from Talkwalker: {0}. Radar will take everything the project collects.", topicsError)
              : tr("Once the token is set, the topics configured in this Talkwalker project appear here to tick. Until then Radar takes everything the project collects.")}
          </p>
        )}
      </fieldset>
      )}

      <label className="text-xs text-slate-400">
        <span className="text-violet-300">{tr("✨ Topic description")}</span> {tr("— optional: it doesn’t change what is fetched, it guides the AI relevance stars")}
        <textarea name="semanticContext" defaultValue={project?.semanticContext ?? ''} rows={2}
          className={`${inputCls} mt-1 resize-y`}
          placeholder={tr("e.g. Reputation of the group across insurance and mobility")} />
      </label>
    </>
  );
}

/** Il costo non è un dettaglio da nascondere: si spendono soldi del contratto. */
function TalkwalkerNotice() {
  return (
    <p className="rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-3 py-2 text-[11px] leading-relaxed text-amber-200/90">
      {tr("Each refresh runs one Talkwalker search per block of 40 keywords:")} <strong>{tr("10 credits per call plus 1 per result")}</strong>{tr(", taken from your Talkwalker contract. The token goes in Settings → Sources.")}
    </p>
  );
}

function ProjectFields({ project }: { project: Project | null }) {
  return (
    <>
      <label className="text-xs text-slate-400">
        {tr("Project name")}
        <input name="name" defaultValue={project?.name} className={`${inputCls} mt-1`}
          placeholder={tr("e.g. Renewable energy")} required />
      </label>
      <label className="flex items-center gap-2 text-sm text-slate-300">
        <input type="checkbox" name="shared" defaultChecked={project?.visibility === 'shared'} className="accent-sky-500" />
        {tr("Share this project with the whole team (read-only for others)")}
      </label>
      {project ? (
        // La query non si scrive più qui: ha una pagina sua, dove si
        // costruisce a parole, si prova e si modifica.
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-sky-500/25 bg-sky-500/[0.05] px-4 py-3">
          <div className="min-w-0 flex-1 text-xs text-slate-300">
            <p className="font-medium text-sky-200">{tr("What this project listens to")}</p>
            <p className="mt-0.5 text-slate-400">
              {project.queryPlan
                ? trf("{0} active queries built from: “{1}{2}”", project.queryPlan.queries.filter((q) => q.enabled).length, project.queryPlan.brief.slice(0, 140), project.queryPlan.brief.length > 140 ? '…' : '')
                : project.keywords.length
                  ? trf("Old-style query ({0}{1}). Open the query builder to turn it into building blocks.", project.keywords.slice(0, 4).join(', '), project.keywords.length > 4 ? '…' : '')
                  : tr("No query yet: the project collects nothing until you build one.")}
            </p>
          </div>
          <Link href={`/query?project=${project.id}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-sky-500 px-3 py-1.5 text-sm font-medium text-slate-950 hover:bg-sky-400">
            {tr("Open the query builder")}
          </Link>
        </div>
      ) : (
        <label className="text-xs text-slate-400">
          <span className="text-sky-300">{tr("What do you want to monitor?")}</span> {tr("— in plain words; next step, Radar turns it into queries you can test and edit")}
          <textarea name="semanticContext" rows={3}
            className={`${inputCls} mt-1 resize-y`}
            placeholder={tr("e.g. The company Acme in relation to worker protests, and its competitors Alfa, Beta and Gamma")} />
        </label>
      )}
      <fieldset className="text-xs text-slate-400">
        {tr("Languages (news editions and search)")}
        <div className="mt-1.5 flex flex-wrap gap-3">
          {LANGS.map(([code, label]) => (
            <label key={code} className="flex items-center gap-1.5 text-sm text-slate-300">
              <input type="checkbox" name="languages" value={code}
                defaultChecked={project ? project.languages.includes(code) : code === 'it' || code === 'en'}
                className="accent-sky-500" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="text-xs text-slate-400">
        {tr("Geographies (applies to news sources; no selection = worldwide)")}
        <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-4">
          {COUNTRIES.map(([code, label]) => (
            <label key={code} className="flex items-center gap-1.5 text-sm text-slate-300">
              <input type="checkbox" name="countries" value={code}
                defaultChecked={(project?.countries ?? []).includes(code)} className="accent-sky-500" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="text-xs text-slate-400">
        {tr("Telegram channels to watch (comma-separated usernames, e.g. @reuters)")}
        <input name="telegramChannels" defaultValue={(project?.telegramChannels ?? []).map((c) => `@${c}`).join(', ')}
          className={`${inputCls} mt-1`} placeholder={tr("e.g. @channel1, @channel2 (optional)")} />
      </label>
      <label className="text-xs text-slate-400">
        {tr("RSS/Atom feeds to follow (URLs comma- or newline-separated) — outlets, blogs, Google Alerts…")}
        <textarea name="rssFeeds" defaultValue={(project?.rssFeeds ?? []).join('\n')} rows={5}
          className={`${inputCls} mt-1 resize-y`}
          placeholder={trf("e.g. https://example.com/feed.xml (optional, max {0})", RSS_MAX_FEEDS)} />
      </label>
      <label className="text-xs text-slate-400">
        {tr("Brand tone of voice — used by Content Studio to write drafts")}
        <textarea name="brandVoice" defaultValue={project?.brandVoice ?? ''} rows={2}
          className={`${inputCls} mt-1 resize-y`}
          placeholder={tr("e.g. Professional but direct, informal, avoid unnecessary jargon (optional)")} />
      </label>
    </>
  );
}
