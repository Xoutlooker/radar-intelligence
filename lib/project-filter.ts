// ---------------------------------------------------------------------------
// Egy projekt szűrője szövegre: a lekérdezési terv (ha van), különben a
// kulcsszavak + kötelező + kizáró szavak. Ugyanaz a szabály, mint a gyűjtésnél
// (lib/ingest.ts), szó eleji, ékezetfüggetlen illesztéssel (lib/text-match.ts).
//
// Azoknak a forrásoknak kell, amelyek nem a gyűjtésen át jönnek: feltöltött
// e-lap (lib/print-upload.ts), podcast-átirat (lib/podcast-transcribe.ts).
// ---------------------------------------------------------------------------

import type { projects } from '@/lib/db/schema';
import { compilePlan, queriesMatching, validatePlan } from '@/lib/query-plan';
import { fold, hasTermFolded } from '@/lib/text-match';

type Project = typeof projects.$inferSelect;

export type FilterResult = {
  ok: boolean;
  /** Az első kifejezés, amely miatt illeszkedik (kivonathoz). */
  term?: string;
  /** A terv lekérdezései, amelyeknek megfelel. */
  queryIds: string[];
};

export function projectFilter(project: Project) {
  const plan = project.queryPlan ? validatePlan(project.queryPlan).plan : null;
  const compiled = plan ? compilePlan(plan) : null;
  const any = project.keywords ?? [];
  const all = project.allTerms ?? [];
  const exclude = project.excludeTerms ?? [];
  /** Azok a kifejezések, amelyek "találatot" jelentenek (pl. az átiratban ezeket keressük). */
  const anchors = compiled ? [...new Set(compiled.flatMap((q) => q.anchor))] : any;

  return {
    anchors,
    match(text: string): FilterResult {
      const t = fold(text);
      const term = anchors.find((x) => hasTermFolded(t, x));
      if (compiled) {
        const queryIds = queriesMatching(compiled, text);
        return { ok: queryIds.length > 0, term, queryIds };
      }
      const ok = (any.length === 0 || Boolean(term))
        && all.every((x) => hasTermFolded(t, x))
        && !exclude.some((x) => hasTermFolded(t, x));
      return { ok, term, queryIds: [] };
    },
  };
}
