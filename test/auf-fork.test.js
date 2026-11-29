/**
 * dsh-plugin-teamflow-auf — AUF fork 专属测试（无外部依赖，node test/auf-fork.test.js 直接运行）。
 *
 * 覆盖本 fork 的两处追加：
 *   ① 团队门控的 `f` 阶段（终审复核）：恒为必需、恒在 acceptance 之后、仅当所选团队声明 f 才执行；
 *   ② AUF 团队（内置）与八个 agent soul 的映射（docs/agents/system-prompts/ 的精简版，见 host/souls.ts）。
 */
import { resolveStages, STAGE_POLICY, PHASE_ORDER, PHASE_KEY_OF, PHASE_KEY_BY_NAME, PHASE_ROLE, STAGE_MIN_LENGTH, TEAMFLOW_ARTIFACT_ORDER } from '../host/constants.ts'
import { parseFinalVerdict } from '../host/util.ts'
import { BUILTIN_AUF_TEAM, getActiveStages } from '../host/core/domain/teams.ts'
import { AUF_SOULS, soulTextOf } from '../host/souls.ts'

let failed = 0
const ok = (cond, msg) => {
  if (cond) console.log(`  ✓ ${msg}`)
  else { failed++; console.log(`  ✗ ${msg}`) }
}
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}（${JSON.stringify(a)}）`)

console.log('── 1) f 阶段：团队门控 + 恒为必需 + 恒在最后 ──')
const baseExpect = {
  full: ['prd', 'tech', 'dev', 'qa', 'acceptance'],
  medium: ['prd', 'tech', 'dev', 'qa', 'acceptance'],
  lite: ['prd', 'tech', 'dev', 'qa', 'acceptance'],
  tech: ['prd', 'tech', 'dev', 'qa', 'acceptance'],
  patch: ['prd', 'dev'],
}
for (const mode of ['full', 'medium', 'lite', 'tech', 'patch']) {
  const rules = STAGE_POLICY[mode]
  const keys = rules.map((r) => r.key)
  ok(keys[keys.length - 1] === 'f', `${mode}：f 是最后一档阶段`)
  const fRule = rules[rules.length - 1]
  ok(typeof fRule.when === 'function', `${mode}：f 带团队门控条件`)
  eq(resolveStages(mode), baseExpect[mode], `${mode}：无团队门控（未选团队）→ 不含 f（存量行为不变）`)
  eq(resolveStages(mode, { teamGated: true }), [...baseExpect[mode], 'f'], `${mode}：团队声明了 f → 含 f`)
}
eq(PHASE_ORDER[PHASE_ORDER.length - 1], 'f', 'PHASE_ORDER：f 恒在最后（acceptance 之后、收口提交之前）')
eq(PHASE_KEY_OF.f, '终审复核', 'PHASE_KEY_OF：f 的中文展示名')
eq(PHASE_KEY_BY_NAME['终审复核'], 'f', 'PHASE_KEY_BY_NAME：存量中文名 → f（防御性映射）')
eq(PHASE_ROLE.f, 'final', 'PHASE_ROLE：f 的角色键（任务卡 byRole 累计）')
eq(STAGE_MIN_LENGTH.f, 200, 'STAGE_MIN_LENGTH：f 有最小产出长度')
ok(TEAMFLOW_ARTIFACT_ORDER.indexOf('FINAL.md') === TEAMFLOW_ARTIFACT_ORDER.indexOf('ACCEPTANCE.md') + 1, 'TEAMFLOW_ARTIFACT_ORDER：FINAL.md 紧跟 ACCEPTANCE.md')

console.log('── 2) AUF 团队：8 阶段 + soul 映射完整 ──')
eq(BUILTIN_AUF_TEAM.id, 'auf', 'AUF 团队 id')
ok(BUILTIN_AUF_TEAM.stages.length === 8, `AUF 团队 8 个阶段（实际 ${BUILTIN_AUF_TEAM.stages.length}）`)
ok(BUILTIN_AUF_TEAM.stages.some((s) => s.key === 'f'), 'AUF 团队声明 f 阶段（团队门控开启）')
ok(BUILTIN_AUF_TEAM.stages.every((s) => typeof s.soulKey === 'string' && s.soulKey.length > 0), '每个阶段都带 soulKey')
const soulKeys = Object.keys(AUF_SOULS)
for (const s of BUILTIN_AUF_TEAM.stages) {
  ok(soulKeys.includes(s.soulKey), `soulKey ${s.soulKey} 存在对应 soul`)
}
ok(soulKeys.length === 8, `AUF_SOULS 恰好 8 个 soul（实际 ${soulKeys.length}）`)
eq(getActiveStages(BUILTIN_AUF_TEAM, {}).map((s) => s.key), ['prd', 'tech', 'dev', 'qa', 'acceptance', 'f'], 'AUF 团队默认活跃阶段（design/scaffold 条件化）')

console.log('── 3) soul 文本：非空 + 引用工作区文档（不内联正文） ──')
for (const key of soulKeys) {
  const soul = AUF_SOULS[key]
  ok(soul.length > 400, `${key}：soul 有实质内容（${soul.length} 字符）`)
  ok(soul.startsWith('[Agent soul'), `${key}：带身份标记前缀`)
  ok(/docs\//.test(soul), `${key}：引用工作区治理文档（docs/ 路径）`)
}
eq(soulTextOf('orchestrator').slice(0, 11), '[Agent soul', 'soulTextOf：返回 soul 文本前缀')
eq(soulTextOf('nope'), '', 'soulTextOf：未知 key 返回空串（调用方安全拼接）')
eq(soulTextOf(null), '', 'soulTextOf：null 返回空串')

console.log('── 4) 终审结论解析（与验收判定同构：不猜结论） ──')
eq(parseFinalVerdict('终审结论：✅ 通过'), 'pass', 'zh 通过')
eq(parseFinalVerdict('终审结论：❌ 不通过'), 'fail', 'zh 不通过')
eq(parseFinalVerdict('Final verdict: ✅ Pass'), 'pass', 'en pass')
eq(parseFinalVerdict('Final verdict: ❌ Fail'), 'fail', 'en fail')
eq(parseFinalVerdict('结论行缺了'), 'needs-human', '无结论行 → needs-human（宁严勿松）')
eq(parseFinalVerdict('终审结论：待定'), 'needs-human', '未命中双档词 → needs-human（不猜结论）')
eq(parseFinalVerdict('# 终审结论：✅ 通过\n正文……'), 'pass', '标题前缀也认')

console.log(failed === 0 ? '\n✅ auf-fork 全部通过' : `\n❌ auf-fork ${failed} 项失败`)
process.exit(failed === 0 ? 0 : 1)
