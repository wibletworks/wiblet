import { Card, SettingRow } from './parts.tsx';
import { Facts, StageRow } from './plugin-parts.tsx';

// Only the host projects this view. Never pass event rows, grants or provider code to the panel.
export type AnalyticsView = {
  stage: 'dev' | 'test'; page: string; release: string; mode: 'off' | 'capture';
  status: string; metrics: null | { asOf: number; pageviews: number; conversions: number };
  controls: readonly ('plan' | 'configure')[];
  generation: number;
  proposed?: 'off' | 'capture';
};

export function AnalyticsPanel({ view, onChange }: {
  view: AnalyticsView | null;
  onChange(request: { operation: 'plan' | 'configure'; change: { expected: number; mode: 'capture' | 'off' } }): void;
}) {
  if (!view) return null;
  const { stage, page, release, metrics, controls, generation, mode, proposed } = view;
  const next = proposed ?? (mode === 'capture' ? 'off' : 'capture');
  const status = proposed
    ? `Preview only. Proposed mode ${proposed} at generation ${generation + 1}. Current generation ${generation}. No change applied.`
    : `Current generation ${generation}.`;
  const action = next === 'off' ? 'Stop capture' : 'Start capture';
  return <Card title="Analytics" detail="Synthetic events on this page and release only.">
    <StageRow stage={stage === 'dev' ? 'Development' : 'Test'} state={mode === 'capture' ? 'Capturing locally' : 'Off'}
      detail={<span role="status">{view.status} {status}</span>}
      more={null}>{ids => controls.length > 0 && <div role="group" {...ids}>
        {controls.map(operation => <button key={operation} className="wb-button" type="button"
          onClick={() => onChange({ operation, change: { expected: generation, mode: next } })}>
          {operation === 'plan' ? 'Preview change' : action}</button>)}
      </div>}</StageRow>
    <SettingRow title="Page" detail={page} />
    <SettingRow title="Release" detail={release} />
    {metrics && <Facts label="Local report" of={[
      { name: 'Page views', value: metrics.pageviews },
      { name: 'Conversions', value: metrics.conversions },
      { name: 'Measured at', value: new Date(metrics.asOf).toISOString() },
    ]} />}
  </Card>;
}
