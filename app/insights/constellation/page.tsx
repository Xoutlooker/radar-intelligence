import { tr } from '@/lib/tr';
import { getCurrentProject } from '@/lib/data';
import { semanticConstellation } from '@/lib/insights';
import { PageHeader, EmptyState } from '@/components/ui';
import { getT } from '@/lib/i18n';
import { SemanticConstellation } from '@/components/insight-charts';

export const metadata = { title: tr("Semantic constellation") };

export default async function ConstellationInsightPage() {
  const t = await getT();
  const project = await getCurrentProject();
  if (!project) return <EmptyState message={t('ui.noProject', 'No project configured.')} />;
  const { nodes, edges } = await semanticConstellation(project.id, 14);

  return (
    <>
      <PageHeader
        title={t('ins.constellation.title', 'Semantic constellation')}
        info={tr("Key terms as a star map — size = how often the term appears, colour = its sentiment, links = terms that co-occur. Data: your analyzed mentions. Period: last 14 days. Source: your collected mentions across all active sources.")}
        subtitle={tr("The language of the conversation as a map of stars: each term sized by frequency, colored by sentiment, and linked to the terms it co-occurs with (last 14 days). Clusters of connected stars reveal the recurring framings.")}
      />
      {nodes.length < 3 ? (
        <EmptyState message={tr("More AI-analyzed topics are needed to build the constellation.")} />
      ) : (
        <section className="panel px-4 py-5">
          <SemanticConstellation nodes={nodes} edges={edges} />
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-slate-500">
            <span className="flex items-center gap-1"><span className="size-2.5 rounded-full bg-emerald-400/70" /> {tr("positive")}</span>
            <span className="flex items-center gap-1"><span className="size-2.5 rounded-full bg-slate-400/70" /> {tr("neutral")}</span>
            <span className="flex items-center gap-1"><span className="size-2.5 rounded-full bg-red-400/70" /> {tr("negative")}</span>
            <span className="ml-auto">{tr("Star size = frequency · line thickness = how often two terms appear together.")}</span>
          </div>
        </section>
      )}
    </>
  );
}
