// Build a review checklist of the draft sources added for the 2070 BCE timeline extension.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const root = path.join(__dirname, '..');

const sandbox = { console };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, 'js/map_data.js'), 'utf8'), sandbox, { filename: 'map_data.js' });
vm.runInContext(fs.readFileSync(path.join(root, 'js/lore_core.js'), 'utf8'), sandbox, { filename: 'lore_core.js' });
vm.runInContext(fs.readFileSync(path.join(root, 'js/lore_detail.js'), 'utf8'), sandbox, { filename: 'lore_detail.js' });

const DYN = sandbox.DYNASTY_DATA;
const lore = sandbox.ATLAS_LORE_DATA;
const lookup = {};
for (const d of DYN) for (const m of d.milestones) lookup[`${d.key}:${m.year}`] = m;

const WORK_ZH = {
  shiji: '史记', shangshu: '尚书', zuozhuan: '左传', guoyu: '国语', yizhoushu: '逸周书',
  zhushujinian: '竹书纪年', shijing: '诗经', chunqiu: '春秋',
};
const zh = (k) => `《${WORK_ZH[k] || k}》`;
const refs = (arr) => arr.map((r) => zh(r.w) + (r.loc ? ` ${r.loc}` : '')).join('；');

const NAMES = { xia: '夏', shang: '商', xizhou: '西周', chunqiu: '春秋' };
const out = [
  '# 待核对出处清单 · 夏商周与春秋',
  '',
  '> 以下条目全部为**草稿**，请对照原书逐条核实后再转入正式入库。',
  '> 当前已收入 `data/sources/baseline.json` 的 unsourced 列表，故 CI 通过，但状态为「待核」。',
  '> 核实方法：打开对应史籍卷次，确认该年大事与记载相符；如不符，直接改 `data/sources/<朝代>.json` 或 `persons.json`。',
  '',
];

const MILESTONE_KEYS = ['xia', 'shang', 'xizhou', 'chunqiu'];
let milestoneTotal = 0;
for (const k of MILESTONE_KEYS) {
  const j = JSON.parse(fs.readFileSync(path.join(root, `data/sources/${k}.json`), 'utf8'));
  const keys = Object.keys(j).sort((a, b) => Number(a.split(':').pop()) - Number(b.split(':').pop()));
  milestoneTotal += keys.length;
  out.push(`## ${NAMES[k]} · ${keys.length} 条里程碑`, '', '| 年份 | 大事 | 草稿出处 |', '|---|---|---|');
  for (const key of keys) {
    const yr = key.split(':').pop();
    const m = lookup[`${k}:${yr}`];
    out.push(`| ${yr} | ${m ? m.headline : '（未找到对应里程碑）'} | ${refs(j[key])} |`);
  }
  out.push('');
}

const PERSON_KEYS = ['yu','shaokang','jie','tang','pangang','wuding','fuhao','fuyue','dixin','wuwang','zhougong','jiangziya','mouwang','liw','xuanw','youw','pingw','guanzhong','qihuan','jinwengong','qinmu','chuzhuang','sunwu','wuzixu','goujian','fuchai','kongzi','laozi'];
const persons = JSON.parse(fs.readFileSync(path.join(root, 'data/sources/persons.json'), 'utf8'));
const profiles = new Map();
for (const p of lore.PERSON_PROFILES) profiles.set(p.key, p);

out.push(`## 人物 · ${PERSON_KEYS.length} 位`, '', '| key | 人物 | 生卒（估算） | 草稿出处 |', '|---|---|---|---|');
let personTotal = 0;
for (const k of PERSON_KEYS) {
  const entry = persons[`person:${k}`];
  if (!entry) continue;
  personTotal++;
  const p = profiles.get(k);
  const span = p && Array.isArray(p.span) ? `${p.span[0]} — ${p.span[1]}` : '—';
  out.push(`| ${k} | ${p ? p.zh : k} | ${span} | ${refs(entry)} |`);
}

out.push('', `**合计：${milestoneTotal} 条里程碑 + ${personTotal} 位人物 = ${milestoneTotal + personTotal} 条待核出处。**`, '');

const target = path.join(root, '待核对出处清单.md');
fs.writeFileSync(target, out.join('\n'));
console.log(`wrote ${target}: ${milestoneTotal} milestones + ${personTotal} persons`);
