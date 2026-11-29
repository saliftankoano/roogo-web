import {
  SCORE_BANDS,
  SCORE_PARTS,
  SCORE_PART_ORDER,
  type RequestScore,
  type ScoreBand,
} from "@/lib/demande-score";

// Staff only: the seriousness score of a site request, its band and the
// points of each part, drawn to scale. Never shown to the requester.

const LARGEST_PART = Math.max(...SCORE_PART_ORDER.map((k) => SCORE_PARTS[k].max));

const bandTone: Record<ScoreBand, string> = {
  today: "bg-primary text-white",
  week: "bg-amber-100 text-amber-900",
  auto: "bg-neutral-100 text-neutral-600",
};

export function ScorePill({ score }: { score: RequestScore }) {
  return (
    <span
      className={`inline-flex items-baseline rounded-full px-2 py-0.5 text-xs font-black tabular-nums ${bandTone[score.band]}`}
      title={SCORE_BANDS[score.band].label}
    >
      {score.score}
      <span className="font-bold opacity-80">/100</span>
    </span>
  );
}

export function SeriousnessScore({ score }: { score: RequestScore }) {
  const band = SCORE_BANDS[score.band];
  return (
    <section aria-label="Score de sérieux" className="mt-5">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
        <p className="text-5xl font-black leading-none tabular-nums text-ink">
          {score.score}
          <span className="text-xl text-ink-muted">/100</span>
        </p>
        <div className="pb-1">
          <span className={`rounded-full px-3 py-1 text-xs font-black ${bandTone[score.band]}`}>
            {band.label}
          </span>
          <p className="mt-1.5 text-sm font-bold text-ink">{score.reason}</p>
        </div>
      </div>
      <p className="mt-1 text-xs text-ink-muted">{band.hint}</p>
      <dl className="mt-4 space-y-2.5">
        {SCORE_PART_ORDER.map((key) => {
          const part = SCORE_PARTS[key];
          const points = score.parts[key];
          return (
            <div key={key} className="grid grid-cols-[7.5rem_1fr_3.5rem] items-center gap-3">
              <dt className="text-sm text-ink-muted">{part.label}</dt>
              {/* Track length is the part's maximum, so bars compare across parts. */}
              <dd className="h-2.5" aria-hidden>
                <div className="h-full rounded-full bg-neutral-100" style={{ width: `${(part.max / LARGEST_PART) * 100}%` }}>
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-700 ease-out"
                    style={{ width: `${(points / part.max) * 100}%` }}
                  />
                </div>
              </dd>
              <dd className="text-right text-sm font-bold tabular-nums text-ink">
                {points}
                <span className="font-medium text-ink-muted">/{part.max}</span>
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
