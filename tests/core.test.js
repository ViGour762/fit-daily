#!/usr/bin/env node
/**
 * core.js 冒烟测试（零依赖，node tests/core.test.js）
 * 期望值取自目标站点公开示例：男 25 岁 / 175cm / 70kg / 轻度活动 / 减脂 15% 缺口
 *   → 目标 1956 kcal、蛋白质 154g、碳水 214g、脂肪 54g、饮水 2450ml
 */
'use strict';

const assert = require('assert');
const path = require('path');
const core = require(path.join(__dirname, '..', 'js', 'core.js'));

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (err) {
    failed++;
    console.error('  ✗ ' + name);
    console.error('    ' + String(err && err.message || err).split('\n').join('\n    '));
  }
}

function near(actual, expected, tolerance, label) {
  const ok = Math.abs(actual - expected) <= (tolerance == null ? 0.01 : tolerance);
  assert.ok(ok, (label || '数值') + ' 期望 ' + expected + '，实际 ' + actual);
}

console.log('\n[core] 代谢与营养计算');

const profile = {
  sex: 'male', age: 25, height: 175, weight: 70,
  bodyFat: null, activity: 'light', goal: 'cut', days: 3,
  experience: 'beginner', diet: 'normal', equipment: 'gym'
};

test('Mifflin-St Jeor 男性 BMR = 1674', () => {
  const bmr = core.calcBmr(profile);
  assert.strictEqual(bmr.formula, 'Mifflin-St Jeor');
  assert.strictEqual(bmr.value, 1674);
});

test('女性 BMR 系数为 -161', () => {
  const bmr = core.calcBmr(Object.assign({}, profile, { sex: 'female' }));
  // 10*70 + 6.25*175 - 5*25 - 161 = 1507.75
  assert.strictEqual(bmr.value, 1508);
});

test('体脂率已知时切到 Katch-McArdle', () => {
  const bmr = core.calcBmr(Object.assign({}, profile, { bodyFat: 20 }));
  assert.strictEqual(bmr.formula, 'Katch-McArdle');
  assert.ok(bmr.value > 0);
});

test('TDEE（轻度活动 1.375）≈ 2301', () => {
  const tdee = core.calcTdee(1673.75, 'light');
  assert.strictEqual(tdee, 2301);
});

const plan = core.calcNutrition(profile, 15);

test('减脂 15% 缺口 → 目标 1956 kcal', () => {
  assert.strictEqual(plan.target, 1956);
  assert.strictEqual(plan.tdee, 2301);
  assert.strictEqual(plan.delta, -345);
  assert.strictEqual(plan.adjust, 15);
});

test('宏量：蛋白 154g / 碳水 214g / 脂肪 54g', () => {
  assert.strictEqual(plan.protein, 154);
  assert.strictEqual(plan.carbs, 214);
  assert.strictEqual(plan.fat, 54);
  assert.strictEqual(plan.proteinPerKg, 2.2);
});

test('宏量占比 31% / 44% / 25%', () => {
  assert.strictEqual(plan.proteinPct, 31);
  assert.strictEqual(plan.carbsPct, 44);
  assert.strictEqual(plan.fatPct, 25);
});

test('饮水 2450ml', () => {
  assert.strictEqual(plan.water, 2450);
});

test('每周减重 0.31kg / 0.6 斤', () => {
  assert.strictEqual(plan.weeklyKg, 0.31);
  assert.strictEqual(plan.weeklyJin, 0.6);
});

test('推荐区间校验：蛋白与脂肪都在区间内', () => {
  const check = core.macroCheck(plan);
  assert.ok(check.proteinOk);
  assert.ok(check.fatOk);
});

test('增肌：默认 12% 盈余，蛋白 1.8g/kg', () => {
  const bulk = core.calcNutrition(Object.assign({}, profile, { goal: 'bulk' }));
  assert.strictEqual(bulk.adjust, 12);
  // 上游按未取整 TDEE（2301.406）× 1.12 = 2577.6 → 2578
  assert.strictEqual(bulk.target, 2578);
  assert.strictEqual(bulk.protein, 126);
  assert.strictEqual(bulk.carbs, 357);
  assert.strictEqual(bulk.fat, 72);
  assert.ok(bulk.target > bulk.tdee);
});

test('保持：热量等于 TDEE，蛋白 1.6g/kg', () => {
  const keep = core.calcNutrition(Object.assign({}, profile, { goal: 'maintain' }));
  assert.strictEqual(keep.target, keep.tdee);
  assert.strictEqual(keep.target, 2301);
  assert.strictEqual(keep.protein, 112);
  assert.strictEqual(keep.carbs, 319);
  assert.strictEqual(keep.fat, 64);
});

test('缺口超过范围被夹到 20%', () => {
  const p = core.calcNutrition(profile, 99);
  assert.strictEqual(p.adjust, 20);
});

console.log('\n[core] 单位换算');

test('kg ↔ 斤', () => {
  assert.strictEqual(core.kgToJin(70), 140);
  assert.strictEqual(core.jinToKg(140), 70);
  assert.strictEqual(core.displayWeight(70, 'jin').text, '140 斤');
  assert.strictEqual(core.displayWeight(70, 'kg').text, '70 kg');
});

test('cm ↔ 英尺英寸', () => {
  const ft = core.cmToFtIn(175);
  assert.strictEqual(ft.ft, 5);
  assert.strictEqual(ft.inch, 9);
  near(core.ftInToCm(ft.ft, ft.inch), 175.26, 0.3);
});

console.log('\n[core] 日期与日历');

test('ISO 星期与日期格式化', () => {
  assert.strictEqual(core.isoWeekday('2026-11-02'), 1); // 周一
  assert.strictEqual(core.isoDate(new Date(2026, 10, 2)), '2026-11-02');
  assert.strictEqual(core.fmtMonthCN(2026, 10), '2026 年 11 月');
});

test('月历矩阵：周一开头、6×7、含上下月补位', () => {
  const weeks = core.monthMatrix(2026, 10); // 2026-11
  assert.strictEqual(weeks.length >= 5, true);
  weeks.forEach((row) => assert.strictEqual(row.length, 7));
  assert.strictEqual(weeks[0][0].weekday, 1);
  const allDays = weeks.flat();
  assert.ok(allDays.some((d) => d.date === '2026-11-01' && d.inMonth));
  assert.ok(allDays.some((d) => d.date === '2026-11-30' && d.inMonth));
});

test('连续打卡天数', () => {
  const checkins = { '2026-11-02': '推 A', '2026-11-01': '拉 A', '2026-10-31': '腿 A' };
  assert.strictEqual(core.streakDays(checkins, '2026-11-02'), 3);
  assert.strictEqual(core.streakDays(checkins, '2026-11-03'), 3); // 今天没练，从昨天算
  assert.strictEqual(core.streakDays({}, '2026-11-03'), 0);
});

console.log('\n[core] 训练容量与解析');

test('次数解析支持区间与单值', () => {
  assert.strictEqual(core.parseReps('8-12'), 10);
  assert.strictEqual(core.parseReps('10'), 10);
  assert.strictEqual(core.parseReps('12–15'), 13.5);
  assert.strictEqual(core.parseReps(''), 0);
});

test('训练容量 = 组数 × 平均次数 之和', () => {
  const volume = core.sessionVolume([
    { sets: 3, reps: '8-10' },
    { sets: 2, reps: '12-15' }
  ]);
  assert.strictEqual(volume, 3 * 9 + 2 * 13.5);
});

console.log('\n[core] 导出');

test('CSV 转义引号与逗号', () => {
  const csv = core.toCsv([['名称', '值'], ['鸡胸, "熟"', 133]]);
  assert.strictEqual(csv.split('\r\n')[0], '名称,值');
  assert.ok(csv.indexOf('"鸡胸, ""熟"""') !== -1);
});

test('ICS 结构完整：VCALENDAR / RRULE / VALARM', () => {
  const ics = core.buildIcs({ weekdays: [1, 3, 5], time: '18:30', leadMinutes: 30, weeks: 4, dayTitles: ['推 A', '拉 A', '腿 A'] });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR'));
  assert.ok(ics.trim().endsWith('END:VCALENDAR'));
  assert.strictEqual((ics.match(/BEGIN:VEVENT/g) || []).length, 3);
  assert.strictEqual((ics.match(/RRULE:FREQ=WEEKLY;COUNT=4/g) || []).length, 3);
  assert.strictEqual((ics.match(/TRIGGER:-PT30M/g) || []).length, 3);
  assert.ok(ics.indexOf('\r\n') !== -1, '应使用 CRLF 换行');
  // 每行不超过 75 字节
  ics.split('\r\n').forEach((line) => {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, '行超长：' + line);
  });
});

test('ICS DTSTART 使用本地浮动时间且默认日标题正确', () => {
  const ics = core.buildIcs({ weekdays: [1], time: '18:30', leadMinutes: 15, weeks: 2, startDate: '2026-11-02' });
  assert.ok(/DTSTART:20261102T183000\r\n/.test(ics), 'DTSTART 应为本地时间 18:30:00：\n' + ics);
  assert.ok(/DTSTAMP:\d{8}T\d{6}Z\r\n/.test(ics), 'DTSTAMP 应为 UTC 时间');
  assert.ok(ics.indexOf('训练日 1') !== -1, '缺省标题应为 训练日 1');
  assert.strictEqual(ics.indexOf('训练日 01'), -1, '不应出现 训练日 01');
});

test('HTML 转义', () => {
  assert.strictEqual(core.escapeHtml('<b>"x"&</b>'), '&lt;b&gt;&quot;x&quot;&amp;&lt;/b&gt;');
});

console.log('\n[core] 热量估算（MET）');

test('复合动作 MET 高于孤立动作', () => {
  assert.ok(core.metForExercise({ key: 'squat' }) > core.metForExercise({ key: 'curl' }));
  assert.strictEqual(core.metForExercise({ key: 'squat' }), 6.5);
  assert.strictEqual(core.metForExercise({ key: 'curl' }), 4.0);
  assert.strictEqual(core.metForExercise({ group: 'quads' }), 6.0);
});

test('估算一次训练：78kg / 54 分钟 / 3 组卧推 + 4 组深蹲 = 448 kcal', () => {
  const r = core.estimateCalories({
    weightKg: 78,
    durationMin: 54,
    sets: [
      { key: 'bench', sets: 3 },
      { key: 'squat', sets: 4 }
    ]
  });
  assert.strictEqual(r.totalSets, 7);
  assert.strictEqual(r.minutes, 54);
  assert.strictEqual(r.met, 6.1);
  assert.strictEqual(r.kcal, 448);
});

test('没有时长记录时按「每组约 1.6 分钟」估算', () => {
  const r = core.estimateCalories({ weightKg: 70, sets: [{ group: 'chest', sets: 10 }] });
  assert.strictEqual(r.minutes, 16);
  assert.strictEqual(r.kcal, 98);
});

test('没有完成任何组时热量为 0', () => {
  const r = core.estimateCalories({ weightKg: 70, durationMin: 30, sets: [] });
  assert.strictEqual(r.kcal, 0);
  assert.strictEqual(r.totalSets, 0);
});

test('体重越界被夹紧（30–200kg）', () => {
  const heavy = core.estimateCalories({ weightKg: 999, durationMin: 60, sets: [{ key: 'squat', sets: 10 }] });
  const capped = core.estimateCalories({ weightKg: 200, durationMin: 60, sets: [{ key: 'squat', sets: 10 }] });
  assert.strictEqual(heavy.kcal, capped.kcal);
});

console.log('\n[core] 档案归一化');

test('越界输入被夹紧、非法枚举回退默认', () => {
  const p = core.normalizeProfile({ sex: 'x', age: 999, height: 10, weight: 999, activity: 'nope', goal: 'nope', days: 99 });
  assert.strictEqual(p.sex, 'male');
  assert.strictEqual(p.age, 90);
  assert.strictEqual(p.height, 120);
  assert.strictEqual(p.weight, 200);
  assert.strictEqual(p.activity, 'light');
  assert.strictEqual(p.goal, 'cut');
  assert.strictEqual(p.days, 6);
  assert.strictEqual(p.bodyFat, null);
});

console.log('\n[core] v1.4 新增算法单元测试');

test('训练总吨位与最近历史记录回填 (#1)', () => {
  const sessions = [
    {
      date: '2026-12-10',
      sets: [
        { key: 'bench', name: '杠铃卧推', sets: 2, records: [{ weightKg: 60, reps: 10 }, { weightKg: 65, reps: 8 }] },
        { key: 'curl', name: '弯举', sets: 2, records: [{ weightKg: 12.5, reps: 12 }] }
      ]
    }
  ];
  assert.strictEqual(core.sessionTonnage(sessions[0].sets), 60 * 10 + 65 * 8 + 12.5 * 12);
  const last = core.lastExerciseLog(sessions, 'bench', '杠铃卧推');
  assert.deepStrictEqual(last, { weightKg: 65, reps: 8 });
  assert.strictEqual(core.lastExerciseLog(sessions, 'squat', '杠铃深蹲'), null);
});

test('大重量复合动作热身组配重建议 (#4)', () => {
  assert.strictEqual(core.isWarmupCompound({ key: 'squat' }), true);
  assert.strictEqual(core.isWarmupCompound({ key: 'curl' }), false);
  const res = core.calcWarmupSets(100, 'kg');
  assert.strictEqual(res.sets.length, 3);
  assert.strictEqual(res.sets[0].weightKg, 50);
  assert.strictEqual(res.sets[1].weightKg, 70);
  assert.strictEqual(res.sets[2].weightKg, 85);
  const light = core.calcWarmupSets(0, 'kg');
  assert.strictEqual(light.sets.length, 0);
  assert.ok(light.emptyTip.length > 0);
});

test('器械被占现场平替推荐不同器械的同肌群动作 (#19)', () => {
  const data = require(path.join(__dirname, '..', 'js', 'data.js'));
  const all = Object.keys(data.exercises).map((k) => data.exercises[k]);
  const bench = data.exercises.bench;
  const swaps = core.suggestSwaps(bench, all, 'gym', ['fly']);
  assert.ok(swaps.length >= 2 && swaps.length <= 3);
  swaps.forEach((s) => {
    assert.strictEqual(s.group, 'chest');
    assert.notStrictEqual(s.key, 'bench');
    assert.notStrictEqual(s.key, 'fly');
    assert.notStrictEqual(s.equipType, 'barbell');
  });
});

test('20 分钟保底应急模式压缩为 ≤3 动作且每项 ≤2 组 (#20)', () => {
  const day = {
    index: 0,
    title: '全身 A',
    muscles: '全身',
    exercises: [
      { key: 'squat', name: '深蹲', group: 'quads', sets: 4, rest: 120 },
      { key: 'bench', name: '卧推', group: 'chest', sets: 4, rest: 120 },
      { key: 'row', name: '划船', group: 'back', sets: 4, rest: 90 },
      { key: 'curl', name: '弯举', group: 'biceps', sets: 3, rest: 60 },
      { key: 'plank', name: '平板', group: 'core', sets: 3, rest: 60 }
    ]
  };
  const exp = core.buildExpressDay(day);
  assert.strictEqual(exp.express, true);
  assert.strictEqual(exp.exercises.length, 3);
  exp.exercises.forEach((ex) => {
    assert.ok(ex.sets <= 2);
    assert.ok(ex.rest <= 60);
  });
});

test('自动碳水循环保持周总热量守恒且蛋白质不变 (#22)', () => {
  const base = core.calcNutrition(profile, 15);
  const high = core.calcCarbCycle(base, { enabled: true, highPct: 12, weekdays: [1, 3, 5], isTrainingToday: true });
  const low = core.calcCarbCycle(base, { enabled: true, highPct: 12, weekdays: [1, 3, 5], isTrainingToday: false });
  assert.ok(high.target > base.target);
  assert.ok(low.target < base.target);
  assert.strictEqual(high.protein, base.protein);
  assert.strictEqual(low.protein, base.protein);
  const weeklyDelta = high.deltaKcal * 3 + low.deltaKcal * 4;
  assert.ok(Math.abs(weeklyDelta) <= 20, '周热量偏差过大：' + weeklyDelta);
});

test('周热量银行：超标摊销、预存、锁死蛋白质与 BMR 底线 (#21)', () => {
  const base = core.calcNutrition(profile, 15);
  const bank = core.calcCalorieBank(base, {
    entries: [
      { id: '1', date: '2026-12-14', weekStart: '2026-12-14', type: 'overeat', deltaKcal: 600 },
      { id: '2', date: '2026-12-15', weekStart: '2026-12-14', type: 'save', deltaKcal: -100 }
    ]
  }, '2026-12-15');
  assert.strictEqual(bank.protein, base.protein);
  assert.strictEqual(bank.savedCreditKcal, 100);
  assert.strictEqual(bank.todayAdjustKcal, -200);
  assert.strictEqual(bank.clampedByFloor, false);
  const extreme = core.calcCalorieBank(base, {
    entries: [{ id: '3', date: '2026-12-14', weekStart: '2026-12-14', type: 'overeat', deltaKcal: 5000 }]
  }, '2026-12-19');
  assert.ok(extreme.target >= base.bmr, '不可低于 BMR 安全底线');
  assert.strictEqual(extreme.clampedByFloor, true);
});

test('肌群恢复热力图随时间从疲劳转为满血 (#23)', () => {
  const now = Date.UTC(2026, 11, 14, 18, 0, 0);
  const twoHoursAgo = new Date(now - 2 * 3600000).toISOString();
  const eightyHoursAgo = new Date(now - 80 * 3600000).toISOString();
  const rec1 = core.calcMuscleRecovery([{ at: twoHoursAgo, sets: [{ key: 'bench', group: 'chest', sets: 5 }] }], now);
  assert.strictEqual(rec1.groups.chest.status, 'fatigued');
  assert.ok(rec1.groups.chest.recoveryPct < 45);
  const rec2 = core.calcMuscleRecovery([{ at: eightyHoursAgo, sets: [{ key: 'bench', group: 'chest', sets: 4 }] }], now);
  assert.strictEqual(rec2.groups.chest.status, 'ready');
  assert.strictEqual(rec2.groups.chest.recoveryPct, 100);
});

test('多维度成就评估支持动态目标与里程碑 (#11)', () => {
  const base = core.calcNutrition(profile, 15);
  const st = {
    profile: { days: 4, goal: 'cut' },
    sessions: [{ date: '2026-12-14', tonnage: 3500 }],
    checkins: { '2026-12-14': 'A', '2026-12-13': 'B', '2026-12-12': 'C', '2026-12-11': 'D', '2026-12-10': 'E', '2026-12-09': 'F', '2026-12-08': 'G' },
    waterLogs: { '2026-12-12': 2500, '2026-12-13': 2500, '2026-12-14': 2500 },
    weights: [{ date: '2026-12-14', kg: 68 }],
    targetWeight: 69
  };
  const res = core.evalAchievements(st, base, 2026);
  assert.strictEqual(res.annualGoal, 208);
  const map = {};
  res.milestones.forEach((m) => { map[m.key] = m; });
  assert.strictEqual(map.streak7.unlocked, true);
  assert.strictEqual(map.tonnage3k.unlocked, true);
  assert.strictEqual(map.water3d.unlocked, true);
  assert.strictEqual(map.weightGoal.unlocked, true);
});

test('AI 上下文脱敏摘要与安全 Markdown 防 XSS (#16)', () => {
  const base = core.calcNutrition(profile, 15);
  const ctx = core.buildAiContext({ profile: profile, sessions: [], weights: [] }, base, [], { includeContext: true });
  assert.ok(ctx.indexOf('1956 kcal') !== -1);
  assert.ok(ctx.indexOf('不能替代医生') !== -1);
  const html = core.renderSafeMarkdown('**重点**：保持核心\n- 第一点\n<script>alert(1)</script>');
  assert.strictEqual(html.indexOf('<script>'), -1, '不可输出未转义 script 标签');
  assert.ok(html.indexOf('<strong>重点</strong>') !== -1);
  assert.ok(html.indexOf('<li>第一点</li>') !== -1);
});

test('RIR 自动渐进超负荷给出加重、冲刺、巩固与减载建议 (v1.5 #1)', () => {
  const ex = { key: 'bench', name: '杠铃卧推', reps: '8-12' };
  const easySessions = [{
    sets: [{ key: 'bench', name: '杠铃卧推', records: [{ weightKg: 60, reps: 10, rir: 'easy' }, { weightKg: 60, reps: 10, rir: 'easy' }] }]
  }];
  const inc = core.calcProgressionAdvice(easySessions, ex, 'kg');
  assert.strictEqual(inc.action, 'increase');
  assert.strictEqual(inc.suggestedWeightKg, 62.5);
  assert.strictEqual(inc.suggestedReps, 8);

  const failSessions = [{
    sets: [{ key: 'bench', name: '杠铃卧推', records: [{ weightKg: 60, reps: 7, rir: 'fail' }, { weightKg: 60, reps: 7, rir: 'fail' }] }]
  }];
  const hold = core.calcProgressionAdvice(failSessions, ex, 'kg');
  assert.strictEqual(hold.action, 'hold');
  assert.strictEqual(hold.suggestedWeightKg, 60);

  const deloadAdv = core.calcProgressionAdvice(easySessions, ex, 'kg', { active: true, mode: 'weight' });
  assert.strictEqual(deloadAdv.action, 'deload');
  assert.strictEqual(deloadAdv.suggestedWeightKg, 42.5);
});

test('伤病避雷护盾能识别高风险动作并推荐安全平替 (v1.5 #2)', () => {
  const risk = core.checkInjuryRisk({ key: 'bench', name: '杠铃卧推' }, ['shoulder']);
  assert.strictEqual(risk.risky, true);
  assert.strictEqual(risk.zones[0].key, 'shoulder');

  const safePool = [
    { key: 'bench', name: '杠铃卧推', group: 'chest', muscle: '胸大肌', equipment: ['gym'] },
    { key: 'machinePress', name: '器械推胸', group: 'chest', muscle: '胸大肌', equipment: ['gym'] },
    { key: 'fly', name: '哑铃飞鸟', group: 'chest', muscle: '胸大肌', equipment: ['gym'] }
  ];
  const swap = core.suggestInjurySafeSwap({ key: 'bench', name: '杠铃卧推', group: 'chest', sets: 3 }, ['shoulder'], safePool, 'gym', []);
  assert.ok(swap && swap.key === 'machinePress', '肩伤应优先推荐器械推胸，实际：' + (swap && swap.key));
});

test('杠铃挂片计算器正确拆解单边配重与空杆情况 (v1.5 #4)', () => {
  const p = core.calcBarbellPlates(72.5, 20);
  assert.strictEqual(p.emptyBar, false);
  assert.strictEqual(p.perSideKg, 26.25);
  assert.deepStrictEqual(p.flatPlates, [25, 1.25]);
  assert.strictEqual(p.achievedKg, 72.5);

  const barOnly = core.calcBarbellPlates(20, 20);
  assert.strictEqual(barOnly.emptyBar, true);
  assert.strictEqual(barOnly.flatPlates.length, 0);
});

test('周期化减载周能在高负荷或多次力竭后触发预警 (v1.5 #5)', () => {
  const today = '2026-12-14';
  const sessions = [];
  for (let w = 0; w < 5; w++) {
    const d1 = core.isoDate(core.addDays(core.parseISO(today), -w * 7));
    const d2 = core.isoDate(core.addDays(core.parseISO(today), -w * 7 - 2));
    sessions.push({ date: d1, sets: [{ key: 'bench', records: [{ weightKg: 60, reps: 8, rir: 'fail' }] }] });
    sessions.push({ date: d2, sets: [{ key: 'squat', records: [{ weightKg: 80, reps: 8, rir: 'fail' }] }] });
  }
  const warn = core.evalDeloadStatus(sessions, { active: false }, today);
  assert.strictEqual(warn.recommendDeload, true);
  assert.ok(warn.consecutiveWeeks >= 4);

  const active = core.evalDeloadStatus(sessions, { active: true, until: '2026-12-20', mode: 'volume' }, today);
  assert.strictEqual(active.active, true);
  assert.strictEqual(active.daysLeft, 7);
});

test('自适应真实 TDEE 反推引擎根据体重趋势校正代谢 (v1.5 #6)', () => {
  const base = core.calcNutrition(profile, 15);
  assert.strictEqual(base.target, 1956);
  // 假设连续 21 天体重稳定下降约 0.45 kg/周 → 真实 TDEE 高于公式 TDEE
  const weights = [
    { date: '2026-11-20', kg: 70.6 },
    { date: '2026-11-24', kg: 70.4 },
    { date: '2026-11-28', kg: 70.1 },
    { date: '2026-12-03', kg: 69.8 },
    { date: '2026-12-07', kg: 69.5 },
    { date: '2026-12-11', kg: 69.2 }
  ];
  const res = core.calcAdaptiveTdee(weights, base);
  assert.strictEqual(res.ready, true);
  assert.ok(res.estimatedTdee > base.tdee, '体重下降快于预期时反推 TDEE 应高于公式：' + res.estimatedTdee);
  const overridden = core.calcNutrition(profile, 15, { overrideTdee: res.estimatedTdee });
  assert.strictEqual(overridden.adaptiveTdeeUsed, true);
  assert.ok(overridden.target > base.target);
});

test('残余营养素凑单器能匹配高蛋白低卡缺口 (v1.5 #7)', () => {
  const foods = [
    { id: 'k:chicken', name: '鸡胸肉', grams: 100, portion: '100g', kcal: 133, protein: 27, carbs: 0, fat: 3 },
    { id: 'k:rice', name: '米饭', grams: 100, portion: '100g', kcal: 116, protein: 2.6, carbs: 26, fat: 0.3 },
    { id: 'n:egg', name: '鸡蛋', grams: null, portion: '1 个', kcal: 72, protein: 6.5, carbs: 0.5, fat: 5 }
  ];
  const combos = core.solveMacroPuzzle({ protein: 28, carbs: 0, fat: 3, maxKcal: 180 }, foods);
  assert.ok(combos.length >= 1);
  assert.ok(combos[0].totals.kcal <= 220);
  assert.ok(combos[0].totals.protein >= 20);
});

test('AI 结构化行动卡片解析支持白名单与防畸形拦截 (v1.5 #8)', () => {
  const md = '建议替换动作：\n```fitdaily-action\n[{"type":"swap_exercise","slot":"0-0","name":"器械推胸","sets":3,"reps":"8-12"},{"type":"unknown_bad","x":1},{"type":"log_weight","kg":68.2,"date":"2026-12-14"}]\n```';
  const res = core.parseAiActions(md);
  assert.strictEqual(res.cleanText, '建议替换动作：');
  assert.strictEqual(res.actions.length, 2);
  assert.strictEqual(res.actions[0].type, 'swap_exercise');
  assert.strictEqual(res.actions[1].type, 'log_weight');
});

test('Markdown 渲染支持表格、引用、有序/无序列表、代码块与斜体/删除线并防 XSS', () => {
  const md = [
    '| 食物 | 热量 |',
    '|---|---|',
    '| 鸡胸肉 | **133** kcal |',
    '',
    '> 参考建议 *轻度* ~~超标~~',
    '1. 第一步 `rice`',
    '- 项目 A',
    '```js',
    'const x = "<script>";',
    '```',
    '<img src=x onerror=alert(1)>'
  ].join('\n');
  const html = core.renderSafeMarkdown(md);
  assert.ok(html.indexOf('<table class="ai-table">') !== -1, '应渲染表格');
  assert.ok(html.indexOf('<th>食物</th>') !== -1 && html.indexOf('<td><strong>133</strong> kcal</td>') !== -1);
  assert.ok(html.indexOf('<blockquote class="ai-quote">') !== -1);
  assert.ok(html.indexOf('<em>轻度</em>') !== -1 && html.indexOf('<del>超标</del>') !== -1);
  assert.ok(html.indexOf('<ol><li>第一步 <code>rice</code></li></ol>') !== -1);
  assert.ok(html.indexOf('<ul><li>项目 A</li></ul>') !== -1);
  assert.ok(html.indexOf('<pre class="ai-pre"><code>') !== -1);
  assert.strictEqual(html.indexOf('<img'), -1, '不可输出未转义 img 标签');
  assert.strictEqual(html.indexOf('<script>'), -1, '不可输出未转义 script 标签');
});

test('AI 流式输出中剥离未闭合 fitdaily-action 代码块并识别 json 包裹的白名单卡片', () => {
  const streamingMd = '建议记入晚餐：\n```fitdaily-action\n{"type":"add_calorie_bank","kcal":600';
  const sRes = core.parseAiActions(streamingMd);
  assert.strictEqual(sRes.cleanText, '建议记入晚餐：');
  assert.strictEqual(sRes.hasPendingAction, true);
  assert.strictEqual(sRes.actions.length, 0);

  const jsonWrapped = '已生成：\n```json\n{"type":"add_calorie_bank","entryType":"overeat","kcal":600,"note":"沙拉"}\n```';
  const jRes = core.parseAiActions(jsonWrapped);
  assert.strictEqual(jRes.cleanText, '已生成：');
  assert.strictEqual(jRes.actions.length, 1);
  assert.strictEqual(jRes.actions[0].kcal, 600);
});

test('今日已吃记录计算正常三餐剩余与真实超标，AI 识餐解析 log_meal', () => {
  const base = core.calcNutrition(profile, 15);
  const mealLogs = {
    '2026-12-14': [
      { id: '1', name: '午餐沙拉', kcal: 600, protein: 56, carbs: 53, fat: 17.5 }
    ]
  };
  const s1 = core.calcMealLogSummary(mealLogs, base, '2026-12-14');
  assert.strictEqual(s1.eaten.kcal, 600);
  assert.strictEqual(s1.remain.kcal, base.target - 600);
  assert.strictEqual(s1.overeatKcal, 0, '正常 600 kcal 午餐不应判定为超标');

  mealLogs['2026-12-14'].push({ id: '2', name: '聚餐加餐', kcal: 1600, protein: 40, carbs: 150, fat: 80 });
  const s2 = core.calcMealLogSummary(mealLogs, base, '2026-12-14');
  assert.strictEqual(s2.overeatKcal, 2200 - base.target);

  const actRes = core.parseAiActions('识别如下：\n```fitdaily-action\n{"type":"log_meal","name":"午餐沙拉","kcal":600,"protein":56,"carbs":53,"fat":17.5}\n```');
  assert.strictEqual(actRes.actions.length, 1);
  assert.strictEqual(actRes.actions[0].type, 'log_meal');
  assert.strictEqual(actRes.actions[0].kcal, 600);
});

test('审计回归：自适应 TDEE 不自激、热量银行触底不虚增且周日不误报、数学乘号不变斜体', () => {
  const base = core.calcNutrition(profile, 15);
  const weights = [
    { date: '2026-11-20', kg: 70.6 },
    { date: '2026-11-24', kg: 70.4 },
    { date: '2026-11-28', kg: 70.1 },
    { date: '2026-12-03', kg: 69.8 },
    { date: '2026-12-07', kg: 69.5 },
    { date: '2026-12-11', kg: 69.2 }
  ];
  const r1 = core.calcAdaptiveTdee(weights, base, { appliedTdee: null });
  const overridden = core.calcNutrition(profile, 15, { overrideTdee: r1.estimatedTdee });
  const r2 = core.calcAdaptiveTdee(weights, overridden, {
    appliedTdee: { appliedKcal: r1.estimatedTdee, appliedAt: '2026-12-14' }
  });
  assert.strictEqual(r2.estimatedTdee, r1.estimatedTdee, '当天应用自适应 TDEE 后不应产生正反馈漂移');

  // 单日存超过 (target - floor) 时，存款上限不能超过当日可安全扣减额度
  const maxSafe = base.target - base.bmr;
  const overSave = core.calcCalorieBank(base, {
    entries: [{ id: 's1', date: '2026-12-14', weekStart: '2026-12-14', type: 'save', deltaKcal: -1000 }]
  }, '2026-12-14');
  assert.strictEqual(overSave.savedCreditKcal, maxSafe, '触底截断后不应虚增聚餐额度');
  assert.strictEqual(overSave.todaySaveLeft, 0);

  // 周日（2026-12-20）记入爆碳：tomorrowPerDay 应为 0，sundayOvereatKcal 应有提示值
  const sun = core.calcCalorieBank(base, {
    entries: [{ id: 's2', date: '2026-12-20', weekStart: '2026-12-14', type: 'overeat', deltaKcal: 600 }]
  }, '2026-12-20');
  assert.strictEqual(sun.tomorrowPerDay, 0);
  assert.strictEqual(sun.sundayOvereatKcal, 600);

  // 数学乘号不应误变斜体
  const mathHtml = core.renderSafeMarkdown('公式：10 * 70 + 6.25 * 175 = 1793.75');
  assert.strictEqual(mathHtml.indexOf('<em>'), -1, '乘号公式不应触发斜体：' + mathHtml);
});

test('练前动态热身库覆盖 9 大肌群并按推/拉/腿与伤病护盾精准匹配', () => {
  assert.ok(Array.isArray(core.PRE_WARMUP_LIBRARY) && core.PRE_WARMUP_LIBRARY.length >= 15);
  const allGroups = {};
  core.PRE_WARMUP_LIBRARY.forEach((item) => {
    assert.ok(item.key && item.name && item.durationSec > 0);
    item.groups.forEach((g) => { allGroups[g] = true; });
  });
  ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'quads', 'glutes_hams', 'calves', 'core'].forEach((g) => {
    assert.ok(allGroups[g], '热身库缺少肌群覆盖：' + g);
  });

  const pushDay = {
    title: '推日（胸·肩·三头）',
    exercises: [
      { name: '杠铃卧推', group: 'chest', sets: 4 },
      { name: '哑铃推举', group: 'shoulders', sets: 3 },
      { name: '绳索下压', group: 'triceps', sets: 3 }
    ]
  };
  const pushRes = core.buildPreWarmup(pushDay);
  assert.ok(pushRes.items.length >= 3 && pushRes.items.length <= 4);
  assert.strictEqual(pushRes.groups[0], 'chest');
  assert.ok(pushRes.items.some((it) => it.groups.indexOf('chest') !== -1), '推日应匹配胸部热身动作');
  assert.ok(pushRes.items.some((it) => it.groups.indexOf('shoulders') !== -1), '推日应匹配肩部热身动作');

  const legDay = {
    title: '腿日',
    exercises: [
      { name: '杠铃深蹲', group: 'quads', sets: 4 },
      { name: '罗马尼亚硬拉', group: 'glutes_hams', sets: 3 },
      { name: '提踵', group: 'calves', sets: 3 }
    ]
  };
  const legRes = core.buildPreWarmup(legDay);
  assert.ok(legRes.items.some((it) => it.groups.indexOf('quads') !== -1), '腿日应匹配下肢热身动作');
  assert.ok(!legRes.items.some((it) => it.key === 'arm_circles'), '纯下肢日不应优先推荐绕肩');

  // 伤病避雷：勾选 knee + wrist 时应自动避开深蹲热身/俯卧撑/猫牛/世界最伟大拉伸等高负荷关节动作
  const safeLeg = core.buildPreWarmup(legDay, { injuries: ['knee', 'wrist'] });
  assert.strictEqual(safeLeg.filteredByInjury, true);
  assert.ok(!safeLeg.items.some((it) => it.avoidInjuries.indexOf('knee') !== -1), '膝盖不适时不应推荐徒手深蹲等伤膝热身');
});

console.log('\n----------------------------------------');
console.log('通过 ' + passed + ' 项，失败 ' + failed + ' 项');
if (failed > 0) process.exitCode = 1;