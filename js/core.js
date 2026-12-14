/*!
 * core.js — FitDaily 本地版的纯逻辑层（无 DOM 依赖）
 * 可在浏览器（window.FP.core）与 Node（module.exports）中运行，便于单元测试。
 */
(function (root) {
  'use strict';

  var FP = (root.FP = root.FP || {});

  /* ------------------------------------------------------------------ *
   * 常量
   * ------------------------------------------------------------------ */

  // 活动系数（Harris-Benedict / Mifflin 体系常用取值）
  var ACTIVITY = {
    sedentary: { factor: 1.2, label: '久坐少动', note: '几乎不运动' },
    light: { factor: 1.375, label: '轻度活动', note: '每周 1–3 次训练' },
    moderate: { factor: 1.55, label: '中度活动', note: '每周 3–5 次训练' },
    active: { factor: 1.725, label: '高度活动', note: '每周 6–7 次训练' },
    athlete: { factor: 1.9, label: '极高强度', note: '体力工作 + 每天训练' }
  };

  // 目标 → 热量调整、蛋白质系数与推荐区间
  var GOALS = {
    cut: {
      key: 'cut',
      label: '减脂',
      short: '减脂',
      adjust: -0.15,
      adjustRange: [10, 20],
      proteinPerKg: 2.2,
      proteinRange: [1.8, 2.7],
      fatPct: 0.25,
      ratePerWeek: [0.005, 0.01],
      rateHint: '建议每周减重不超过体重的 1%'
    },
    bulk: {
      key: 'bulk',
      label: '增肌',
      short: '增肌',
      adjust: 0.12,
      adjustRange: [5, 15],
      proteinPerKg: 1.8,
      proteinRange: [1.6, 2.2],
      fatPct: 0.25,
      ratePerWeek: [0.0025, 0.005],
      rateHint: '建议每周增重不超过体重的 0.5%'
    },
    maintain: {
      key: 'maintain',
      label: '保持 / 塑形',
      short: '保持',
      adjust: 0,
      adjustRange: [0, 0],
      proteinPerKg: 1.6,
      proteinRange: [1.4, 2.0],
      fatPct: 0.25,
      ratePerWeek: [0, 0],
      rateHint: '保持热量平衡，围度与力量稳步提升'
    }
  };

  var EXPERIENCE = {
    beginner: { key: 'beginner', label: '新手', months: '< 6 个月' },
    intermediate: { key: 'intermediate', label: '中级', months: '6 个月 – 2 年' },
    advanced: { key: 'advanced', label: '高级', months: '2 年以上' }
  };

  var EQUIPMENT = {
    gym: { key: 'gym', label: '健身房器械' },
    home: { key: 'home', label: '居家无器械' }
  };

  var DIET_PREF = {
    normal: { key: 'normal', label: '普通饮食' },
    vegetarian: { key: 'vegetarian', label: '蛋奶素' },
    vegan: { key: 'vegan', label: '纯素' },
    lowcarb: { key: 'lowcarb', label: '低碳水' }
  };

  // 每周训练天数 → 默认训练日（ISO 星期：1=周一 … 7=周日）
  var DEFAULT_WEEKDAYS = {
    2: [1, 4],
    3: [1, 3, 5],
    4: [1, 2, 4, 5],
    5: [1, 2, 3, 4, 5],
    6: [1, 2, 3, 4, 5, 6]
  };

  var WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

  /* ------------------------------------------------------------------ *
   * 数值工具
   * ------------------------------------------------------------------ */

  function toNum(v, fallback) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    return isFinite(n) ? n : (fallback === undefined ? NaN : fallback);
  }

  function clamp(v, min, max) {
    return Math.min(max, Math.max(min, v));
  }

  /** 四舍五入到指定小数位 */
  function round(v, digits) {
    var f = Math.pow(10, digits || 0);
    return Math.round((toNum(v, 0) + Number.EPSILON) * f) / f;
  }

  /** 取整到 step 的倍数（营养克数常按 5g 展示） */
  function roundTo(v, step) {
    step = step || 5;
    return Math.round(toNum(v, 0) / step) * step;
  }

  function pct(part, total) {
    if (!total) return 0;
    return round((part / total) * 100, 0);
  }

  /* ------------------------------------------------------------------ *
   * 代谢与营养计算
   * ------------------------------------------------------------------ */

  function normalizeProfile(p) {
    p = p || {};
    return {
      sex: p.sex === 'female' ? 'female' : 'male',
      age: clamp(toNum(p.age, 25), 14, 90),
      height: clamp(toNum(p.height, 175), 120, 230),
      weight: clamp(toNum(p.weight, 70), 30, 200),
      bodyFat: isFinite(toNum(p.bodyFat, NaN)) ? clamp(toNum(p.bodyFat), 3, 60) : null,
      equipment: EQUIPMENT[p.equipment] ? p.equipment : 'gym',
      activity: ACTIVITY[p.activity] ? p.activity : 'light',
      goal: GOALS[p.goal] ? p.goal : 'cut',
      days: clamp(Math.round(toNum(p.days, 3)), 2, 6),
      experience: EXPERIENCE[p.experience] ? p.experience : 'beginner',
      diet: DIET_PREF[p.diet] ? p.diet : 'normal',
      // 4 天分化方式：upperlower（上下肢）| bro（胸背肩腿）
      split: p.split === 'bro' ? 'bro' : 'upperlower'
    };
  }

  /**
   * 基础代谢率。默认 Mifflin-St Jeor（1990）。
   * 已知体脂率时采用 Katch-McArdle（基于瘦体重）以获得更准确的结果。
   */
  function calcBmr(profile, options) {
    options = options || {};
    var p = normalizeProfile(profile);
    var mifflin = 10 * p.weight + 6.25 * p.height - 5 * p.age + (p.sex === 'male' ? 5 : -161);
    var result = { raw: mifflin, formula: 'Mifflin-St Jeor' };
    if (p.bodyFat !== null && options.useBodyFat !== false) {
      var lbm = p.weight * (1 - p.bodyFat / 100);
      var katch = 370 + 21.6 * lbm;
      if (isFinite(katch) && katch > 0) {
        result = { raw: katch, formula: 'Katch-McArdle', lbm: round(lbm, 1) };
      }
    }
    // value 为展示用整数；raw 保留小数，供 TDEE 与目标热量计算（避免多次取整累积误差）
    result.value = round(result.raw, 0);
    return result;
  }

  function calcTdee(bmr, activityKey) {
    var a = ACTIVITY[activityKey] || ACTIVITY.light;
    return round(bmr * a.factor, 0);
  }

  /**
   * 计算完整营养方案。
   * @param {object} profile 用户档案
   * @param {number} [adjustPct] 热量调整百分比（减脂为缺口、增肌为盈余），不传则用目标默认值
   * @param {object} [opts] 可选项（如 overrideTdee 自适应真实代谢覆盖值）
   */
  function calcNutrition(profile, adjustPct, opts) {
    var p = normalizeProfile(profile);
    var goal = GOALS[p.goal];
    var bmrInfo = calcBmr(p);
    // 全部用未取整的 BMR/TDEE 计算，最后再取整，避免多次取整累积误差（与上游结果一致）
    var formulaRawTdee = bmrInfo.raw * ACTIVITY[p.activity].factor;
    var formulaTdee = round(formulaRawTdee, 0);
    var overrideVal = opts && toNum(opts.overrideTdee, NaN);
    var useOverride = isFinite(overrideVal) && overrideVal > 0;
    var rawTdee = useOverride ? Math.max(bmrInfo.value, overrideVal) : formulaRawTdee;
    var tdee = round(rawTdee, 0);

    var adjust = isFinite(toNum(adjustPct, NaN))
      ? clamp(toNum(adjustPct), goal.adjustRange[0], goal.adjustRange[1])
      : Math.abs(round(goal.adjust * 100, 0));
    if (goal.key === 'maintain') adjust = 0;

    var factor = goal.key === 'cut' ? 1 - adjust / 100 : goal.key === 'bulk' ? 1 + adjust / 100 : 1;
    var target = round(rawTdee * factor, 0);

    var proteinG = round(goal.proteinPerKg * p.weight, 0);
    var fatG = round((target * goal.fatPct) / 9, 0);
    var carbsG = round(Math.max(0, target - proteinG * 4 - fatG * 9) / 4, 0);

    var proteinKcal = proteinG * 4;
    var fatKcal = fatG * 9;
    var carbsKcal = carbsG * 4;
    var macroKcal = proteinKcal + fatKcal + carbsKcal;

    var water = round(p.weight * 35, -1);

    var weeklyKg = round((Math.abs(rawTdee - target) * 7) / 7700, 2);
    var maxKg = round(p.weight * (goal.key === 'bulk' ? 0.005 : 0.01), 2);
    var capped = Math.min(weeklyKg, maxKg);

    return {
      profile: p,
      bmr: bmrInfo.value,
      bmrFormula: bmrInfo.formula,
      lbm: bmrInfo.lbm || null,
      tdee: tdee,
      formulaTdee: formulaTdee,
      adaptiveTdeeUsed: useOverride,
      target: target,
      adjust: adjust,
      delta: target - tdee,
      protein: proteinG,
      carbs: carbsG,
      fat: fatG,
      proteinKcal: proteinKcal,
      carbsKcal: carbsKcal,
      fatKcal: fatKcal,
      macroKcal: macroKcal,
      proteinPct: pct(proteinKcal, macroKcal),
      carbsPct: pct(carbsKcal, macroKcal),
      fatPct: pct(fatKcal, macroKcal),
      proteinPerKg: round(proteinG / p.weight, 1),
      fatEnergyPct: pct(fatKcal, target),
      water: water,
      waterPerKg: 35,
      weeklyKg: capped,
      weeklyJin: round(capped * 2, 1),
      goal: goal
    };
  }

  /** 蛋白质 / 脂肪是否落在推荐区间 */
  function macroCheck(nutrition) {
    var goal = GOALS[nutrition.profile.goal] || GOALS.cut;
    var pr = goal.proteinRange;
    var perKg = nutrition.protein / nutrition.profile.weight;
    return {
      proteinOk: perKg >= pr[0] && perKg <= pr[1],
      proteinRange: pr,
      fatOk: nutrition.fatEnergyPct >= 20 && nutrition.fatEnergyPct <= 35,
      fatRange: [20, 35]
    };
  }

  /* ------------------------------------------------------------------ *
   * 单位换算
   * ------------------------------------------------------------------ */

  var KG_PER_JIN = 0.5; // 1 斤 = 0.5 kg
  var CM_PER_FT = 30.48;

  function kgToJin(kg) { return round(toNum(kg, 0) / KG_PER_JIN, 1); }
  function jinToKg(jin) { return round(toNum(jin, 0) * KG_PER_JIN, 1); }

  function cmToFtIn(cm) {
    var totalIn = toNum(cm, 0) / 2.54;
    var ft = Math.floor(totalIn / 12);
    var inch = Math.round(totalIn - ft * 12);
    if (inch === 12) { ft += 1; inch = 0; }
    return { ft: ft, inch: inch, text: ft + ' 英尺 ' + inch + ' 英寸' };
  }
  function ftInToCm(ft, inch) {
    return round((toNum(ft, 0) * 12 + toNum(inch, 0)) * 2.54, 1);
  }

  /** 把内部统一单位（kg/cm）转换成展示单位 */
  function displayWeight(kg, unit) {
    if (unit === 'jin') return { value: kgToJin(kg), unit: '斤', text: kgToJin(kg) + ' 斤' };
    return { value: round(kg, 1), unit: 'kg', text: round(kg, 1) + ' kg' };
  }

  function displayHeight(cm, unit) {
    if (unit === 'ft') {
      var r = cmToFtIn(cm);
      return { value: r.text, unit: 'ft', ft: r.ft, inch: r.inch };
    }
    return { value: round(cm, 0), unit: 'cm', text: round(cm, 0) + ' cm' };
  }

  /* ------------------------------------------------------------------ *
   * 日期 / 日历
   * ------------------------------------------------------------------ */

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function isoDate(d) {
    if (typeof d === 'string') return d;
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function parseISO(str) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ''));
    if (!m) return null;
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function todayISO() { return isoDate(new Date()); }

  function addDays(date, n) {
    var d = new Date(date.getTime());
    d.setDate(d.getDate() + n);
    return d;
  }

  /** ISO 星期：1=周一 … 7=周日 */
  function isoWeekday(date) {
    var d = date instanceof Date ? date : parseISO(date);
    var w = d.getDay();
    return w === 0 ? 7 : w;
  }

  function startOfWeek(date) {
    var d = new Date(date.getTime());
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (isoWeekday(d) - 1));
    return d;
  }

  /** 生成月历矩阵：按周一开头，每行 7 天，前后补足整周 */
  function monthMatrix(year, month /* 0-based */) {
    var first = new Date(year, month, 1);
    var start = startOfWeek(first);
    var weeks = [];
    var cursor = new Date(start.getTime());
    for (var w = 0; w < 6; w++) {
      var row = [];
      for (var i = 0; i < 7; i++) {
        row.push({
          date: isoDate(cursor),
          day: cursor.getDate(),
          month: cursor.getMonth(),
          year: cursor.getFullYear(),
          inMonth: cursor.getMonth() === month,
          weekday: isoWeekday(cursor)
        });
        cursor = addDays(cursor, 1);
      }
      weeks.push(row);
      if (row[6].inMonth === false && cursor.getMonth() !== month) break;
    }
    return weeks;
  }

  /** 连续打卡天数（从今天或昨天往前数，遇到缺失即停止） */
  function streakDays(checkins, fromDate) {
    var map = checkins || {};
    var cursor = fromDate ? parseISO(fromDate) : new Date();
    cursor.setHours(0, 0, 0, 0);
    if (!map[isoDate(cursor)]) cursor = addDays(cursor, -1);
    var streak = 0;
    while (map[isoDate(cursor)]) {
      streak++;
      cursor = addDays(cursor, -1);
    }
    return streak;
  }

  function fmtDateCN(iso) {
    var d = parseISO(iso);
    if (!d) return iso;
    return d.getFullYear() + ' 年 ' + (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日';
  }

  function fmtMonthCN(year, month0) { return year + ' 年 ' + (month0 + 1) + ' 月'; }

  /* ------------------------------------------------------------------ *
   * 训练容量 / 覆盖统计
   * ------------------------------------------------------------------ */

  /** 单次训练容量：总组数（无负重记录时用组数×次数估算总次数） */
  function sessionVolume(sets) {
    var list = sets || [];
    return list.reduce(function (sum, s) {
      var n = toNum(s && s.sets, 0);
      var reps = parseReps(s && s.reps);
      return sum + n * reps;
    }, 0);
  }

  /** 解析 "8-12" / "10" / "12-15" 为平均次数 */
  function parseReps(text) {
    var m = String(text == null ? '' : text).match(/(\d+)\s*(?:[-–~]\s*(\d+))?/);
    if (!m) return 0;
    var a = Number(m[1]);
    var b = m[2] ? Number(m[2]) : a;
    return (a + b) / 2;
  }

  /* ------------------------------------------------------------------ *
   * 热量估算（力量训练）
   * kcal = MET × 3.5 × 体重(kg) / 200 × 分钟数
   * MET 取组间加权平均：复合大动作更高，孤立动作更低。
   * 这是通用估算，与器械重量、组间真实心率等有关，仅供参考。
   * ------------------------------------------------------------------ */

  var MET_BY_GROUP = {
    chest: 5.0,
    back: 5.0,
    shoulders: 4.0,
    biceps: 3.5,
    triceps: 3.5,
    quads: 6.0,
    glutes_hams: 6.0,
    calves: 3.5,
    core: 3.5,
    other: 4.0
  };

  // 少数大重量复合动作单独上调
  var MET_BY_KEY = {
    squat: 6.5, deadlift: 6.5, rdl: 6.5, legPress: 6.0,
    bench: 5.5, row: 5.5, pullup: 5.5, tBarRow: 5.5,
    ohp: 5.0, standingOhp: 5.0, hipThrust: 5.5, lunge: 6.0, splitSquat: 5.5
  };

  /** 单个动作的 MET（找不到时按 4.0） */
  function metForExercise(ex) {
    ex = ex || {};
    if (ex.key && MET_BY_KEY[ex.key]) return MET_BY_KEY[ex.key];
    if (ex.group && MET_BY_GROUP[ex.group]) return MET_BY_GROUP[ex.group];
    return 4.0;
  }

  /**
   * 估算一次训练的热量消耗
   * @param {object} opts { weightKg, durationMin, sets:[{sets,reps,key,group}] }
   * @returns {{kcal:number, met:number, minutes:number, totalSets:number}}
   */
  function estimateCalories(opts) {
    opts = opts || {};
    var weightKg = clamp(toNum(opts.weightKg, 70), 30, 200);
    var sets = Array.isArray(opts.sets) ? opts.sets : [];
    var totalSets = sets.reduce(function (sum, s) { return sum + Math.max(0, toNum(s && s.sets, 0)); }, 0);
    if (!totalSets) return { kcal: 0, met: 0, minutes: 0, totalSets: 0 };

    var minutes = toNum(opts.durationMin, 0);
    // 没有时长记录时按每组约 1.6 分钟（含组间休息）估算
    if (!(minutes > 0)) minutes = totalSets * 1.6;

    var metSum = 0;
    sets.forEach(function (s) {
      metSum += metForExercise(s) * Math.max(0, toNum(s && s.sets, 0));
    });
    var metAvg = metSum / totalSets;
    var kcal = Math.round((metAvg * 3.5 * weightKg / 200) * minutes);
    return { kcal: kcal, met: round(metAvg, 1), minutes: Math.round(minutes), totalSets: totalSets };
  }

  /* ------------------------------------------------------------------ *
   * 导出：CSV / ICS
   * ------------------------------------------------------------------ */

  function csvCell(v) {
    var s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function toCsv(rows) {
    return rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
  }

  function icsEscape(text) {
    return String(text == null ? '' : text)
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  }

  function utf8Length(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).length;
    // 兜底：按 UTF-8 规则手工计算字节数
    var bytes = 0;
    for (var i = 0; i < str.length; i++) {
      var code = str.charCodeAt(i);
      if (code < 0x80) bytes += 1;
      else if (code < 0x800) bytes += 2;
      else if (code >= 0xd800 && code <= 0xdbff) { bytes += 4; i++; }
      else bytes += 3;
    }
    return bytes;
  }

  function icsFold(line) {
    // RFC 5545：每行不超过 75 个八位组，续行以一个空格开头。
    // 中文按 UTF-8 字节计算，且不能把一个多字节字符拆到两行。
    var out = [];
    var buf = '';
    var bufBytes = 0;
    var LIMIT = 73;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      var chBytes = utf8Length(ch);
      if (bufBytes + chBytes > LIMIT) {
        out.push(buf);
        buf = '';
        bufBytes = 0;
      }
      buf += ch;
      bufBytes += chBytes;
    }
    if (buf) out.push(buf);
    return out.join('\r\n ');
  }

  function icsStamp(d) {
    return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) +
      'T' + pad(d.getUTCHours()) + pad(d.getUTCMinutes()) + pad(d.getUTCSeconds()) + 'Z';
  }

  function icsLocal(d) {
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) +
      'T' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
  }

  /**
   * 生成每周循环的训练日程 .ics
   * @param {object} opts { weekdays:[1,3,5], time:'18:30', leadMinutes:30, weeks:52, summary, description, startDate }
   */
  function buildIcs(opts) {
    opts = opts || {};
    var weekdays = (opts.weekdays && opts.weekdays.length ? opts.weekdays : [1, 3, 5])
      .map(function (w) { return clamp(Math.round(toNum(w, 1)), 1, 7); });
    var time = /^(\d{1,2}):(\d{2})$/.exec(opts.time || '18:30') || [null, 18, '30'];
    var hour = clamp(Number(time[1]), 0, 23);
    var minute = clamp(Number(time[2]), 0, 59);
    var lead = Math.max(0, Math.round(toNum(opts.leadMinutes, 15)));
    var weeks = clamp(Math.round(toNum(opts.weeks, 52)), 1, 104);
    var start = opts.startDate ? parseISO(opts.startDate) : new Date();
    start = start || new Date();
    var dayTitles = opts.dayTitles || [];

    var lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//FitDaily//Training Schedule//CN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:' + icsEscape(opts.calendarName || 'FitDaily 训练计划'),
      'X-WR-TIMEZONE:Asia/Shanghai'
    ];

    weekdays.forEach(function (wd, index) {
      // 找到从 start 起第一个匹配的该星期日期
      var first = new Date(start.getTime());
      first.setHours(0, 0, 0, 0);
      var diff = (wd - isoWeekday(first) + 7) % 7;
      first = addDays(first, diff);
      first.setHours(hour, minute, 0, 0);

      var title = dayTitles[index] || ('训练日 ' + (index + 1));
      lines.push(
        'BEGIN:VEVENT',
        'UID:fitdaily-' + wd + '-' + (isoDate(start).replace(/-/g, '')) + '@local',
        'DTSTAMP:' + icsStamp(new Date()),
        'DTSTART:' + icsLocal(first),
        'DURATION:PT75M',
        'RRULE:FREQ=WEEKLY;COUNT=' + weeks,
        'SUMMARY:' + icsEscape((opts.summaryPrefix || 'FitDaily 训练 · ') + title),
        'DESCRIPTION:' + icsEscape(opts.description || '来自 FitDaily 的训练安排，打开网站查看当天动作。'),
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        'DESCRIPTION:' + icsEscape('该训练了：' + title),
        'TRIGGER:-PT' + lead + 'M',
        'END:VALARM',
        'END:VEVENT'
      );
    });

    lines.push('END:VCALENDAR');
    return lines.map(icsFold).join('\r\n') + '\r\n';
  }

  /* ------------------------------------------------------------------ *
   * 其它小工具
   * ------------------------------------------------------------------ */

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatMacros(n) {
    return {
      kcal: Math.round(n.target) + ' kcal',
      protein: n.protein + ' g',
      carbs: n.carbs + ' g',
      fat: n.fat + ' g'
    };
  }

  /** 数值区间判断是否命中 */
  function inRange(value, range) {
    return value >= range[0] && value <= range[1];
  }

  /* ------------------------------------------------------------------ *
   * v1.4 新增纯算法层：负重吨位 / 热身配重 / 器械平替 / 保底模式 /
   *                    碳水循环 / 周热量银行 / 肌群恢复 / 多维成就 / AI 上下文
   * ------------------------------------------------------------------ */

  /** 单次训练总吨位（kg）：有实际组记录按重量×次数累加 */
  function sessionTonnage(sets) {
    var list = Array.isArray(sets) ? sets : [];
    var total = 0;
    list.forEach(function (s) {
      if (!s) return;
      if (Array.isArray(s.records) && s.records.length) {
        s.records.forEach(function (r) {
          if (!r) return;
          var w = Math.max(0, toNum(r.weightKg, 0));
          var rp = Math.max(0, toNum(r.reps, 0));
          total += w * rp;
        });
        return;
      }
      var wFallback = toNum(s.weightKg, 0);
      if (wFallback > 0) {
        total += wFallback * Math.max(0, toNum(s.sets, 0)) * parseReps(s.reps);
      }
    });
    return Math.round(total);
  }

  /** 查找某动作最近一次记录的重量与次数（用于自动预填） */
  function lastExerciseLog(sessions, key, name) {
    var list = Array.isArray(sessions) ? sessions : [];
    for (var i = list.length - 1; i >= 0; i--) {
      var s = list[i];
      var sets = s && Array.isArray(s.sets) ? s.sets : [];
      for (var j = sets.length - 1; j >= 0; j--) {
        var item = sets[j];
        if (!item) continue;
        var hit = key
          ? (item.key === key || (!item.key && name && item.name === name))
          : (name && item.name === name);
        if (!hit) continue;
        if (Array.isArray(item.records) && item.records.length) {
          for (var k = item.records.length - 1; k >= 0; k--) {
            var r = item.records[k];
            if (r && (toNum(r.weightKg, 0) > 0 || toNum(r.reps, 0) > 0)) {
              return {
                weightKg: round(Math.max(0, toNum(r.weightKg, 0)), 1),
                reps: Math.max(0, Math.round(toNum(r.reps, 0)))
              };
            }
          }
        }
        if (toNum(item.weightKg, 0) > 0) {
          return {
            weightKg: round(toNum(item.weightKg, 0), 1),
            reps: Math.max(1, Math.round(parseReps(item.reps) || 10))
          };
        }
      }
    }
    return null;
  }

  var WARMUP_KEYS = {
    squat: 1, deadlift: 1, rdl: 1, bench: 1, inclinePress: 1,
    'inclinePress-2': 1, row: 1, tBarRow: 1, ohp: 1, standingOhp: 1,
    legPress: 1, hipThrust: 1
  };

  function isWarmupCompound(ex) {
    return !!(ex && ex.key && WARMUP_KEYS[ex.key]);
  }

  /** 按目标工作重量生成 50% / 70% / 85% 渐进热身组建议 */
  function calcWarmupSets(workWeightKg, weightUnit) {
    var w = toNum(workWeightKg, 0);
    if (!isFinite(w) || w < 20) {
      return {
        needed: true,
        emptyTip: '建议先用空杆或极轻重量完成 2 组 × 8–10 次热身，充分活动肩髋膝关节。',
        sets: []
      };
    }
    var steps = [
      { pct: 0.5, reps: 8, note: '激活关节' },
      { pct: 0.7, reps: 5, note: '熟悉轨迹' },
      { pct: 0.85, reps: 2, note: '神经募集' }
    ];
    return {
      needed: true,
      emptyTip: '',
      sets: steps.map(function (st) {
        var kg = round(Math.max(10, roundTo(w * st.pct, 2.5)), 1);
        var disp = weightUnit === 'jin' ? (round(kg * 2, 1) + ' 斤') : (kg + ' kg');
        return {
          pct: Math.round(st.pct * 100),
          weightKg: kg,
          reps: st.reps,
          note: st.note,
          display: disp + ' × ' + st.reps + ' 次'
        };
      })
    };
  }

  var EQUIP_LABELS = {
    barbell: '杠铃',
    dumbbell: '哑铃',
    cable: '绳索',
    machine: '固定器械',
    bodyweight: '自重/徒手'
  };

  function exerciseEquipType(ex) {
    ex = ex || {};
    var k = String(ex.key || '');
    var n = String(ex.name || '');
    if (/^(squat|deadlift|rdl|bench|row|inclinePress-2|standingOhp|tBarRow|shrug|hipThrust)$/.test(k) ||
      /杠铃|硬拉|T\s*杠|罗马尼亚/.test(n)) return 'barbell';
    if (/^(facePull|pushdown|latPulldown|seatedRow|straightPulldown)$/.test(k) ||
      /绳索|面拉|下压|高位下拉/.test(n)) return 'cable';
    if (/^(machinePress|legPress|legCurl|abduction|preacherCurl|seatedCalf)$/.test(k) ||
      /器械|腿举|腿弯举|外展|牧师凳|坐姿提踵/.test(n)) return 'machine';
    if (/^(pushup|pushup-2|pushup-3|pushup-4|pushup-5|pushup-6|pullup|dip|plank|sidePlank|crunch|legRaise|squat-2|squat-3|hipThrust-2|hipThrust-3|lunge-2|splitSquat-2|row-2|row-3|superman|wallSit|deadBug|benchDip|doorFrameHang|sideLunge|calfRaise)$/.test(k) ||
      /俯卧撑|引体|双杠|平板|卷腹|徒手|深蹲跳|臀桥|悬垂|死虫|超人|静蹲|门框|毛巾|侧弓步|凳上/.test(n)) return 'bodyweight';
    if (/哑铃|水瓶|锤式|飞鸟|侧平举|前平举|箭步蹲|分腿蹲|臂屈伸|弯举/.test(n)) return 'dumbbell';
    if (Array.isArray(ex.equipment) && ex.equipment.indexOf('home') !== -1 && ex.equipment.indexOf('gym') === -1) {
      return 'bodyweight';
    }
    return 'dumbbell';
  }

  function exercisePattern(ex) {
    ex = ex || {};
    var g = String(ex.group || '');
    var text = String(ex.key || '') + ' ' + String(ex.name || '');
    if (g === 'chest') {
      if (/fly|飞鸟/i.test(text)) return 'chest_fly';
      if (/incline|上斜/i.test(text)) return 'incline_push';
      return 'horizontal_push';
    }
    if (g === 'back') {
      if (/pulldown|pullup|hang|下拉|引体|悬挂/i.test(text)) return 'vertical_pull';
      if (/facePull|reverseFly|superman|面拉|反向飞鸟|超人/i.test(text)) return 'upper_back_pull';
      return 'horizontal_pull';
    }
    if (g === 'shoulders') {
      if (/ohp|肩推/i.test(text)) return 'vertical_push';
      if (/shrug|耸肩/i.test(text)) return 'shrug';
      return 'shoulder_iso';
    }
    if (g === 'quads') return 'knee_dominant';
    if (g === 'glutes_hams') {
      if (/curl|弯举/i.test(text)) return 'knee_flexion';
      if (/abduction|sideLunge|外展|侧弓步/i.test(text)) return 'hip_abduction';
      return 'hip_hinge';
    }
    if (g === 'biceps') return 'biceps_iso';
    if (g === 'triceps') return 'triceps_iso';
    if (g === 'calves') return 'calf';
    if (g === 'core') return 'core';
    return 'other';
  }

  /** 器械被占现场平替推荐（同肌群、优先不同器械 & 同动作模式，最多返回 3 个） */
  function suggestSwaps(currentEx, allExercises, preferredEquip, excludeKeys) {
    if (!currentEx) return [];
    var list = Array.isArray(allExercises) ? allExercises : [];
    var curKey = currentEx.key || '';
    var curGroup = currentEx.group || '';
    var curType = exerciseEquipType(currentEx);
    var curPat = exercisePattern(currentEx);
    var exSet = {};
    (excludeKeys || []).forEach(function (k) { if (k) exSet[k] = true; });
    if (curKey) exSet[curKey] = true;

    var candidates = list.filter(function (ex) {
      if (!ex || !ex.key || exSet[ex.key]) return false;
      if (curGroup && ex.group && ex.group !== curGroup) return false;
      if (curGroup && !ex.group) return false;
      return true;
    }).map(function (ex) {
      var eqType = exerciseEquipType(ex);
      var pat = exercisePattern(ex);
      var score = 0;
      if (eqType !== curType) score += 5;
      if (pat === curPat) score += 4;
      if (preferredEquip && Array.isArray(ex.equipment) && ex.equipment.indexOf(preferredEquip) !== -1) score += 3;
      if (ex.img) score += 1;
      return { ex: ex, eqType: eqType, score: score };
    });

    candidates.sort(function (a, b) { return b.score - a.score; });

    var diffEquip = candidates.filter(function (c) { return c.eqType !== curType; });
    var picked = (diffEquip.length >= 2 ? diffEquip : candidates).slice(0, 3);
    return picked.map(function (item) {
      var ex = item.ex;
      var img = ex.img !== undefined ? ex.img : ('img/' + (ex.imageKey || ex.key) + '.webp');
      return {
        key: ex.key,
        name: ex.name || '替代动作',
        muscle: ex.muscle || currentEx.muscle || '',
        group: ex.group || curGroup,
        sets: toNum(currentEx.sets, toNum(ex.sets, 3)),
        reps: ex.reps || currentEx.reps || '8-12',
        rest: toNum(ex.rest, toNum(currentEx.rest, 90)),
        tip: ex.tip || '',
        mistake: ex.mistake || '',
        fix: ex.fix || '',
        img: img,
        demo: img ? 'https://lihua2779.github.io/fit-plan/' + img : '',
        equipType: item.eqType,
        equipLabel: EQUIP_LABELS[item.eqType] || '其他'
      };
    });
  }

  /** 20 分钟保底应急训练：挑选最多 3 个高收益复合动作、每项压缩至 ≤2 组、休息 ≤60s */
  function buildExpressDay(day) {
    day = day || {};
    var list = Array.isArray(day.exercises) ? day.exercises : [];
    var targetCount = list.length <= 2 ? list.length : Math.min(3, list.length);
    var scored = list.map(function (ex, idx) {
      var score = (MET_BY_KEY[ex.key] ? 10 : 0) + (isWarmupCompound(ex) ? 6 : 0) + (toNum(ex.sets, 3) >= 4 ? 2 : 0);
      return { ex: ex, idx: idx, score: score };
    }).sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.idx - b.idx;
    });

    var chosen = [];
    var seenGroup = {};
    scored.forEach(function (item) {
      if (chosen.length >= targetCount) return;
      var g = item.ex.group || ('_' + item.idx);
      if (!seenGroup[g]) {
        seenGroup[g] = true;
        chosen.push(item);
      }
    });
    if (chosen.length < targetCount) {
      scored.forEach(function (item) {
        if (chosen.length >= targetCount) return;
        if (chosen.indexOf(item) === -1) chosen.push(item);
      });
    }
    chosen.sort(function (a, b) { return a.idx - b.idx; });

    var totalSets = 0;
    var exercises = chosen.map(function (item) {
      var ex = item.ex;
      var s = Math.max(1, Math.min(toNum(ex.sets, 3), 2));
      totalSets += s;
      return {
        slot: ex.slot,
        idx: ex.idx,
        key: ex.key,
        name: ex.name,
        muscle: ex.muscle,
        group: ex.group,
        sets: s,
        reps: ex.reps || '8-12',
        rest: Math.max(30, Math.min(toNum(ex.rest, 90), 60)),
        tip: ex.tip || '',
        mistake: ex.mistake || '',
        fix: ex.fix || '',
        img: ex.img || '',
        demo: ex.demo || ''
      };
    });

    return {
      index: day.index || 0,
      title: day.title || '保底训练',
      muscles: day.muscles || '',
      express: true,
      estMinutes: exercises.length ? Math.max(12, totalSets * 2 + 4) : 0,
      exercises: exercises
    };
  }

  /** 自动碳水循环：训练日上调碳水、休息日按比例下调，保证周总热量守恒与安全底线 */
  function calcCarbCycle(basePlan, opts) {
    if (!basePlan) return null;
    opts = opts || {};
    var enabled = !!opts.enabled;
    var pctVal = clamp(Math.round(toNum(opts.highPct, 12)), 5, 25);
    var weekdays = Array.isArray(opts.weekdays) ? opts.weekdays : [];
    var T = clamp(weekdays.length, 0, 7);
    var R = 7 - T;
    var floor = Math.max(basePlan.bmr, basePlan.profile && basePlan.profile.sex === 'female' ? 1200 : 1500);

    function applyDelta(deltaKcal) {
      var rawTarget = Math.max(floor, round(basePlan.target + deltaKcal, 0));
      var carbs = Math.max(50, round(basePlan.carbs + (rawTarget - basePlan.target) / 4, 0));
      var deltaCarbs = carbs - basePlan.carbs;
      var target = Math.max(floor, round(basePlan.target + deltaCarbs * 4, 0));
      return {
        target: target,
        protein: basePlan.protein,
        carbs: carbs,
        fat: basePlan.fat,
        deltaKcal: target - basePlan.target,
        deltaCarbs: deltaCarbs
      };
    }

    if (!enabled) {
      return {
        enabled: false,
        mode: 'flat',
        label: '未开启',
        highPct: pctVal,
        deltaKcal: 0,
        deltaCarbs: 0,
        target: basePlan.target,
        protein: basePlan.protein,
        carbs: basePlan.carbs,
        fat: basePlan.fat,
        highTarget: basePlan.target,
        highCarbs: basePlan.carbs,
        lowTarget: basePlan.target,
        lowCarbs: basePlan.carbs,
        note: ''
      };
    }

    if (T === 0 || R === 0) {
      return {
        enabled: true,
        mode: 'flat',
        label: '需同时含训练日与休息日',
        highPct: pctVal,
        deltaKcal: 0,
        deltaCarbs: 0,
        target: basePlan.target,
        protein: basePlan.protein,
        carbs: basePlan.carbs,
        fat: basePlan.fat,
        highTarget: basePlan.target,
        highCarbs: basePlan.carbs,
        lowTarget: basePlan.target,
        lowCarbs: basePlan.carbs,
        note: '当前每周训练日为 ' + T + ' 天，需同时有训练日与休息日才能循环。'
      };
    }

    var highDelta = round(basePlan.carbsKcal * pctVal / 100, 0);
    var lowDelta = -round((highDelta * T) / R, 0);
    var highInfo = applyDelta(highDelta);
    var lowInfo = applyDelta(lowDelta);
    var isTrain = !!opts.isTrainingToday;
    var active = isTrain ? highInfo : lowInfo;

    return {
      enabled: true,
      mode: isTrain ? 'high' : 'low',
      label: isTrain ? ('高碳训练日 +' + pctVal + '%') : '低碳休息日',
      highPct: pctVal,
      deltaKcal: active.deltaKcal,
      deltaCarbs: active.deltaCarbs,
      target: active.target,
      protein: active.protein,
      carbs: active.carbs,
      fat: active.fat,
      highTarget: highInfo.target,
      highCarbs: highInfo.carbs,
      lowTarget: lowInfo.target,
      lowCarbs: lowInfo.carbs,
      note: '训练日 ' + highInfo.target + ' kcal（碳水 ' + highInfo.carbs + 'g）· 休息日 ' +
        lowInfo.target + ' kcal（碳水 ' + lowInfo.carbs + 'g），周总热量保持不变。'
    };
  }

  /** 周热量银行：聚餐预存与爆碳摊销（严格锁死蛋白质与 BMR 安全底线） */
  function calcCalorieBank(basePlan, bankState, todayIso) {
    if (!basePlan) return null;
    var today = todayIso || todayISO();
    var todayDate = parseISO(today) || new Date();
    var weekStartDate = startOfWeek(todayDate);
    var weekStart = isoDate(weekStartDate);
    var weekEndDate = addDays(weekStartDate, 6);
    var weekEnd = isoDate(weekEndDate);
    var entries = (bankState && Array.isArray(bankState.entries)) ? bankState.entries : [];
    var weekEntries = entries.filter(function (e) { return e && e.weekStart === weekStart; });

    var floor = Math.max(basePlan.bmr, basePlan.profile && basePlan.profile.sex === 'female' ? 1200 : 1500);
    var maxDailySave = Math.max(0, round(basePlan.target - floor, 0));

    var savedTotal = 0;
    var spentTotal = 0;
    var todayDirectKcal = 0;
    var amortizeTodayKcal = 0;
    var pendingOvereatKcal = 0;
    var tomorrowPerDay = 0;
    var sundayOvereatKcal = 0;
    var saveByDate = {};

    weekEntries.forEach(function (e) {
      var dKcal = toNum(e.deltaKcal, 0);
      if (e.type === 'save') {
        var absSave = Math.abs(dKcal);
        var dKey = e.date || today;
        saveByDate[dKey] = (saveByDate[dKey] || 0) + absSave;
        if (e.date === today) todayDirectKcal -= absSave;
      } else if (e.type === 'spend') {
        spentTotal += Math.abs(dKcal);
        if (e.date === today) todayDirectKcal += Math.abs(dKcal);
      } else if (e.type === 'overeat' && dKcal > 0) {
        pendingOvereatKcal += dKcal;
        var eDate = parseISO(e.date);
        if (!eDate) return;
        var daysLeftAfter = clamp(Math.round((weekEndDate.getTime() - eDate.getTime()) / 86400000), 0, 6);
        if (e.date < today && daysLeftAfter > 0 && today <= weekEnd) {
          amortizeTodayKcal -= dKcal / daysLeftAfter;
        } else if (e.date === today) {
          if (daysLeftAfter > 0) tomorrowPerDay += dKcal / daysLeftAfter;
          else sundayOvereatKcal += dKcal;
        }
      }
    });

    Object.keys(saveByDate).forEach(function (dKey) {
      savedTotal += Math.min(saveByDate[dKey], maxDailySave);
    });
    var todaySaveLeft = Math.max(0, round(maxDailySave - (saveByDate[today] || 0), 0));

    var savedCreditKcal = Math.max(0, round(savedTotal - spentTotal, 0));
    var rawTodayAdjust = round(todayDirectKcal + amortizeTodayKcal, 0);
    var rawTarget = round(basePlan.target + rawTodayAdjust, 0);
    var target = Math.max(floor, rawTarget);
    var clampedByFloor = rawTarget < floor;
    var appliedDelta = target - basePlan.target;

    var carbs = Math.max(50, basePlan.carbs + round((appliedDelta * 0.7) / 4, 0));
    var fat = Math.max(30, basePlan.fat + round((appliedDelta * 0.3) / 9, 0));

    return {
      weekStart: weekStart,
      weekEntries: weekEntries,
      savedCreditKcal: savedCreditKcal,
      todaySaveLeft: todaySaveLeft,
      maxDailySave: maxDailySave,
      pendingOvereatKcal: round(pendingOvereatKcal, 0),
      tomorrowPerDay: round(tomorrowPerDay, 0),
      sundayOvereatKcal: round(sundayOvereatKcal, 0),
      todayAdjustKcal: appliedDelta,
      clampedByFloor: clampedByFloor,
      floor: floor,
      target: target,
      protein: basePlan.protein,
      carbs: carbs,
      fat: fat
    };
  }

  var MUSCLE_RECOVERY_HOURS = {
    chest: 60,
    back: 60,
    shoulders: 48,
    biceps: 40,
    triceps: 40,
    quads: 72,
    glutes_hams: 72,
    calves: 36,
    core: 36
  };

  var MUSCLE_GROUP_NAMES = {
    chest: '胸部',
    back: '背部',
    shoulders: '肩部',
    biceps: '二头肌',
    triceps: '三头肌',
    quads: '股四头肌',
    glutes_hams: '臀·腿后',
    calves: '小腿',
    core: '核心'
  };

  function inferGroupFromText(item) {
    if (item && item.group && MUSCLE_RECOVERY_HOURS[item.group]) return item.group;
    var txt = String((item && (item.muscle || item.name)) || '');
    if (/胸/.test(txt)) return 'chest';
    if (/背/.test(txt)) return 'back';
    if (/肩|三角/.test(txt)) return 'shoulders';
    if (/二头/.test(txt)) return 'biceps';
    if (/三头/.test(txt)) return 'triceps';
    if (/股四|腿前/.test(txt)) return 'quads';
    if (/臀|腘绳|腿后/.test(txt)) return 'glutes_hams';
    if (/小腿/.test(txt)) return 'calves';
    if (/腹|核心/.test(txt)) return 'core';
    return '';
  }

  /* ------------------------------------------------------------------ *
   * 练前动态热身库与肌群自动匹配
   * ------------------------------------------------------------------ */

  var PRE_WARMUP_LIBRARY = [
    {
      key: 'arm_circles',
      name: '大臂画圈绕肩',
      groups: ['shoulders', 'chest', 'back'],
      durationSec: 35,
      repsText: '前后各 12 圈',
      targetLabel: '肩袖肌群 · 胸肩前束',
      tip: '沉肩收腹，由小圈到大圈均匀润滑肩关节囊，避免耸肩借力。',
      avoidInjuries: []
    },
    {
      key: 'chest_opener',
      name: '站姿动态扩胸',
      groups: ['chest', 'shoulders', 'back'],
      durationSec: 35,
      repsText: '15 次',
      targetLabel: '胸大肌 · 上背菱形肌',
      tip: '站姿双臂水平向后打开伸展胸大肌，回抱时轻柔呼吸，充分润滑胸肩前侧。',
      avoidInjuries: []
    },
    {
      key: 'scapular_pushup',
      name: '肩胛俯卧撑激活',
      groups: ['chest', 'shoulders', 'triceps', 'core'],
      durationSec: 35,
      repsText: '12 次',
      targetLabel: '前锯肌 · 肩胛稳定性',
      tip: '双肘保持伸直锁定，仅做肩胛骨主动前引推高与回缩下沉。',
      avoidInjuries: ['wrist', 'shoulder']
    },
    {
      key: 'wall_slide',
      name: '靠墙天使滑举',
      groups: ['shoulders', 'back'],
      durationSec: 40,
      repsText: '12 次',
      targetLabel: '中下斜方肌 · 外旋肌群',
      tip: '后背与手臂轻贴墙面，从 W 字沿墙面向上滑举至 Y 字，收紧核心不顶腰。',
      avoidInjuries: []
    },
    {
      key: 'cat_cow',
      name: '猫牛式胸椎伸展',
      groups: ['back', 'core'],
      durationSec: 40,
      repsText: '10 组呼吸',
      targetLabel: '胸椎灵活性 · 竖脊肌',
      tip: '呼气弓背向上推开肩胛，吸气逐节延展胸椎，动作柔和配合呼吸。',
      avoidInjuries: ['wrist']
    },
    {
      key: 'band_pull_apart',
      name: '徒手水平外展夹背',
      groups: ['back', 'shoulders'],
      durationSec: 35,
      repsText: '15 次',
      targetLabel: '三角肌后束 · 中背肌群',
      tip: '掌心相对平举双臂向两侧打开，感受两侧肩胛骨向脊柱中心靠拢。',
      avoidInjuries: []
    },
    {
      key: 'thoracic_rotation',
      name: '翻书式胸椎旋转',
      groups: ['back', 'chest', 'core'],
      durationSec: 40,
      repsText: '每侧 8 次',
      targetLabel: '胸椎旋转度 · 腹斜肌',
      tip: '侧卧屈膝固定骨盆不晃动，上侧手臂画大弧线向对侧打开翻书旋转胸椎。',
      avoidInjuries: ['lowerBack']
    },
    {
      key: 'elbow_wrist_flow',
      name: '站姿二头与前臂伸展',
      groups: ['biceps', 'triceps'],
      durationSec: 35,
      repsText: '每侧 12 次',
      targetLabel: '肱二头肌 · 前臂屈伸肌群',
      tip: '扶支撑物轻柔外旋肩与前臂，拉伸激活肱二头肌与肘前肌群。',
      avoidInjuries: []
    },
    {
      key: 'triceps_swing',
      name: '过顶三头肌伸展激活',
      groups: ['triceps', 'biceps', 'shoulders'],
      durationSec: 35,
      repsText: '每侧 20 秒',
      targetLabel: '肱三头肌长头 · 肩关节',
      tip: '屈肘将手掌放于上背中央，另一手轻拉肘尖向内上方牵伸，预热三头与肩部。',
      avoidInjuries: ['shoulder', 'elbow']
    },
    {
      key: 'leg_swings',
      name: '扶墙前后动态摆腿',
      groups: ['quads', 'glutes_hams'],
      durationSec: 40,
      repsText: '每侧 12 次',
      targetLabel: '髋屈肌 · 腘绳肌',
      tip: '核心微绷稳住腰椎，仅用髋关节带动直腿轻快摆动，由低幅度逐步放大。',
      avoidInjuries: ['lowerBack']
    },
    {
      key: 'bodyweight_squat_warmup',
      name: '深蹲宽距屈髋激活',
      groups: ['quads', 'glutes_hams', 'calves'],
      durationSec: 40,
      repsText: '10 次',
      targetLabel: '膝关节 · 髋屈伸 · 腘绳肌',
      tip: '先深蹲沉髋到底部展开髋膝踝，再双手扶脚尖顺势伸膝抬臀拉展腿后侧。',
      avoidInjuries: ['knee']
    },
    {
      key: 'glute_bridge_warmup',
      name: '动态臀桥激活',
      groups: ['glutes_hams', 'core'],
      durationSec: 40,
      repsText: '15 次',
      targetLabel: '臀大肌 · 骨盆稳定核心',
      tip: '脚跟发力推起骨盆至肩髋膝成直线，顶峰收缩臀部 1 秒后缓放。',
      avoidInjuries: []
    },
    {
      key: 'worlds_greatest_stretch',
      name: '世界最伟大拉伸动态版',
      groups: ['quads', 'glutes_hams', 'back', 'core'],
      durationSec: 45,
      repsText: '每侧 6 次',
      targetLabel: '髋屈伸 · 腘绳肌 · 胸椎',
      tip: '弓步下沉手撑地，内侧手肘下探再向天花板旋转打开胸廓。',
      avoidInjuries: ['knee', 'wrist']
    },
    {
      key: 'calf_ankle_rock',
      name: '扶墙小腿与踝背屈伸展',
      groups: ['calves', 'quads'],
      durationSec: 35,
      repsText: '每侧 15 秒',
      targetLabel: '腓肠肌 · 踝背屈活动度',
      tip: '前后弓步扶墙，后脚跟稳踩地面，前屈髋膝感受小腿后侧与跟腱深度拉伸。',
      avoidInjuries: []
    },
    {
      key: 'dead_bug_warmup',
      name: '死虫式核心预激活',
      groups: ['core'],
      durationSec: 40,
      repsText: '交替 12 次',
      targetLabel: '腹横肌 · 骨盆抗伸展',
      tip: '下背始终轻压垫面不拱起，吐气时对侧手脚同步缓慢下放并收回。',
      avoidInjuries: []
    }
  ];

  function hasInjuryConflict(item, injuries) {
    if (!item || !Array.isArray(item.avoidInjuries) || !item.avoidInjuries.length) return false;
    if (!Array.isArray(injuries) || !injuries.length) return false;
    for (var i = 0; i < item.avoidInjuries.length; i++) {
      if (injuries.indexOf(item.avoidInjuries[i]) !== -1) return true;
    }
    return false;
  }

  function cloneWarmupItem(item) {
    return {
      key: item.key,
      name: item.name,
      groups: item.groups.slice(),
      durationSec: item.durationSec,
      repsText: item.repsText,
      targetLabel: item.targetLabel,
      tip: item.tip,
      avoidInjuries: item.avoidInjuries.slice()
    };
  }

  /** 根据训练日动作自动匹配练前动态热身（3–4 个动作，避开勾选的不适关节） */
  function buildPreWarmup(day, opts) {
    opts = opts || {};
    var injuries = Array.isArray(opts.injuries) ? opts.injuries : [];
    var exercises = (day && Array.isArray(day.exercises)) ? day.exercises : [];

    var groupWeights = {};
    exercises.forEach(function (ex) {
      var g = inferGroupFromText(ex);
      if (!g) return;
      var w = Math.max(1, toNum(ex && ex.sets, 3));
      groupWeights[g] = (groupWeights[g] || 0) + w;
    });

    var activeGroups = Object.keys(groupWeights).sort(function (a, b) {
      return groupWeights[b] - groupWeights[a];
    });

    var safePool = PRE_WARMUP_LIBRARY.filter(function (item) {
      return !hasInjuryConflict(item, injuries);
    });
    var filteredByInjury = safePool.length < PRE_WARMUP_LIBRARY.length;

    // 极端多伤病兜底：若安全池不足 3 个，按冲突数量最少补齐
    if (safePool.length < 3) {
      var fallbackSorted = PRE_WARMUP_LIBRARY.slice().sort(function (a, b) {
        var ca = (a.avoidInjuries || []).filter(function (z) { return injuries.indexOf(z) !== -1; }).length;
        var cb = (b.avoidInjuries || []).filter(function (z) { return injuries.indexOf(z) !== -1; }).length;
        return ca - cb;
      });
      fallbackSorted.forEach(function (item) {
        if (safePool.length < 3 && safePool.indexOf(item) === -1) safePool.push(item);
      });
    }

    var targetCount = opts.maxItems
      ? clamp(Math.round(toNum(opts.maxItems, 4)), 1, 6)
      : (activeGroups.length <= 1 ? 3 : 4);
    targetCount = Math.min(targetCount, safePool.length);

    var selected = [];
    if (!activeGroups.length) {
      var generalKeys = ['arm_circles', 'cat_cow', 'glute_bridge_warmup', 'dead_bug_warmup'];
      generalKeys.forEach(function (k) {
        if (selected.length >= targetCount) return;
        for (var i = 0; i < safePool.length; i++) {
          if (safePool[i].key === k && selected.indexOf(safePool[i]) === -1) {
            selected.push(safePool[i]);
            break;
          }
        }
      });
      safePool.forEach(function (item) {
        if (selected.length < targetCount && selected.indexOf(item) === -1) selected.push(item);
      });
    } else {
      var covered = {};
      var primaryGroup = activeGroups[0];
      while (selected.length < targetCount) {
        var bestItem = null;
        var bestScore = -Infinity;
        for (var j = 0; j < safePool.length; j++) {
          var cand = safePool[j];
          if (selected.indexOf(cand) !== -1) continue;
          var score = 0;
          var matchesToday = 0;
          for (var k = 0; k < cand.groups.length; k++) {
            var cg = cand.groups[k];
            if (groupWeights[cg]) {
              matchesToday++;
              score += Math.min(6, groupWeights[cg] * 0.45);
              if (!covered[cg]) score += 4;
            }
          }
          if (cand.groups[0] === primaryGroup) score += 3;
          if (matchesToday === 0) score -= 5;
          // 次序稳定性偏好
          score -= j * 0.01;
          if (score > bestScore) {
            bestScore = score;
            bestItem = cand;
          }
        }
        if (!bestItem) break;
        selected.push(bestItem);
        bestItem.groups.forEach(function (g) {
          if (groupWeights[g]) covered[g] = true;
        });
      }
    }

    var items = selected.map(cloneWarmupItem);
    var totalSec = items.reduce(function (sum, it) { return sum + (it.durationSec || 35); }, 0);
    var totalMinutes = Math.max(2, Math.round((totalSec + items.length * 10) / 60));
    var groupsLabel = activeGroups.length
      ? activeGroups.slice(0, 4).map(function (g) { return MUSCLE_GROUP_NAMES[g] || g; }).join(' · ')
      : '全身关节综合激活';

    return {
      items: items,
      groups: activeGroups,
      groupsLabel: groupsLabel,
      totalSec: totalSec,
      totalMinutes: totalMinutes,
      filteredByInjury: filteredByInjury
    };
  }

  /** 根据最近 7 天训练记录计算 9 大肌群实时恢复度（0-100%） */
  function calcMuscleRecovery(sessions, nowMs) {
    var now = isFinite(nowMs) ? nowMs : Date.now();
    var list = Array.isArray(sessions) ? sessions : [];
    var order = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'quads', 'glutes_hams', 'calves', 'core'];
    var acc = {};
    order.forEach(function (g) {
      acc[g] = { fatigue: 0, minHoursAgo: null, lastSets: 0 };
    });

    list.forEach(function (s) {
      if (!s) return;
      var ts = NaN;
      if (s.at) {
        var parsed = Date.parse(s.at);
        if (isFinite(parsed)) ts = parsed;
      }
      if (!isFinite(ts) && s.date) {
        var d = parseISO(s.date);
        if (d) { d.setHours(18, 0, 0, 0); ts = d.getTime(); }
      }
      if (!isFinite(ts)) return;
      var hoursAgo = (now - ts) / 3600000;
      if (hoursAgo < 0 || hoursAgo > 168) return;

      var daySetsByGroup = {};
      (s.sets || []).forEach(function (item) {
        var g = inferGroupFromText(item);
        if (!g || !acc[g]) return;
        daySetsByGroup[g] = (daySetsByGroup[g] || 0) + Math.max(1, toNum(item.sets, 3));
      });

      Object.keys(daySetsByGroup).forEach(function (g) {
        var sets = daySetsByGroup[g];
        var recH = MUSCLE_RECOVERY_HOURS[g] || 48;
        var factor = Math.max(0, 1 - hoursAgo / recH);
        var load = Math.min(1.2, 0.45 + sets * 0.12);
        acc[g].fatigue += factor * load;
        if (acc[g].minHoursAgo === null || hoursAgo < acc[g].minHoursAgo) {
          acc[g].minHoursAgo = hoursAgo;
          acc[g].lastSets = sets;
        }
      });
    });

    var groups = {};
    var outList = order.map(function (g) {
      var info = acc[g];
      var recH = MUSCLE_RECOVERY_HOURS[g];
      var pctVal = clamp(Math.round((1 - Math.min(1, info.fatigue)) * 100), 0, 100);
      var status = pctVal < 45 ? 'fatigued' : (pctVal < 90 ? 'recovering' : 'ready');
      var remainingHours = 0;
      if (info.minHoursAgo !== null && pctVal < 100) {
        remainingHours = Math.max(0, Math.ceil(recH - info.minHoursAgo));
      }
      var obj = {
        key: g,
        label: MUSCLE_GROUP_NAMES[g] || g,
        recoveryPct: pctVal,
        status: status,
        hoursAgo: info.minHoursAgo === null ? null : Math.round(info.minHoursAgo),
        remainingHours: remainingHours,
        lastSets: info.lastSets
      };
      groups[g] = obj;
      return obj;
    });

    return { groups: groups, list: outList };
  }

  /** 多维度成就评估：动态年度目标 + 6 项里程碑 */
  function evalAchievements(st, plan, year) {
    st = st || {};
    var yr = year || new Date().getFullYear();
    var prefix = yr + '-';
    var sessions = Array.isArray(st.sessions) ? st.sessions : [];
    var totalWorkouts = sessions.length;
    var yearWorkouts = sessions.filter(function (s) {
      return s && typeof s.date === 'string' && s.date.indexOf(prefix) === 0;
    }).length;

    var daysPerWeek = (st.profile && toNum(st.profile.days, 3)) || 3;
    var autoGoal = clamp(Math.round(daysPerWeek) * 52, 52, 365);
    var rawCustom = st.achievements && toNum(st.achievements.customGoal, NaN);
    var customGoal = isFinite(rawCustom) && rawCustom >= 12 ? Math.round(clamp(rawCustom, 12, 365)) : null;
    var annualGoal = customGoal || autoGoal;
    var annualPercent = Math.min(100, Math.floor((yearWorkouts / annualGoal) * 100));

    var checkins = st.checkins && typeof st.checkins === 'object' ? st.checkins : {};
    var streak = streakDays(checkins);
    var totalCheckins = Object.keys(checkins).length;

    var weekStart = startOfWeek(new Date());
    var weekCheckins = 0;
    for (var i = 0; i < 7; i++) {
      if (checkins[isoDate(addDays(weekStart, i))]) weekCheckins++;
    }

    var maxSessionTonnage = 0;
    var totalTonnage = 0;
    sessions.forEach(function (s) {
      var t = isFinite(toNum(s && s.tonnage, NaN)) ? toNum(s.tonnage, 0) : sessionTonnage(s && s.sets);
      totalTonnage += t;
      if (t > maxSessionTonnage) maxSessionTonnage = t;
    });

    var waterTarget = (plan && plan.water) || 2000;
    var waterLogs = st.waterLogs && typeof st.waterLogs === 'object' ? st.waterLogs : {};
    var waterSuccessDays = Object.keys(waterLogs).filter(function (d) {
      return toNum(waterLogs[d], 0) >= waterTarget;
    }).length;

    var weights = Array.isArray(st.weights) ? st.weights.slice().sort(function (a, b) {
      return a.date < b.date ? -1 : 1;
    }) : [];
    var targetW = toNum(st.targetWeight, NaN);
    var lastW = weights.length ? toNum(weights[weights.length - 1].kg, NaN) : NaN;
    var goalKey = st.profile && st.profile.goal;
    var weightReached = false;
    if (isFinite(targetW) && targetW > 0 && isFinite(lastW)) {
      var gap = lastW - targetW;
      weightReached = Math.abs(gap) < 0.05 || (goalKey === 'cut' && gap <= 0) || (goalKey === 'bulk' && gap >= 0);
    }

    var milestones = [
      {
        key: 'streak7',
        icon: '🔥',
        name: '七日连胜',
        desc: '连续打卡 7 天',
        progressText: '当前 ' + streak + '/7 天',
        unlocked: streak >= 7
      },
      {
        key: 'month30',
        icon: '💎',
        name: '坚持月度',
        desc: '累计打卡满 30 天',
        progressText: '已打卡 ' + totalCheckins + '/30 天',
        unlocked: totalCheckins >= 30
      },
      {
        key: 'weekFull',
        icon: '📅',
        name: '本周全勤',
        desc: '单周打卡达计划天数（' + daysPerWeek + ' 次）',
        progressText: '本周 ' + weekCheckins + '/' + daysPerWeek + ' 次',
        unlocked: weekCheckins >= daysPerWeek
      },
      {
        key: 'tonnage3k',
        icon: '🏋️',
        name: '钢铁吨位',
        desc: '单次训练 ≥ 3000 kg 或累计 ≥ 10000 kg',
        progressText: '最高单次 ' + maxSessionTonnage + ' kg',
        unlocked: maxSessionTonnage >= 3000 || totalTonnage >= 10000
      },
      {
        key: 'water3d',
        icon: '💧',
        name: '补水达人',
        desc: '饮水达标满 3 天',
        progressText: '达标 ' + waterSuccessDays + '/3 天',
        unlocked: waterSuccessDays >= 3
      },
      {
        key: 'weightGoal',
        icon: '🎯',
        name: '体重达标',
        desc: '达成个人设定目标体重',
        progressText: weightReached ? '已达成目标' : (isFinite(targetW) ? '目标 ' + round(targetW, 1) + ' kg' : '未设目标体重'),
        unlocked: weightReached
      }
    ];

    return {
      year: yr,
      yearWorkouts: yearWorkouts,
      totalWorkouts: totalWorkouts,
      autoGoal: autoGoal,
      customGoal: customGoal,
      annualGoal: annualGoal,
      annualPercent: annualPercent,
      milestones: milestones
    };
  }

  /** 为 AI 私人教练生成脱敏计划摘要 System Prompt */
  function buildAiContext(st, plan, program, extra) {
    st = st || {};
    extra = extra || {};
    var lines = [
      '你是 FitDaily 的专业私人健身与运动营养教练。请基于用户当前计划给出具体、可执行、简洁的中文建议。',
      '安全准则：本建议仅供参考，不能替代医生或注册营养师；如用户描述急性疼痛、关节刺痛、胸闷头晕、慢性病或饮食障碍，必须建议停止训练并就医。'
    ];
    if (!extra.includeContext) {
      return lines.join('\n');
    }
    var p = normalizeProfile(st.profile || {});
    var goalLabel = (GOALS[p.goal] && GOALS[p.goal].label) || p.goal;
    var actLabel = (ACTIVITY[p.activity] && ACTIVITY[p.activity].label) || p.activity;
    var eqLabel = (EQUIPMENT[p.equipment] && EQUIPMENT[p.equipment].label) || p.equipment;
    var expLabel = (EXPERIENCE[p.experience] && EXPERIENCE[p.experience].label) || p.experience;
    var dietLabel = (DIET_PREF[p.diet] && DIET_PREF[p.diet].label) || p.diet;

    lines.push('【用户档案】' + (p.sex === 'female' ? '女' : '男') + '，' + p.age + '岁，' +
      p.height + 'cm，' + p.weight + 'kg' + (p.bodyFat ? ('，体脂 ' + p.bodyFat + '%') : '') +
      '，目标：' + goalLabel + '，器械：' + eqLabel + '，活动：' + actLabel +
      '，每周' + p.days + '练，经验：' + expLabel + '，饮食偏好：' + dietLabel + '。');

    if (plan) {
      lines.push('【基础营养】BMR ' + plan.bmr + ' kcal，TDEE ' + plan.tdee + ' kcal，基础目标 ' +
        plan.target + ' kcal（蛋白 ' + plan.protein + 'g / 碳水 ' + plan.carbs + 'g / 脂肪 ' + plan.fat +
        'g / 饮水 ' + plan.water + 'ml）。');
    }
    if (extra.todayNutrition && extra.todayNutrition.hasAdjustment) {
      var tn = extra.todayNutrition;
      lines.push('【今日动态目标】' + tn.target + ' kcal（蛋白 ' + tn.protein + 'g / 碳水 ' + tn.carbs +
        'g / 脂肪 ' + tn.fat + 'g），原因：' + (tn.badges || []).join('、') + '。');
    }
    if (Array.isArray(st.injuries) && st.injuries.length) {
      var injLabels = st.injuries.map(function (k) {
        return (INJURY_ZONES[k] && INJURY_ZONES[k].label) || k;
      });
      lines.push('【伤病避雷】当前不适部位：' + injLabels.join('、') + '（已优先避开高负荷动作）。');
    }
    if (st.deload && st.deload.active) {
      lines.push('【减载周】当前处于减载模式（' + (st.deload.mode === 'weight' ? '降重 70%' : '减组数 60%') +
        (st.deload.until ? '，至 ' + st.deload.until : '') + '）。');
    }
    if (st.adaptiveTdee && toNum(st.adaptiveTdee.appliedKcal, 0) > 0) {
      lines.push('【自适应 TDEE】已启用体重趋势校准 TDEE：' + st.adaptiveTdee.appliedKcal + ' kcal。');
    }
    if (Array.isArray(program) && program.length) {
      var progSummary = program.map(function (d, idx) {
        var names = (d.exercises || []).map(function (ex) {
          return (ex.slot ? '[' + ex.slot + ']' : '') + ex.name + '(' + ex.sets + 'x' + ex.reps + ')';
        }).join('、');
        return 'Day' + (idx + 1) + ' ' + d.title + '：' + names;
      }).join('；');
      lines.push('【当前训练计划】' + progSummary);
    }
    var sessions = Array.isArray(st.sessions) ? st.sessions : [];
    if (sessions.length) {
      var recentS = sessions.slice(-3).map(function (s) {
        return (s.date || '') + ' ' + (s.dayTitle || '训练') + ' ' + toNum(s.setsCount, 0) + '组';
      }).join('；');
      lines.push('【近期训练】累计 ' + sessions.length + ' 次，最近：' + recentS);
    }
    var weights = Array.isArray(st.weights) ? st.weights : [];
    if (weights.length) {
      var sortedW = weights.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).slice(-3);
      lines.push('【近期体重】' + sortedW.map(function (w) { return w.date + ':' + w.kg + 'kg'; }).join('、') +
        (st.targetWeight ? ('（目标 ' + st.targetWeight + 'kg）') : ''));
    }
    var mealSum = calcMealLogSummary(st.mealLogs, extra.todayNutrition || plan);
    if (mealSum.entries.length) {
      lines.push('【今日已吃】已记 ' + mealSum.entries.length + ' 餐共 ' + mealSum.eaten.kcal + ' kcal（蛋白 ' +
        mealSum.eaten.protein + 'g / 碳水 ' + mealSum.eaten.carbs + 'g / 脂肪 ' + mealSum.eaten.fat +
        'g），今日剩余 ' + mealSum.remain.kcal + ' kcal（剩余蛋白 ' + mealSum.remain.protein + 'g）。');
    }
    lines.push('【可执行卡片规范】当需要直接帮用户记录三餐、调整计划或记入聚餐超标/体重/伤病/减载时，可在回复末尾附带一个 ```fitdaily-action 代码块（JSON 对象或数组），支持的 type：' +
      '1) log_meal {"type":"log_meal","name":"午餐：鸡胸肉沙拉","kcal":600,"protein":56,"carbs":53,"fat":17.5}（正常三餐、加餐、拍照识餐一律用 log_meal，绝不用 add_calorie_bank）；' +
      '2) add_calorie_bank {"type":"add_calorie_bank","entryType":"overeat|save","kcal":500,"note":"原因"}（仅当用户明确超出全天目标要摊销、或主动少吃预存聚餐额度时才用）；' +
      '3) swap_exercise {"type":"swap_exercise","slot":"0-0","name":"新动作名","sets":3,"reps":"8-12","rest":90,"muscle":"肌群","tip":"要点"}；' +
      '4) toggle_carb_cycle {"type":"toggle_carb_cycle","enabled":true,"highPct":12}；' +
      '5) set_deload {"type":"set_deload","active":true,"mode":"volume|weight","days":7}；' +
      '6) set_injuries {"type":"set_injuries","zones":["shoulder"]}；' +
      '7) log_weight {"type":"log_weight","kg":68.5,"bodyFat":18.5,"date":"YYYY-MM-DD"}。仅在确实建议改动数据时输出。');
    return lines.join('\n');
  }

  /* ------------------------------------------------------------------ *
   * v1.5 创新引擎：RIR 渐进 / 伤病护盾 / 节拍器 / 杠铃配重 / 减载 / 自适应 TDEE / 凑单 / AI 行动卡
   * ------------------------------------------------------------------ */

  var LOWER_COMPOUND_KEYS = {
    squat: 1, deadlift: 1, rdl: 1, legPress: 1, hipThrust: 1, lunge: 1, splitSquat: 1
  };

  /** 解析次数区间文本，如 "8-12" / "10" / "30-45秒" */
  function parseRepsRange(repsStr) {
    var s = String(repsStr || '');
    var isTime = /秒|s\b|分|min/i.test(s);
    var m = /(\d+)\s*[-–~]\s*(\d+)/.exec(s);
    if (m) {
      var a = toNum(m[1], 8);
      var b = toNum(m[2], 12);
      return { min: Math.min(a, b), max: Math.max(a, b), isTime: isTime };
    }
    var single = /(\d+)/.exec(s);
    if (single) {
      var n = toNum(single[1], 10);
      return { min: n, max: n, isTime: isTime };
    }
    return { min: 8, max: 12, isTime: isTime };
  }

  /** #1 自动渐进超负荷（结合上次实际重量、次数与 RIR 体感） */
  function calcProgressionAdvice(sessions, ex, weightUnit, deloadOpts) {
    ex = ex || {};
    var range = parseRepsRange(ex.reps);
    var list = Array.isArray(sessions) ? sessions : [];
    var key = ex.key || '';
    var name = ex.name || '';
    var lastRecs = null;

    for (var i = list.length - 1; i >= 0; i--) {
      var s = list[i];
      if (!s || !Array.isArray(s.sets)) continue;
      for (var j = 0; j < s.sets.length; j++) {
        var item = s.sets[j];
        if (!item) continue;
        var match = (key && item.key === key) || (name && item.name === name);
        if (!match) continue;
        if (Array.isArray(item.records) && item.records.length) {
          lastRecs = item.records;
          break;
        }
      }
      if (lastRecs) break;
    }

    if (!lastRecs || !lastRecs.length) return null;

    var maxW = 0;
    var repsSum = 0;
    var easyCount = 0;
    var failCount = 0;
    var allHitTop = true;

    lastRecs.forEach(function (r) {
      var w = Math.max(0, toNum(r && r.weightKg, 0));
      var rp = Math.max(0, Math.round(toNum(r && r.reps, 0)));
      if (w > maxW) maxW = w;
      repsSum += rp;
      if (rp < range.max) allHitTop = false;
      if (r && r.rir === 'easy') easyCount++;
      if (r && r.rir === 'fail') failCount++;
    });

    var lastWeightKg = round(maxW, 1);
    var avgReps = round(repsSum / lastRecs.length, 1);

    function fmtW(kg) {
      if (kg <= 0) return '自重';
      return weightUnit === 'jin' ? (round(kg * 2, 1) + ' 斤') : (round(kg, 1) + ' kg');
    }

    if (deloadOpts && deloadOpts.active && deloadOpts.mode === 'weight' && lastWeightKg > 0) {
      var deloadW = round(Math.max(5, roundTo(lastWeightKg * 0.7, 2.5)), 1);
      return {
        action: 'deload',
        lastWeightKg: lastWeightKg,
        suggestedWeightKg: deloadW,
        suggestedReps: range.min,
        displayWeight: fmtW(deloadW),
        badge: '减载周 70% 重量',
        reason: '当前处于降重减载期，按上次 ' + fmtW(lastWeightKg) + ' 的 70% 轻松完成 ' + range.min + ' 次。'
      };
    }

    if (lastWeightKg <= 0) {
      if (failCount >= 1) {
        return {
          action: 'hold',
          lastWeightKg: 0,
          suggestedWeightKg: 0,
          suggestedReps: Math.max(range.min, Math.round(avgReps)),
          displayWeight: '自重',
          badge: '维持巩固',
          reason: '上次已有力竭组，本次先保质完成目标次数。'
        };
      }
      var nextSelfReps = (easyCount >= Math.ceil(lastRecs.length / 2) || allHitTop)
        ? Math.round(avgReps) + (range.isTime ? 5 : 2)
        : Math.min(range.max + 2, Math.round(avgReps) + 1);
      return {
        action: 'add_reps',
        lastWeightKg: 0,
        suggestedWeightKg: 0,
        suggestedReps: nextSelfReps,
        displayWeight: '自重',
        badge: '冲刺 ' + nextSelfReps + (range.isTime ? ' 秒' : ' 次'),
        reason: '上次自重完成良好，本次尝试提升至 ' + nextSelfReps + (range.isTime ? ' 秒' : ' 次') + '。'
      };
    }

    var stepKg = LOWER_COMPOUND_KEYS[key]
      ? ((lastWeightKg >= 80 && easyCount === lastRecs.length) ? 5 : 2.5)
      : (lastWeightKg < 20 ? 1.25 : 2.5);

    if (failCount >= 2 || (failCount >= 1 && avgReps < range.min)) {
      return {
        action: 'hold',
        lastWeightKg: lastWeightKg,
        suggestedWeightKg: lastWeightKg,
        suggestedReps: Math.max(range.min, Math.round(avgReps)),
        displayWeight: fmtW(lastWeightKg),
        badge: '巩固 ' + fmtW(lastWeightKg),
        reason: '上次训练接近力竭，本次保持 ' + fmtW(lastWeightKg) + ' 优先把动作做稳。'
      };
    }

    if ((easyCount >= Math.ceil(lastRecs.length / 2) && avgReps >= range.min) || (allHitTop && failCount === 0)) {
      var nextKg = round(lastWeightKg + stepKg, 1);
      var deltaStr = weightUnit === 'jin' ? (round(stepKg * 2, 1) + ' 斤') : (stepKg + ' kg');
      return {
        action: 'increase',
        lastWeightKg: lastWeightKg,
        suggestedWeightKg: nextKg,
        suggestedReps: range.min,
        displayWeight: fmtW(nextKg),
        badge: '建议加重 +' + deltaStr,
        reason: '上次 ' + fmtW(lastWeightKg) + ' 体感轻松或已达次数上限，今日可加到 ' + fmtW(nextKg) + ' × ' + range.min + ' 次。'
      };
    }

    var nextReps = Math.min(range.max, Math.max(range.min, Math.round(avgReps) + 1));
    return {
      action: 'add_reps',
      lastWeightKg: lastWeightKg,
      suggestedWeightKg: lastWeightKg,
      suggestedReps: nextReps,
      displayWeight: fmtW(lastWeightKg),
      badge: '冲刺 ' + nextReps + ' 次',
      reason: '保持 ' + fmtW(lastWeightKg) + '，尝试每组推高到 ' + nextReps + ' 次。'
    };
  }

  /** #2 伤病避雷护盾字典（全部映射 data.js 真实 key） */
  var INJURY_ZONES = {
    shoulder: {
      key: 'shoulder',
      label: '肩部不适',
      hint: '避开过头推举、大角度上斜推与双杠深降',
      riskKeys: ['bench', 'inclinePress', 'inclinePress-2', 'ohp', 'ohp-2', 'standingOhp', 'dip', 'frontRaise', 'frontRaise-2', 'fly', 'benchDip', 'pushup-5'],
      safeSwaps: {
        chest: ['machinePress', 'pushup', 'pushup-3'],
        shoulders: ['facePull', 'reverseFly', 'lateralRaise', 'lateralRaise-2'],
        triceps: ['pushdown']
      }
    },
    lowerBack: {
      key: 'lowerBack',
      label: '下背/腰部',
      hint: '避开重脊柱轴向负重与俯身屈髋拉',
      riskKeys: ['squat', 'deadlift', 'rdl', 'row', 'tBarRow', 'standingOhp', 'superman', 'reverseFly-2'],
      safeSwaps: {
        quads: ['legPress', 'splitSquat', 'wallSit', 'lunge-2'],
        glutes_hams: ['legCurl', 'hipThrust', 'hipThrust-2', 'abduction'],
        back: ['seatedRow', 'latPulldown', 'pullup', 'row-2', 'row-3'],
        shoulders: ['ohp', 'lateralRaise', 'ohp-2']
      }
    },
    knee: {
      key: 'knee',
      label: '膝关节不适',
      hint: '减少深蹲/箭步蹲膝主导屈曲，改用臀后链与等长静蹲',
      riskKeys: ['squat', 'squat-2', 'squat-3', 'lunge', 'lunge-2', 'splitSquat', 'splitSquat-2', 'legPress'],
      safeSwaps: {
        quads: ['wallSit', 'hipThrust', 'hipThrust-2'],
        glutes_hams: ['hipThrust', 'hipThrust-2', 'rdl', 'legCurl', 'abduction']
      }
    },
    wrist: {
      key: 'wrist',
      label: '手腕不适',
      hint: '避开撑地掌根折腕、杠铃卧推与直杆弯举',
      riskKeys: ['pushup', 'pushup-2', 'pushup-4', 'pushup-5', 'pushup-6', 'plank', 'sidePlank', 'benchDip', 'curl', 'lyingExt', 'bench'],
      safeSwaps: {
        chest: ['machinePress', 'fly', 'pushup-3'],
        core: ['crunch', 'deadBug', 'legRaise'],
        biceps: ['hammerCurl', 'preacherCurl', 'hammerCurl-2'],
        triceps: ['pushdown']
      }
    },
    elbow: {
      key: 'elbow',
      label: '肘部不适',
      hint: '避开大角度肘屈伸过载（仰卧臂屈伸、双杠与直杆弯举）',
      riskKeys: ['lyingExt', 'benchDip', 'dip', 'pushup-6', 'curl', 'preacherCurl', 'pullup'],
      safeSwaps: {
        triceps: ['pushdown', 'machinePress'],
        biceps: ['hammerCurl', 'hammerCurl-2'],
        back: ['latPulldown', 'seatedRow', 'straightPulldown', 'row-2']
      }
    }
  };

  function checkInjuryRisk(ex, activeZones) {
    var zones = Array.isArray(activeZones) ? activeZones : [];
    if (!ex || !ex.key || !zones.length) return { risky: false, zones: [], reason: '' };
    var hits = [];
    zones.forEach(function (zk) {
      var z = INJURY_ZONES[zk];
      if (z && z.riskKeys.indexOf(ex.key) !== -1) {
        hits.push({ key: z.key, label: z.label });
      }
    });
    return {
      risky: hits.length > 0,
      zones: hits,
      reason: hits.length ? ('涉及' + hits.map(function (h) { return h.label; }).join('、') + '高负荷风险') : ''
    };
  }

  function suggestInjurySafeSwap(ex, activeZones, allExercises, preferredEquip, excludeKeys) {
    if (!ex) return null;
    var zones = Array.isArray(activeZones) ? activeZones : [];
    var list = Array.isArray(allExercises) ? allExercises : [];
    var map = {};
    list.forEach(function (item) { if (item && item.key) map[item.key] = item; });
    var exSet = {};
    (excludeKeys || []).forEach(function (k) { if (k) exSet[k] = true; });

    function toSwapResult(cand) {
      var img = cand.img !== undefined ? cand.img : ('img/' + (cand.imageKey || cand.key) + '.webp');
      return {
        key: cand.key,
        name: cand.name || '安全替代',
        muscle: cand.muscle || ex.muscle || '',
        group: cand.group || ex.group || '',
        sets: toNum(ex.sets, toNum(cand.sets, 3)),
        reps: cand.reps || ex.reps || '8-12',
        rest: toNum(cand.rest, toNum(ex.rest, 90)),
        tip: cand.tip || '',
        mistake: cand.mistake || '',
        fix: cand.fix || '',
        img: img,
        demo: img ? 'https://lihua2779.github.io/fit-plan/' + img : ''
      };
    }

    var preferredKeys = [];
    zones.forEach(function (zk) {
      var z = INJURY_ZONES[zk];
      if (z && z.safeSwaps && ex.group && Array.isArray(z.safeSwaps[ex.group])) {
        z.safeSwaps[ex.group].forEach(function (k) {
          if (preferredKeys.indexOf(k) === -1) preferredKeys.push(k);
        });
      }
    });

    for (var pass = 0; pass < 2; pass++) {
      for (var i = 0; i < preferredKeys.length; i++) {
        var cand = map[preferredKeys[i]];
        if (!cand || cand.key === ex.key) continue;
        if (pass === 0 && exSet[cand.key]) continue;
        if (pass === 0 && preferredEquip && Array.isArray(cand.equipment) && cand.equipment.indexOf(preferredEquip) === -1) continue;
        if (!checkInjuryRisk(cand, zones).risky) return toSwapResult(cand);
      }
    }

    var fallback = suggestSwaps(ex, list, preferredEquip, excludeKeys);
    for (var f = 0; f < fallback.length; f++) {
      if (!checkInjuryRisk(fallback[f], zones).risky) return fallback[f];
    }
    var nonRiskAny = list.filter(function (item) {
      return item && item.key !== ex.key && item.group === ex.group && !checkInjuryRisk(item, zones).risky;
    });
    return nonRiskAny.length ? toSwapResult(nonRiskAny[0]) : null;
  }

  /** #3 离心节拍器预设 */
  var TEMPO_PRESETS = {
    off: { key: 'off', label: '关闭', phases: [] },
    '3-1-1': {
      key: '3-1-1',
      label: '3-1-1 增肌控速',
      phases: [
        { name: '离心下放', sec: 3, freq: 440 },
        { name: '底端停顿', sec: 1, freq: 587 },
        { name: '向心发力', sec: 1, freq: 784 }
      ]
    },
    '2-1-2': {
      key: '2-1-2',
      label: '2-1-2 稳定控制',
      phases: [
        { name: '离心下放', sec: 2, freq: 440 },
        { name: '底端停顿', sec: 1, freq: 587 },
        { name: '向心发力', sec: 2, freq: 784 }
      ]
    }
  };

  /** #4 杠铃挂片计算器（默认 20kg 标准杆，输出单边配重方案） */
  function calcBarbellPlates(targetKg, barKg, availablePlates) {
    var bar = Math.max(0, toNum(barKg, 20));
    var target = Math.max(0, toNum(targetKg, 0));
    var plates = Array.isArray(availablePlates) && availablePlates.length
      ? availablePlates.slice().sort(function (a, b) { return b - a; })
      : [25, 20, 15, 10, 5, 2.5, 1.25];

    if (target <= bar) {
      return {
        barKg: bar,
        targetKg: round(target, 2),
        perSideTargetKg: 0,
        perSideKg: 0,
        plates: [],
        flatPlates: [],
        achievedKg: round(bar, 2),
        remainderKg: 0,
        emptyBar: true
      };
    }

    var perSideTarget = (target - bar) / 2;
    var rem = perSideTarget;
    var packed = [];
    var flat = [];
    var packedPerSide = 0;

    plates.forEach(function (w) {
      if (w <= 0) return;
      var cnt = Math.floor((rem + 1e-6) / w);
      if (cnt > 0) {
        packed.push({ kg: w, count: cnt });
        for (var c = 0; c < cnt; c++) flat.push(w);
        packedPerSide += w * cnt;
        rem -= w * cnt;
      }
    });

    var achievedKg = round(bar + packedPerSide * 2, 2);
    return {
      barKg: bar,
      targetKg: round(target, 2),
      perSideTargetKg: round(perSideTarget, 2),
      perSideKg: round(packedPerSide, 2),
      plates: packed,
      flatPlates: flat,
      achievedKg: achievedKg,
      remainderKg: round(Math.max(0, target - achievedKg), 2),
      emptyBar: flat.length === 0
    };
  }

  /** #5 周期化减载周（Deload）状态与疲劳检测 */
  function evalDeloadStatus(sessions, deloadState, todayIso) {
    var today = todayIso || todayISO();
    var dState = deloadState && typeof deloadState === 'object' ? deloadState : { active: false, until: null, mode: 'volume' };
    var active = !!(dState.active && (!dState.until || today <= dState.until));
    var mode = dState.mode === 'weight' ? 'weight' : 'volume';
    var daysLeft = 0;
    if (active && dState.until) {
      var tDate = parseISO(today);
      var uDate = parseISO(dState.until);
      if (tDate && uDate) daysLeft = Math.max(0, Math.round((uDate.getTime() - tDate.getTime()) / 86400000) + 1);
    }

    var list = Array.isArray(sessions) ? sessions : [];
    var todayDate = parseISO(today) || new Date();
    var cut28 = isoDate(addDays(todayDate, -28));
    var cut14 = isoDate(addDays(todayDate, -14));

    var weekCounts = {};
    var recentSessions28d = 0;
    var recentFailSets = 0;

    list.forEach(function (s) {
      if (!s || !s.date) return;
      var d = parseISO(s.date);
      if (!d) return;
      var wk = isoDate(startOfWeek(d));
      weekCounts[wk] = (weekCounts[wk] || 0) + 1;
      if (s.date >= cut28 && s.date <= today) recentSessions28d++;
      if (s.date >= cut14 && s.date <= today && Array.isArray(s.sets)) {
        s.sets.forEach(function (ex) {
          (ex && Array.isArray(ex.records) ? ex.records : []).forEach(function (r) {
            if (r && r.rir === 'fail') recentFailSets++;
          });
        });
      }
    });

    var consecutiveWeeks = 0;
    var curWeekStart = startOfWeek(todayDate);
    // 本周若还没练够 2 次，可从上周开始向前回溯连续周数
    var startOffset = (weekCounts[isoDate(curWeekStart)] || 0) >= 2 ? 0 : 1;
    for (var w = startOffset; w < 12; w++) {
      var key = isoDate(addDays(curWeekStart, -w * 7));
      if ((weekCounts[key] || 0) >= 2) consecutiveWeeks++;
      else break;
    }

    var reasons = [];
    if (consecutiveWeeks >= 4) reasons.push('已连续高频率训练 ' + consecutiveWeeks + ' 周');
    if (recentFailSets >= 4) reasons.push('近 14 天内累计 ' + recentFailSets + ' 组力竭');
    if (recentSessions28d >= 14) reasons.push('近 28 天已完成 ' + recentSessions28d + ' 次训练');

    var recommendDeload = !active && reasons.length > 0;
    return {
      active: active,
      mode: mode,
      until: dState.until || null,
      daysLeft: daysLeft,
      consecutiveWeeks: consecutiveWeeks,
      recentFailSets: recentFailSets,
      recentSessions28d: recentSessions28d,
      recommendDeload: recommendDeload,
      reason: reasons.length ? (reasons.join('，') + '，建议安排 7 天减载恢复以防平台或过度疲劳。') : ''
    };
  }

  /** #6 体重 7 日移动平均线 */
  function calcWeightMovingAvg(weights, windowDays) {
    var win = Math.max(2, Math.round(toNum(windowDays, 7)));
    var list = (Array.isArray(weights) ? weights : []).filter(function (w) {
      return w && parseISO(w.date) && isFinite(toNum(w.kg, NaN));
    }).slice().sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
    });
    if (!list.length) return [];

    return list.map(function (item) {
      var curD = parseISO(item.date);
      var cutD = addDays(curD, -(win - 1));
      var sum = 0;
      var cnt = 0;
      list.forEach(function (other) {
        var od = parseISO(other.date);
        if (od >= cutD && od <= curD) {
          sum += toNum(other.kg, 0);
          cnt++;
        }
      });
      return {
        date: item.date,
        kg: round(toNum(item.kg, 0), 1),
        avgKg: round(sum / (cnt || 1), 2)
      };
    });
  }

  /** #6 自适应真实 TDEE 反推引擎（基于体重变化趋势与热量平衡公式） */
  function calcAdaptiveTdee(weights, basePlan, opts) {
    if (!basePlan) return { ready: false, reason: '请先生成营养计划。' };
    var formulaTdee = toNum(basePlan.formulaTdee || basePlan.tdee, 0);
    var sorted = (Array.isArray(weights) ? weights : []).filter(function (w) {
      return w && parseISO(w.date) && isFinite(toNum(w.kg, NaN));
    }).slice().sort(function (a, b) {
      return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
    });

    if (sorted.length < 4) {
      return {
        ready: false,
        count: sorted.length,
        spanDays: 0,
        formulaTdee: formulaTdee,
        reason: '还需更多称重记录：至少需要 4 条、跨度 ≥ 14 天的体重数据（当前 ' + sorted.length + ' 条）。'
      };
    }

    var latestDate = parseISO(sorted[sorted.length - 1].date);
    var cutDate = addDays(latestDate, -42);
    var recent = sorted.filter(function (w) { return parseISO(w.date) >= cutDate; });
    if (recent.length < 4) recent = sorted.slice(-14);

    var firstDate = parseISO(recent[0].date);
    var lastDate = parseISO(recent[recent.length - 1].date);
    var totalSpanDays = Math.round((lastDate.getTime() - firstDate.getTime()) / 86400000);
    if (totalSpanDays < 14) {
      return {
        ready: false,
        count: recent.length,
        spanDays: totalSpanDays,
        formulaTdee: formulaTdee,
        reason: '最近体重记录跨度为 ' + totalSpanDays + ' 天，跨度达到 14 天后即可解锁真实 TDEE 反推。'
      };
    }

    var sliceSize = Math.max(2, Math.floor(recent.length / 3));
    var early = recent.slice(0, sliceSize);
    var late = recent.slice(recent.length - sliceSize);

    function meanKg(arr) {
      var s = 0;
      arr.forEach(function (x) { s += toNum(x.kg, 0); });
      return s / arr.length;
    }
    function midMs(arr) {
      var s = 0;
      arr.forEach(function (x) { s += parseISO(x.date).getTime(); });
      return s / arr.length;
    }

    var earlyKg = meanKg(early);
    var lateKg = meanKg(late);
    var midSpanDays = Math.max(7, (midMs(late) - midMs(early)) / 86400000);
    var dailyDeltaKg = (lateKg - earlyKg) / midSpanDays;
    var weeklyChangeKg = round(dailyDeltaKg * 7, 2);

    var bankAvgAdjust = 0;
    var bankEntries = opts && opts.calorieBank && Array.isArray(opts.calorieBank.entries)
      ? opts.calorieBank.entries : [];
    var minIso = recent[0].date;
    var maxIso = recent[recent.length - 1].date;
    if (bankEntries.length) {
      var sumAdj = 0;
      bankEntries.forEach(function (e) {
        if (e && e.date >= minIso && e.date <= maxIso && (e.type === 'overeat' || e.type === 'spend' || e.type === 'save')) {
          sumAdj += toNum(e.deltaKcal, 0);
        }
      });
      bankAvgAdjust = sumAdj / Math.max(14, totalSpanDays);
    }

    var formulaPlan = calcNutrition(basePlan.profile, basePlan.adjust);
    var formulaTdee = formulaPlan.tdee;
    var formulaTarget = formulaPlan.target;

    var baseAvgTarget = formulaTarget;
    var appliedCfg = opts && opts.appliedTdee;
    if (appliedCfg && toNum(appliedCfg.appliedKcal, 0) > 0 && appliedCfg.appliedAt) {
      var appliedTarget = calcNutrition(basePlan.profile, basePlan.adjust, { overrideTdee: appliedCfg.appliedKcal }).target;
      var apAt = String(appliedCfg.appliedAt);
      if (apAt <= minIso) {
        baseAvgTarget = appliedTarget;
      } else if (apAt < maxIso) {
        var apDate = parseISO(apAt);
        var beforeDays = apDate ? clamp(Math.round((apDate.getTime() - firstDate.getTime()) / 86400000), 0, totalSpanDays) : totalSpanDays;
        var afterDays = Math.max(0, totalSpanDays - beforeDays);
        baseAvgTarget = (formulaTarget * beforeDays + appliedTarget * afterDays) / Math.max(1, totalSpanDays);
      }
    }

    var avgIntake = baseAvgTarget + bankAvgAdjust;
    var rawEst = avgIntake - dailyDeltaKg * 7700;
    var minBound = Math.max(basePlan.bmr || 1000, formulaTdee - 700);
    var maxBound = formulaTdee + 700;
    var estimatedTdee = round(clamp(rawEst, minBound, maxBound), 0);
    var diffKcal = estimatedTdee - formulaTdee;

    var calibratedPlan = calcNutrition(basePlan.profile, basePlan.adjust, { overrideTdee: estimatedTdee });
    var confidence = recent.length >= 10 && totalSpanDays >= 21 ? 'high' : (recent.length >= 6 ? 'medium' : 'low');

    return {
      ready: true,
      count: recent.length,
      spanDays: totalSpanDays,
      earlyAvgKg: round(earlyKg, 1),
      lateAvgKg: round(lateKg, 1),
      weeklyChangeKg: weeklyChangeKg,
      formulaTdee: formulaTdee,
      estimatedTdee: estimatedTdee,
      diffKcal: diffKcal,
      suggestedTarget: calibratedPlan.target,
      confidence: confidence,
      confidenceLabel: confidence === 'high' ? '高置信度' : (confidence === 'medium' ? '中置信度' : '初步估算')
    };
  }

  /** #7 残余营养素凑单器（1–2 种食材组合逼近今日宏量缺口） */
  function solveMacroPuzzle(gap, foods) {
    gap = gap || {};
    var needP = Math.max(0, toNum(gap.protein, 0));
    var needC = Math.max(0, toNum(gap.carbs, 0));
    var needF = Math.max(0, toNum(gap.fat, 0));
    var maxKcal = Math.max(0, toNum(gap.maxKcal, 0));
    if (!needP && !needC && !needF && !maxKcal) return [];
    if (!maxKcal) maxKcal = needP * 4 + needC * 4 + needF * 9 + 80;

    var list = Array.isArray(foods) ? foods : [];
    var units = [];
    list.forEach(function (food) {
      if (!food || !isFinite(toNum(food.kcal, NaN)) || toNum(food.kcal, 0) <= 0) return;
      var p = Math.max(0, toNum(food.protein, 0));
      var c = Math.max(0, toNum(food.carbs, 0));
      var f = Math.max(0, toNum(food.fat, 0));
      var k = Math.max(1, toNum(food.kcal, 0));
      var grams = toNum(food.grams, NaN);
      var stepGrams = null;
      var factor = 1;
      var unitLabel = food.portion || '1 份';

      if (isFinite(grams) && grams > 0) {
        if (grams === 250) { stepGrams = 125; factor = 0.5; unitLabel = '125ml'; }
        else if (grams === 30) { stepGrams = 30; factor = 1; unitLabel = '30g(1勺)'; }
        else { stepGrams = 50; factor = 50 / grams; unitLabel = '50g'; }
      }

      var sp = p * factor;
      var sc = c * factor;
      var sf = f * factor;
      var sk = k * factor;
      if (sk > maxKcal * 1.15) return;

      var relevance = (needP > 0 ? sp / Math.max(10, needP) * 2 : 0) +
        (needC > 0 ? sc / Math.max(15, needC) : 0) +
        (needF > 0 ? sf / Math.max(8, needF) : 0) +
        (food.custom ? 0.5 : 0);

      units.push({
        id: food.id || food.name,
        name: food.name,
        stepGrams: stepGrams,
        unitLabel: unitLabel,
        kcal: sk,
        protein: sp,
        carbs: sc,
        fat: sf,
        relevance: relevance
      });
    });

    units.sort(function (a, b) { return b.relevance - a.relevance; });
    var pool = units.slice(0, 16);
    var candidates = [];

    function scoreCombo(items) {
      var tp = 0, tc = 0, tf = 0, tk = 0;
      items.forEach(function (it) {
        tp += it.u.protein * it.mult;
        tc += it.u.carbs * it.mult;
        tf += it.u.fat * it.mult;
        tk += it.u.kcal * it.mult;
      });
      var errP = needP > 0 ? Math.abs(tp - needP) * 2.4 : tp * 0.4;
      var errC = needC > 0 ? Math.abs(tc - needC) * 1.1 : Math.max(0, tc - 15) * 0.5;
      var errF = needF > 0 ? Math.abs(tf - needF) * 2.0 : Math.max(0, tf - 8) * 1.2;
      var overKcal = Math.max(0, tk - maxKcal);
      var underKcal = Math.max(0, maxKcal * 0.55 - tk) * 0.08;
      var err = errP + errC + errF + overKcal * 0.45 + underKcal;

      var normDenom = Math.max(25, needP * 2.4 + needC * 1.1 + needF * 2.0);
      var matchPct = clamp(round(100 - (err / normDenom) * 100, 0), 35, 99);
      return {
        items: items.map(function (it) {
          var amt = it.u.stepGrams
            ? (round(it.u.stepGrams * it.mult, 0) + (it.u.unitLabel.indexOf('ml') !== -1 ? 'ml' : 'g'))
            : (it.mult + ' × ' + it.u.unitLabel);
          return {
            name: it.u.name,
            amountText: amt,
            kcal: round(it.u.kcal * it.mult, 0),
            protein: round(it.u.protein * it.mult, 1),
            carbs: round(it.u.carbs * it.mult, 1),
            fat: round(it.u.fat * it.mult, 1)
          };
        }),
        totals: {
          kcal: round(tk, 0),
          protein: round(tp, 1),
          carbs: round(tc, 1),
          fat: round(tf, 1)
        },
        matchPct: matchPct,
        err: err,
        keySig: items.map(function (it) { return it.u.id; }).sort().join('+')
      };
    }

    for (var i = 0; i < pool.length; i++) {
      for (var m1 = 1; m1 <= 3; m1++) {
        if (pool[i].kcal * m1 <= maxKcal * 1.2) {
          candidates.push(scoreCombo([{ u: pool[i], mult: m1 }]));
        }
      }
      for (var j = i + 1; j < pool.length; j++) {
        for (var a = 1; a <= 3; a++) {
          for (var b = 1; b <= 3; b++) {
            if (pool[i].kcal * a + pool[j].kcal * b <= maxKcal * 1.2) {
              candidates.push(scoreCombo([{ u: pool[i], mult: a }, { u: pool[j], mult: b }]));
            }
          }
        }
      }
    }

    candidates.sort(function (x, y) { return x.err - y.err; });
    var out = [];
    var seen = {};
    for (var k = 0; k < candidates.length && out.length < 3; k++) {
      if (seen[candidates[k].keySig]) continue;
      seen[candidates[k].keySig] = true;
      out.push(candidates[k]);
    }
    return out;
  }

  /** 今日已吃餐食汇总（与周热量银行严格分离，仅累计正常三餐/加餐并对比今日目标计算剩余与真实超标） */
  function calcMealLogSummary(mealLogs, todayNut, todayIso) {
    var today = todayIso || todayISO();
    var map = mealLogs && typeof mealLogs === 'object' ? mealLogs : {};
    var rawList = Array.isArray(map[today]) ? map[today] : [];
    var sumKcal = 0, sumP = 0, sumC = 0, sumF = 0;
    rawList.forEach(function (m) {
      if (!m || typeof m !== 'object') return;
      sumKcal += Math.max(0, toNum(m.kcal, 0));
      sumP += Math.max(0, toNum(m.protein, 0));
      sumC += Math.max(0, toNum(m.carbs, 0));
      sumF += Math.max(0, toNum(m.fat, 0));
    });
    var eaten = {
      kcal: round(sumKcal, 0),
      protein: round(sumP, 1),
      carbs: round(sumC, 1),
      fat: round(sumF, 1)
    };
    var tKcal = todayNut ? Math.max(0, toNum(todayNut.target, 0)) : 0;
    var tP = todayNut ? Math.max(0, toNum(todayNut.protein, 0)) : 0;
    var tC = todayNut ? Math.max(0, toNum(todayNut.carbs, 0)) : 0;
    var tF = todayNut ? Math.max(0, toNum(todayNut.fat, 0)) : 0;
    return {
      date: today,
      entries: rawList,
      eaten: eaten,
      target: { kcal: round(tKcal, 0), protein: round(tP, 0), carbs: round(tC, 0), fat: round(tF, 0) },
      remain: {
        kcal: tKcal > 0 ? Math.max(0, round(tKcal - eaten.kcal, 0)) : 0,
        protein: tP > 0 ? Math.max(0, round(tP - eaten.protein, 1)) : 0,
        carbs: tC > 0 ? Math.max(0, round(tC - eaten.carbs, 1)) : 0,
        fat: tF > 0 ? Math.max(0, round(tF - eaten.fat, 1)) : 0
      },
      overeatKcal: tKcal > 0 ? Math.max(0, round(eaten.kcal - tKcal, 0)) : 0,
      kcalPct: tKcal > 0 ? pct(eaten.kcal, tKcal) : 0
    };
  }

  /** #8 解析 AI 回复中的 ```fitdaily-action``` 结构化行动卡片（白名单校验） */
  var ALLOWED_AI_ACTIONS = {
    log_meal: 1,
    swap_exercise: 1,
    add_calorie_bank: 1,
    toggle_carb_cycle: 1,
    set_deload: 1,
    set_injuries: 1,
    log_weight: 1
  };

  function sanitizeAiAction(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var type = String(raw.type || '').trim();
    if (!ALLOWED_AI_ACTIONS[type]) return null;

    if (type === 'log_meal') {
      var mealKcal = Math.round(clamp(toNum(raw.kcal, 0), 0, 4000));
      var mp = round(clamp(toNum(raw.protein, 0), 0, 300), 1);
      var mc = round(clamp(toNum(raw.carbs, 0), 0, 600), 1);
      var mf = round(clamp(toNum(raw.fat, 0), 0, 250), 1);
      if (!mealKcal) mealKcal = Math.round(mp * 4 + mc * 4 + mf * 9);
      if (mealKcal < 10) return null;
      var mName = String(raw.name || raw.note || '今日餐食').trim().slice(0, 36) || '今日餐食';
      var mDate = (typeof raw.date === 'string' && parseISO(raw.date)) ? raw.date : todayISO();
      return {
        type: type,
        name: mName,
        kcal: mealKcal,
        protein: mp,
        carbs: mc,
        fat: mf,
        date: mDate,
        summary: '记入今日已吃：' + mName + '（' + mealKcal + ' kcal · 蛋白 ' + mp + 'g / 碳水 ' + mc + 'g / 脂肪 ' + mf + 'g）'
      };
    }

    if (type === 'swap_exercise') {
      var slot = String(raw.slot || '').trim();
      var name = String(raw.name || '').trim();
      if (!/^\d+-\d+$/.test(slot) || !name) return null;
      return {
        type: type,
        slot: slot,
        name: name.slice(0, 32),
        sets: clamp(Math.round(toNum(raw.sets, 3)), 1, 10),
        reps: String(raw.reps || '8-12').slice(0, 16),
        rest: clamp(Math.round(toNum(raw.rest, 90)), 30, 300),
        muscle: String(raw.muscle || '').slice(0, 24),
        tip: String(raw.tip || '').slice(0, 80),
        summary: '替换训练动作 [' + slot + '] → ' + name.slice(0, 32)
      };
    }

    if (type === 'add_calorie_bank') {
      var entryType = raw.entryType === 'save' ? 'save' : 'overeat';
      var kcal = Math.round(clamp(toNum(raw.kcal, 0), 50, 4000));
      if (!kcal) return null;
      var note = String(raw.note || (entryType === 'save' ? 'AI 建议预存' : 'AI 识餐记入')).slice(0, 32);
      return {
        type: type,
        entryType: entryType,
        kcal: kcal,
        note: note,
        summary: (entryType === 'save' ? '热量银行预存 ' : '热量银行记入超标 +') + kcal + ' kcal（' + note + '）'
      };
    }

    if (type === 'toggle_carb_cycle') {
      var enabled = raw.enabled !== false;
      var highPct = Math.round(clamp(toNum(raw.highPct, 12), 5, 25));
      return {
        type: type,
        enabled: enabled,
        highPct: highPct,
        summary: enabled ? ('开启自动碳水循环（训练日 +' + highPct + '%）') : '关闭自动碳水循环'
      };
    }

    if (type === 'set_deload') {
      var active = raw.active !== false;
      var mode = raw.mode === 'weight' ? 'weight' : 'volume';
      var days = Math.round(clamp(toNum(raw.days, 7), 3, 14));
      return {
        type: type,
        active: active,
        mode: mode,
        days: days,
        summary: active ? ('开启 ' + days + ' 天减载周（' + (mode === 'weight' ? '降重 70%' : '减组数 60%') + '）') : '关闭减载周'
      };
    }

    if (type === 'set_injuries') {
      var zones = Array.isArray(raw.zones) ? raw.zones.filter(function (z) { return !!INJURY_ZONES[z]; }) : [];
      var labels = zones.map(function (z) { return INJURY_ZONES[z].label; });
      return {
        type: type,
        zones: zones,
        summary: zones.length ? ('开启伤病护盾：' + labels.join('、')) : '清除伤病护盾部位'
      };
    }

    if (type === 'log_weight') {
      var kg = round(toNum(raw.kg, NaN), 1);
      if (!isFinite(kg) || kg < 20 || kg > 250) return null;
      var bf = toNum(raw.bodyFat, NaN);
      var bodyFat = (isFinite(bf) && bf >= 3 && bf <= 60) ? round(bf, 1) : null;
      var date = (typeof raw.date === 'string' && parseISO(raw.date)) ? raw.date : todayISO();
      return {
        type: type,
        kg: kg,
        bodyFat: bodyFat,
        date: date,
        summary: '记录体重 ' + date + '：' + kg + ' kg' + (bodyFat !== null ? (' · 体脂 ' + bodyFat + '%') : '')
      };
    }
    return null;
  }

  function parseAiActions(mdText) {
    var text = String(mdText == null ? '' : mdText);
    var actions = [];
    var hasPendingAction = false;

    function collectFromJson(jsonStr) {
      try {
        var parsed = JSON.parse(String(jsonStr || '').trim());
        var list = Array.isArray(parsed) ? parsed : [parsed];
        var found = [];
        list.forEach(function (item) {
          var act = sanitizeAiAction(item);
          if (act) found.push(act);
        });
        if (found.length) {
          found.forEach(function (act) { actions.push(act); });
          return true;
        }
      } catch (e) { /* 忽略格式错误的 JSON 块 */ }
      return false;
    }

    var cleanText = text.replace(/^[ \t]*```fitdaily-action[ \t]*\r?\n?([\s\S]*?)```[ \t]*$/gim, function (_, body) {
      collectFromJson(body);
      return '';
    });
    // 若模型误用 ```json 围栏包裹 FitDaily 白名单行动 JSON，一并提取为行动卡片（普通 JSON 代码块保持原样）
    cleanText = cleanText.replace(/^[ \t]*```json[ \t]*\r?\n?([\s\S]*?)```[ \t]*$/gim, function (full, body) {
      return collectFromJson(body) ? '' : full;
    });
    // 流式输出中或被截断时剥离未闭合的 fitdaily-action 代码块，避免原始代码漏进聊天气泡
    cleanText = cleanText.replace(/^[ \t]*```fitdaily(?:-action)?[\s\S]*$/im, function () {
      hasPendingAction = true;
      return '';
    });
    cleanText = cleanText.replace(/\n{3,}/g, '\n\n').trim();

    return { cleanText: cleanText, actions: actions, hasPendingAction: hasPendingAction };
  }

  /** 安全轻量 Markdown 转 HTML（先整体 HTML 转义，杜绝 XSS；支持表格、代码块、引用、分隔线与列表） */
  function renderSafeMarkdown(md) {
    var safe = escapeHtml(String(md == null ? '' : md)).replace(/\r\n?/g, '\n');
    if (!safe) return '';

    var codeBlocks = [];
    safe = safe.replace(/^[ \t]*```([a-z0-9_-]*)[ \t]*\n([\s\S]*?)^[ \t]*```[ \t]*$/gim, function (_, lang, code) {
      var idx = codeBlocks.length;
      var trimmedCode = String(code || '').replace(/\n$/, '');
      codeBlocks.push('<pre class="ai-pre"><code>' + trimmedCode + '</code></pre>');
      return '\n\x00FPCODE_' + idx + '\x00\n';
    });

    function formatInline(line) {
      var inlineCodes = [];
      var s = String(line || '').replace(/`([^`\n]+)`/g, function (_, code) {
        var idx = inlineCodes.length;
        inlineCodes.push('<code>' + code + '</code>');
        return '\x01FPIC_' + idx + '\x01';
      });
      s = s
        .replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong><em>$1</em></strong>')
        .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
        .replace(/\*([^\s*\n](?:[^*\n]*[^\s*\n])?)\*/g, '<em>$1</em>')
        .replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
      return s.replace(/\x01FPIC_(\d+)\x01/g, function (_, n) {
        return inlineCodes[Number(n)] || '';
      });
    }

    function isPipeRow(line) {
      return !!line && (line.match(/\|/g) || []).length >= 2;
    }

    function isTableDelim(line) {
      return /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(line);
    }

    function splitTableCells(line) {
      var raw = line.replace(/^\|/, '').replace(/\|$/, '');
      return raw.split('|').map(function (c) { return c.trim(); });
    }

    var lines = safe.split('\n');
    var out = [];
    var listTag = '';

    function closeList() {
      if (listTag) {
        out.push('</' + listTag + '>');
        listTag = '';
      }
    }

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) {
        closeList();
        continue;
      }

      var cbMatch = /^\x00FPCODE_(\d+)\x00$/.exec(line);
      if (cbMatch) {
        closeList();
        out.push(codeBlocks[Number(cbMatch[1])] || '');
        continue;
      }

      // GFM 表格（表头行 + 分隔行 + 数据行）
      if (isPipeRow(line)) {
        var delimIdx = -1;
        if (i + 1 < lines.length && isTableDelim(lines[i + 1].trim())) {
          delimIdx = i + 1;
        } else if (i + 2 < lines.length && !lines[i + 1].trim() && isTableDelim(lines[i + 2].trim())) {
          delimIdx = i + 2;
        }
        if (delimIdx !== -1) {
          closeList();
          var headers = splitTableCells(line);
          var bodyRows = [];
          var r = delimIdx + 1;
          while (r < lines.length) {
            var rLine = lines[r].trim();
            if (!rLine || !isPipeRow(rLine)) break;
            bodyRows.push(splitTableCells(rLine));
            r++;
          }
          var thead = '<thead><tr>' + headers.map(function (h) {
            return '<th>' + formatInline(h) + '</th>';
          }).join('') + '</tr></thead>';
          var tbody = bodyRows.length
            ? ('<tbody>' + bodyRows.map(function (cells) {
                var tds = headers.map(function (_, ci) {
                  return '<td>' + formatInline(cells[ci] || '') + '</td>';
                }).join('');
                return '<tr>' + tds + '</tr>';
              }).join('') + '</tbody>')
            : '';
          out.push('<div class="ai-table-wrap"><table class="ai-table">' + thead + tbody + '</table></div>');
          i = r - 1;
          continue;
        }
      }

      if (/^(?:---+|___+|\*\*\*+)$/.test(line)) {
        closeList();
        out.push('<hr class="ai-hr" />');
        continue;
      }

      var hMatch = /^#{1,6}\s+(.+)$/.exec(line);
      if (hMatch) {
        closeList();
        out.push('<h4>' + formatInline(hMatch[1]) + '</h4>');
        continue;
      }

      if (/^&gt;(?:\s|$)/.test(line)) {
        closeList();
        var qLines = [];
        while (i < lines.length && /^&gt;(?:\s|$)/.test(lines[i].trim())) {
          qLines.push(formatInline(lines[i].trim().replace(/^&gt;\s?/, '')));
          i++;
        }
        i--;
        out.push('<blockquote class="ai-quote">' + qLines.join('<br>') + '</blockquote>');
        continue;
      }

      var ulMatch = /^(?:[-*•])\s+(.+)$/.exec(line);
      if (ulMatch) {
        if (listTag !== 'ul') { closeList(); out.push('<ul>'); listTag = 'ul'; }
        out.push('<li>' + formatInline(ulMatch[1]) + '</li>');
        continue;
      }

      var olMatch = /^\d+\.\s+(.+)$/.exec(line);
      if (olMatch) {
        if (listTag !== 'ol') { closeList(); out.push('<ol>'); listTag = 'ol'; }
        out.push('<li>' + formatInline(olMatch[1]) + '</li>');
        continue;
      }

      closeList();
      out.push('<p>' + formatInline(line) + '</p>');
    }
    closeList();
    return out.join('');
  }

  var core = {
    version: '1.6.0',
    ACTIVITY: ACTIVITY,
    GOALS: GOALS,
    EXPERIENCE: EXPERIENCE,
    EQUIPMENT: EQUIPMENT,
    DIET_PREF: DIET_PREF,
    DEFAULT_WEEKDAYS: DEFAULT_WEEKDAYS,
    WEEKDAY_NAMES: WEEKDAY_NAMES,

    toNum: toNum,
    clamp: clamp,
    round: round,
    roundTo: roundTo,
    pct: pct,
    inRange: inRange,
    escapeHtml: escapeHtml,
    formatMacros: formatMacros,

    normalizeProfile: normalizeProfile,
    calcBmr: calcBmr,
    calcTdee: calcTdee,
    calcNutrition: calcNutrition,
    macroCheck: macroCheck,

    kgToJin: kgToJin,
    jinToKg: jinToKg,
    cmToFtIn: cmToFtIn,
    ftInToCm: ftInToCm,
    displayWeight: displayWeight,
    displayHeight: displayHeight,

    pad: pad,
    isoDate: isoDate,
    parseISO: parseISO,
    todayISO: todayISO,
    addDays: addDays,
    isoWeekday: isoWeekday,
    startOfWeek: startOfWeek,
    monthMatrix: monthMatrix,
    streakDays: streakDays,
    fmtDateCN: fmtDateCN,
    fmtMonthCN: fmtMonthCN,

    sessionVolume: sessionVolume,
    parseReps: parseReps,
    metForExercise: metForExercise,
    estimateCalories: estimateCalories,
    MET_BY_GROUP: MET_BY_GROUP,
    MET_BY_KEY: MET_BY_KEY,

    toCsv: toCsv,
    buildIcs: buildIcs,
    icsEscape: icsEscape,
    icsFold: icsFold,
    icsStamp: icsStamp,

    sessionTonnage: sessionTonnage,
    lastExerciseLog: lastExerciseLog,
    WARMUP_KEYS: WARMUP_KEYS,
    isWarmupCompound: isWarmupCompound,
    calcWarmupSets: calcWarmupSets,
    EQUIP_LABELS: EQUIP_LABELS,
    exerciseEquipType: exerciseEquipType,
    exercisePattern: exercisePattern,
    suggestSwaps: suggestSwaps,
    buildExpressDay: buildExpressDay,
    calcCarbCycle: calcCarbCycle,
    calcCalorieBank: calcCalorieBank,
    MUSCLE_RECOVERY_HOURS: MUSCLE_RECOVERY_HOURS,
    MUSCLE_GROUP_NAMES: MUSCLE_GROUP_NAMES,
    calcMuscleRecovery: calcMuscleRecovery,
    evalAchievements: evalAchievements,
    buildAiContext: buildAiContext,
    renderSafeMarkdown: renderSafeMarkdown,
    parseRepsRange: parseRepsRange,
    calcProgressionAdvice: calcProgressionAdvice,
    INJURY_ZONES: INJURY_ZONES,
    checkInjuryRisk: checkInjuryRisk,
    suggestInjurySafeSwap: suggestInjurySafeSwap,
    TEMPO_PRESETS: TEMPO_PRESETS,
    calcBarbellPlates: calcBarbellPlates,
    evalDeloadStatus: evalDeloadStatus,
    calcWeightMovingAvg: calcWeightMovingAvg,
    calcAdaptiveTdee: calcAdaptiveTdee,
    solveMacroPuzzle: solveMacroPuzzle,
    calcMealLogSummary: calcMealLogSummary,
    parseAiActions: parseAiActions,
    PRE_WARMUP_LIBRARY: PRE_WARMUP_LIBRARY,
    buildPreWarmup: buildPreWarmup
  };

  FP.core = core;
  if (typeof module === 'object' && module.exports) module.exports = core;
})(typeof window !== 'undefined' ? window : globalThis);