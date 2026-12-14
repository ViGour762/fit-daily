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
   */
  function calcNutrition(profile, adjustPct) {
    var p = normalizeProfile(profile);
    var goal = GOALS[p.goal];
    var bmrInfo = calcBmr(p);
    // 全部用未取整的 BMR/TDEE 计算，最后再取整，避免多次取整累积误差（与上游结果一致）
    var rawTdee = bmrInfo.raw * ACTIVITY[p.activity].factor;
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

    var savedTotal = 0;
    var spentTotal = 0;
    var todayDirectKcal = 0;
    var amortizeTodayKcal = 0;
    var pendingOvereatKcal = 0;
    var tomorrowPerDay = 0;

    weekEntries.forEach(function (e) {
      var dKcal = toNum(e.deltaKcal, 0);
      if (e.type === 'save') {
        savedTotal += Math.abs(dKcal);
        if (e.date === today) todayDirectKcal -= Math.abs(dKcal);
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
          tomorrowPerDay += daysLeftAfter > 0 ? (dKcal / daysLeftAfter) : dKcal;
        }
      }
    });

    var savedCreditKcal = Math.max(0, round(savedTotal - spentTotal, 0));
    var rawTodayAdjust = round(todayDirectKcal + amortizeTodayKcal, 0);
    var floor = Math.max(basePlan.bmr, basePlan.profile && basePlan.profile.sex === 'female' ? 1200 : 1500);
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
      pendingOvereatKcal: round(pendingOvereatKcal, 0),
      tomorrowPerDay: round(tomorrowPerDay, 0),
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
    if (Array.isArray(program) && program.length) {
      var progSummary = program.map(function (d, idx) {
        var names = (d.exercises || []).map(function (ex) { return ex.name + '(' + ex.sets + 'x' + ex.reps + ')'; }).join('、');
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
    return lines.join('\n');
  }

  /** 安全轻量 Markdown 转 HTML（先整体 HTML 转义，杜绝 XSS） */
  function renderSafeMarkdown(md) {
    var safe = escapeHtml(String(md == null ? '' : md)).replace(/\r\n?/g, '\n');
    if (!safe) return '';
    function formatInline(line) {
      return line
        .replace(/`([^`\n]+)`/g, '<code>$1</code>')
        .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    }
    var lines = safe.split('\n');
    var out = [];
    var inList = false;
    lines.forEach(function (raw) {
      var line = raw.trim();
      if (!line) {
        if (inList) { out.push('</ul>'); inList = false; }
        return;
      }
      var hMatch = /^#{1,4}\s+(.+)$/.exec(line);
      if (hMatch) {
        if (inList) { out.push('</ul>'); inList = false; }
        out.push('<h4>' + formatInline(hMatch[1]) + '</h4>');
        return;
      }
      var liMatch = /^(?:[-*]|\d+\.)\s+(.+)$/.exec(line);
      if (liMatch) {
        if (!inList) { out.push('<ul>'); inList = true; }
        out.push('<li>' + formatInline(liMatch[1]) + '</li>');
        return;
      }
      if (inList) { out.push('</ul>'); inList = false; }
      out.push('<p>' + formatInline(line) + '</p>');
    });
    if (inList) out.push('</ul>');
    return out.join('');
  }

  var core = {
    version: '1.4.0',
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
    renderSafeMarkdown: renderSafeMarkdown
  };

  FP.core = core;
  if (typeof module === 'object' && module.exports) module.exports = core;
})(typeof window !== 'undefined' ? window : globalThis);