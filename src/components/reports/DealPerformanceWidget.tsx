import { useCrm } from '../../context/CrmContext'
import { cop } from '../../lib/format'
import { HorizontalBarChart } from './HorizontalBarChart'
import { ReportWidget } from './ReportWidget'
import { OUTCOME_COLORS, OUTCOME_LABELS, percent } from './chartTheme'
import { summarizeByOutcome, summarizeByStage, type SalesReportDeal } from '../../lib/salesReportRepository'

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/**
 * Rendimiento de negocios: los creados en el periodo según el resultado de su
 * etapa actual (ganados, en proceso, perdidos), la tasa de conversión y el
 * reparto por etapa en el orden de los pipelines.
 */
export function DealPerformanceWidget({ deals, loading, error }: { deals: SalesReportDeal[]; loading: boolean; error: string }) {
  const { pipelines, stages } = useCrm()
  const { outcomes, total, winRate } = summarizeByOutcome(deals)
  const pipelineIndex = new Map(pipelines.map((pipeline, index) => [pipeline.id, index]))
  const stageOrder = new Map(stages.map((stage) => [stage.id, (pipelineIndex.get(stage.pipelineId) ?? 999) * 1000 + stage.position]))
  const byStage = summarizeByStage(deals, (stageId) => stageOrder.get(stageId) ?? Number.MAX_SAFE_INTEGER)
  const manyPipelines = new Set(byStage.map((stage) => stage.pipelineId)).size > 1
  const stageLabel = (stage: (typeof byStage)[number]) => (manyPipelines ? `${stage.stageName} · ${stage.pipelineName}` : stage.stageName)

  const chart = <div className="space-y-5">
    <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
      <div>
        <p className="text-xs font-medium text-navy-500">Tasa de conversión</p>
        <p className="text-3xl font-semibold text-navy-700">{winRate === null ? '—' : percent.format(winRate)}</p>
        <p className="text-xs text-navy-500">{winRate === null ? 'Aún sin negocios cerrados' : 'ganados sobre cerrados (ganados + perdidos)'}</p>
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm" aria-label="Negocios por resultado">
        {outcomes.map((item) => <li key={item.outcome} className="flex items-center gap-2">
          <span aria-hidden="true" className="w-2.5 h-2.5 rounded-sm" style={{ background: OUTCOME_COLORS[item.outcome] }} />
          <span className="text-navy-700">{OUTCOME_LABELS[item.outcome]}</span>
          <span className="text-navy-500 tabular-nums">{item.deals} · {cop.format(item.amount)}</span>
        </li>)}
      </ul>
    </div>
    {/* Parte del total: un segmento por resultado separado por 2 px de superficie. */}
    <div className="flex h-3 gap-0.5" aria-hidden="true">
      {outcomes.filter((item) => item.deals > 0).map((item, index, shown) => <div key={item.outcome}
        title={`${OUTCOME_LABELS[item.outcome]}: ${plural(item.deals, 'negocio', 'negocios')} (${percent.format(item.deals / total)})`}
        className={`${index === 0 ? 'rounded-l' : ''} ${index === shown.length - 1 ? 'rounded-r' : ''}`}
        style={{ flexGrow: item.deals, flexBasis: 0, background: OUTCOME_COLORS[item.outcome] }} />)}
    </div>
    <div>
      <p className="text-xs font-medium text-navy-500 mb-1">Negocios por etapa</p>
      <HorizontalBarChart ariaLabel="Negocios por etapa"
        data={byStage.map((stage) => ({
          key: stage.stageId, label: stageLabel(stage), value: stage.deals, color: OUTCOME_COLORS[stage.outcome],
          details: [OUTCOME_LABELS[stage.outcome], cop.format(stage.amount)],
        }))}
        formatValue={(value) => plural(value, 'negocio', 'negocios')} formatLabel={(value) => String(value)} />
    </div>
  </div>

  const table = <div className="overflow-x-auto"><table className="w-full text-sm">
    <thead><tr className="text-left text-navy-500 border-b border-border-light">
      <th scope="col" className="py-2 pr-3 font-medium">Etapa</th>
      <th scope="col" className="py-2 px-3 font-medium">Resultado</th>
      <th scope="col" className="py-2 px-3 font-medium text-right">Negocios</th>
      <th scope="col" className="py-2 pl-3 font-medium text-right">Valor</th>
    </tr></thead>
    <tbody>{byStage.map((stage) => <tr key={stage.stageId} className="border-b border-border-light">
      <th scope="row" className="py-2 pr-3 text-left font-normal text-navy-700">{stageLabel(stage)}</th>
      <td className="py-2 px-3 text-navy-500">{OUTCOME_LABELS[stage.outcome]}</td>
      <td className="py-2 px-3 text-right tabular-nums text-navy-700">{stage.deals}</td>
      <td className="py-2 pl-3 text-right tabular-nums text-navy-700">{cop.format(stage.amount)}</td>
    </tr>)}</tbody>
    <tfoot>{outcomes.map((item) => <tr key={item.outcome} className="text-navy-700">
      <th scope="row" colSpan={2} className="pt-2 pr-3 text-left font-medium">{OUTCOME_LABELS[item.outcome]}</th>
      <td className="pt-2 px-3 text-right tabular-nums">{item.deals}</td>
      <td className="pt-2 pl-3 text-right tabular-nums">{cop.format(item.amount)}</td>
    </tr>)}
      <tr className="font-semibold text-navy-700 border-t border-border">
        <th scope="row" colSpan={2} className="py-2 pr-3 text-left">Total · conversión {winRate === null ? '—' : percent.format(winRate)}</th>
        <td className="py-2 px-3 text-right tabular-nums">{total}</td>
        <td className="py-2 pl-3 text-right tabular-nums">{cop.format(outcomes.reduce((sum, item) => sum + item.amount, 0))}</td>
      </tr>
    </tfoot>
  </table></div>

  return <ReportWidget title="Rendimiento de negocios" subtitle="Negocios creados en el periodo, según el resultado de su etapa actual"
    loading={loading} error={error} empty={deals.length === 0} emptyText="No se crearon negocios en el periodo."
    chart={chart} table={table} />
}
