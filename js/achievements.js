/*!
 * achievements.js — 年度成就墙与多维度里程碑模块
 * 依赖：core.js（FP.core）、app.js（FP.state / FP.plan / FP.save / FP.renderAll）
 */
(function (root) {
  'use strict';

  var FP = (root.FP = root.FP || {});
  var doc = root.document;

  var ANNUAL_GOAL = 156;

  var BADGES = [
    { percent: 1, img: 'img/fire-small.png', name: '初露锋芒', desc: '完成度达1%' },
    { percent: 3, img: 'img/fire-mid.png', name: '渐入佳境', desc: '完成度达3%' },
    { percent: 10, img: 'img/fire-big.png', name: '热情如火', desc: '完成度达10%' },
    { percent: 20, img: 'img/medal-1.png', name: '小有成就', desc: '完成度达20%' },
    { percent: 40, img: 'img/medal-2.png', name: '持之以恒', desc: '完成度达40%' },
    { percent: 60, img: 'img/medal-3.png', name: '过半壮举', desc: '完成度达60%' },
    { percent: 80, img: 'img/cup-bronze.png', name: '铜墙铁壁', desc: '完成度达80%' },
    { percent: 90, img: 'img/cup-silver.png', name: '白银斗士', desc: '完成度达90%' },
    { percent: 100, img: 'img/cup-gold.png', name: '年度王者', desc: '完成度达100%' }
  ];

  function esc(str) {
    if (FP.core && typeof FP.core.escapeHtml === 'function') return FP.core.escapeHtml(str);
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function render() {
    if (!doc) return;
    var grid = doc.getElementById('achievementGrid');
    if (!grid) return;

    var st = FP.state || {};
    var plan = typeof FP.plan === 'function' ? FP.plan() : null;
    var year = new Date().getFullYear();
    var res = (FP.core && typeof FP.core.evalAchievements === 'function')
      ? FP.core.evalAchievements(st, plan, year)
      : {
          year: year,
          yearWorkouts: 0,
          totalWorkouts: 0,
          autoGoal: ANNUAL_GOAL,
          customGoal: null,
          annualGoal: ANNUAL_GOAL,
          annualPercent: 0,
          milestones: []
        };

    var progressEl = doc.getElementById('achievementProgressText');
    if (progressEl) {
      progressEl.textContent = '当前 ' + res.year + ' 年度计划完成度：' + res.annualPercent + '%（本年已训练 ' +
        res.yearWorkouts + ' 次 / 目标 ' + res.annualGoal + ' 次' +
        (res.totalWorkouts > res.yearWorkouts ? ' · 累计 ' + res.totalWorkouts + ' 次' : '') + '）';
    }

    var ctrlEl = doc.getElementById('achievementControls');
    if (ctrlEl) {
      var modeLabel = res.customGoal
        ? ('自定义年度目标：' + res.customGoal + ' 次')
        : ('自动目标：每周 ' + ((st.profile && st.profile.days) || 3) + ' 练 × 52 周 = ' + res.autoGoal + ' 次');
      ctrlEl.innerHTML =
        '<div class="achievement-controls glass-inset">' +
          '<span class="achievement-goal-note">' + esc(modeLabel) + '</span>' +
          '<form class="achievement-goal-form" data-role="goalForm">' +
            '<input type="number" data-field="goal" min="12" max="365" step="1" value="' + esc(res.annualGoal) + '" aria-label="自定义年度训练目标次数" inputmode="numeric" />' +
            '<button type="submit" class="btn btn-soft btn-sm">设为目标</button>' +
            (res.customGoal ? '<button type="button" class="btn btn-ghost btn-sm" data-action="reset-goal">恢复自动目标</button>' : '') +
          '</form>' +
        '</div>';
    }

    grid.innerHTML = BADGES.map(function (item) {
      var unlocked = res.annualPercent >= item.percent;
      var cls = 'achievement-item ' + (unlocked ? 'is-unlocked' : 'locked');
      return '<div class="' + cls + '">' +
        '<img src="' + esc(item.img) + '" alt="' + esc(item.name) + '" loading="lazy" decoding="async">' +
        '<div class="badge-name">' + esc(item.name) + '</div>' +
        '<div class="badge-desc">' + esc(unlocked ? '✅ 已解锁' : item.desc) + '</div>' +
        '</div>';
    }).join('');

    var msEl = doc.getElementById('achievementMilestones');
    if (msEl) {
      msEl.innerHTML =
        '<div class="milestone-section">' +
          '<h3 class="panel-title">多维度里程碑</h3>' +
          '<div class="milestone-grid">' +
            (res.milestones || []).map(function (m) {
              var cls = 'milestone-item ' + (m.unlocked ? 'is-unlocked' : 'locked');
              return '<div class="' + cls + '">' +
                '<div class="milestone-ico" aria-hidden="true">' + esc(m.icon) + '</div>' +
                '<div class="badge-name">' + esc(m.name) + '</div>' +
                '<div class="badge-desc">' + esc(m.desc) + '</div>' +
                '<div class="milestone-prog">' + esc(m.unlocked ? '✅ ' + m.progressText : m.progressText) + '</div>' +
              '</div>';
            }).join('') +
          '</div>' +
        '</div>';
    }
  }

  function init() {
    if (!doc) return;
    var ctrlEl = doc.getElementById('achievementControls');
    if (!ctrlEl) return;
    ctrlEl.addEventListener('submit', function (e) {
      var form = e.target && e.target.closest ? e.target.closest('[data-role="goalForm"]') : null;
      if (!form) return;
      e.preventDefault();
      var input = form.querySelector('[data-field="goal"]');
      var val = FP.core && FP.core.toNum ? FP.core.toNum(input && input.value, NaN) : Number(input && input.value);
      if (!isFinite(val) || val < 12 || val > 365) {
        if (FP.toast) FP.toast('年度目标需在 12–365 次之间', true);
        return;
      }
      if (!FP.state.achievements || typeof FP.state.achievements !== 'object') FP.state.achievements = {};
      FP.state.achievements.customGoal = Math.round(val);
      if (FP.save) FP.save();
      if (FP.renderAll) FP.renderAll();
      else render();
      if (FP.toast) FP.toast('年度目标已设为 ' + FP.state.achievements.customGoal + ' 次');
    });
    ctrlEl.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-action="reset-goal"]') : null;
      if (!btn) return;
      if (!FP.state.achievements || typeof FP.state.achievements !== 'object') FP.state.achievements = {};
      FP.state.achievements.customGoal = null;
      if (FP.save) FP.save();
      if (FP.renderAll) FP.renderAll();
      else render();
      if (FP.toast) FP.toast('已恢复按每周训练天数自动计算目标');
    });
  }

  FP.achievements = {
    init: init,
    render: render,
    ANNUAL_GOAL: ANNUAL_GOAL,
    BADGES: BADGES
  };
})(typeof window !== 'undefined' ? window : globalThis);
