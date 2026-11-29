/**
 * dsh-plugin-teamflow-auf — 终审复核（`f`）阶段。
 *
 * 单一项目 fork（AUF）的追加阶段：acceptance 之后的**独立终审**——把交付当外人的改动审：
 * 变更类核对（L0–L5 与实际 diff）、架构边界、文档治理与 changelog、独立测试复核、
 * 以及框架门禁（pnpm check / pnpm build / pnpm boundaries）的实跑证据。
 *
 * 与 acceptance 的关系：acceptance 是产品视角的复核（AUF soul = Reviewer），
 * `f` 是治理视角的收口（AUF soul = Documentation + 安全条目）——两轮不同身份、不同清单。
 * 契约同 acceptance 单轨制：结论行是**唯一事实来源**（FINAL.md 末行字面量模板），
 * host 只认结论行；缺失 = 契约未兑现 → needs-human 停线（宁严勿松）。
 */
import { advanceTask, storeFor, noteTaskStageUsage, noteTaskAssign } from '../domain/backlog.ts'
import { withRetry } from '../agent/runner.ts'
import { finalPrompt } from '../../prompts/index.ts'
import { snippet, parseFinalVerdict, freshArtifactText } from '../../util.ts'
import { phaseKeyOf } from '../../constants.ts'
import { persistJournal } from '../../../store.ts'
import { phaseLabel, t } from '../../locales.ts'
import type { PipelineCtx } from '../pipeline.ts'
import { stateBlockRelPath } from '../domain/state.ts'

/**
 * 终审复核阶段（acceptance 之后、收口提交之前）。
 * 判定链与 acceptance 同构：结论行 → 文件即产物 → 缺失/无结论 → needs-human。
 */
export async function runFinalPhase(ctx: PipelineCtx): Promise<void> {
  const {
    journal, parent, signal, locale, scopeKey, root, timeline, state, prd, qa, stageFailError, mergeStageState,
  } = ctx
  journal.logs.push({ t: Date.now(), level: 'phase', message: t(locale, 'log.enterStage', { phase: phaseLabel(locale, 'f') }) })
  const finalR = await withRetry(journal, parent, t(locale, 'dev.final'), 'f', finalPrompt(prd, qa, JSON.stringify(timeline.dev), root, journal.id, state), signal)
  if (!finalR.text) { advanceTask(journal, 'needs-human', null, t(locale, 'event.finalFail'), { by: 'final' }); throw stageFailError('f', finalR) }
  mergeStageState('f', finalR.text, stateBlockRelPath(journal.id, 'f'))
  // 单轨契约：文件即产物——FINAL.md 是结论行/核对表唯一事实来源；回复仅摘要
  const finalDoc = freshArtifactText(journal, 'FINAL.md', finalR.stage && finalR.stage.artifactBaseline)
  if (!finalDoc) {
    journal.logs.push({ t: Date.now(), level: 'error', message: t(locale, 'log.finalNoFile', { file: `${journal.runDocs ? journal.runDocs + '/' : ''}FINAL.md` }) })
    advanceTask(journal, 'needs-human', null, t(locale, 'event.finalNoReport'), { by: 'final' })
    throw stageFailError('f', { attempts: finalR.attempts, freshTokens: finalR.freshTokens })
  }
  timeline.f = finalDoc
  noteTaskStageUsage(journal)
  const finStage = journal.stages.find((s) => phaseKeyOf(s.phase) === 'f' && s.childId)
  noteTaskAssign(journal, 'final', finStage ? String(finStage.childId).slice(0, 8) : t(locale, 'role.finalTeam'))
  const verdict = parseFinalVerdict(finalDoc)
  if (verdict !== 'pass') {
    // 契约未兑现或打回：一律 needs-human 停线，不猜测结论（宁严勿松，与 acceptance 同标准）
    const eventKey = verdict === 'needs-human' ? 'event.finalNoVerdict' : 'event.finalRework'
    advanceTask(journal, 'needs-human', snippet(finalDoc, 3000), t(locale, eventKey), { by: 'final' })
    const store = storeFor(scopeKey)
    const req = store.find('req', journal.reqId)
    if (req) { req.humanIntervention = true; store.pushEvent(req, req.status, 'needs-human', t(locale, 'event.finalVerdictMissing')) }
    journal.humanIntervention = true
    persistJournal(journal)
    throw new Error(verdict === 'needs-human' ? t(locale, 'err.finalNoVerdict') : t(locale, 'err.finalRework'))
  }
  journal.logs.push({ t: Date.now(), level: 'info', message: t(locale, 'log.finalDone') })
}
