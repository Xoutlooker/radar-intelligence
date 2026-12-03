import { tr } from '@/lib/tr';
import { PageHeader, EmptyState } from '@/components/ui';
import { getT } from '@/lib/i18n';
import { getCurrentProject } from '@/lib/data';
import { claudeAvailable } from '@/lib/claude';
import { getMeta } from '@/lib/db';
import { isDemoMode } from '@/lib/session';
import { GenerateMd } from '@/components/generate-md';

export const metadata = { title: tr("What changed") };

export default async function ChangesPage() {
  const t = await getT();
  const project = await getCurrentProject();
  if (!project) return <EmptyState message={t('ui.noProject', 'No project configured.')} />;
  const cached = await getMeta<string>(`compare:${project.id}:${new Date().toISOString().slice(0, 10)}`);

  return (
    <>
      <PageHeader
        title={t('page.changes.title', 'What changed')}
        subtitle={t('page.changes.subtitle', 'Smart comparison: the last 7 days vs the previous 7, explained in words')}
      />
      {await claudeAvailable() && !isDemoMode() ? (
        <GenerateMd
          endpoint="/api/compare"
          responseKey="comparison"
          buttonLabel={tr("Generate the weekly comparison")}
          busyLabel={tr("Comparing the two weeks…")}
          hint={tr("The comparison is computed once a day (~2 cents); later requests are free.")}
          initial={cached ?? null}
        />
      ) : (
        <EmptyState message={isDemoMode()
          ? tr("✨ The weekly comparison is a live AI feature — self-host with your own Anthropic key to try it.")
          : tr("You need the Claude API key for the smart comparison.")} />
      )}
    </>
  );
}
