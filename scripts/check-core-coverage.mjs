import { spawnSync } from 'node:child_process'

const go = process.env.GO_BIN || 'go'
const packages = ['./internal/retrieval','./internal/skill']
const run = spawnSync(go, ['test','-cover',...packages], { cwd:new URL('../backend/',import.meta.url), encoding:'utf8' })
process.stdout.write(run.stdout || '')
process.stderr.write(run.stderr || '')
const percentages = [...(run.stdout || '').matchAll(/coverage:\s*([\d.]+)%/g)].map(m => Number(m[1]))
if (run.error || run.status !== 0 || percentages.length !== packages.length || percentages.some(v=>v<75)) {
  console.error('检索与技能公共函数的各包覆盖率须达到 75%')
  process.exit(1)
}
