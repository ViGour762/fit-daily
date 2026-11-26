/*!
 * achievements.js — 年度成就墙模块
 * 依赖：core.js（FP.core）、app.js（FP.state）
 */
(function (root) {
  'use strict';

  var FP = (root.FP = root.FP || {});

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

  function escapeHtml(str) {
    if (FP.core && typeof FP.core.escapeHtml === 'function') return FP.core.escapeHtml(str);
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function render() {
    var doc = root.document;
    if (!doc) return;
    var grid = doc.getElementById('achievementGrid');
    if (!grid) return;

    var sessions = (FP.state && Array.isArray(FP.state.sessions)) ? FP.state.sessions : [];
    var year = new Date().getFullYear();
    var prefix = year + '-';
    var totalWorkouts = sessions.length;
    var yearWorkouts = sessions.filter(function (s) {
      return s && typeof s.date === 'string' && s.date.indexOf(prefix) === 0;
    }).length;

    var currentPercent = Math.min(100, Math.floor((yearWorkouts / ANNUAL_GOAL) * 100));

    var progressEl = doc.getElementById('achievementProgressText');
    if (progressEl) {
      progressEl.textContent = '当前 ' + year + ' 年度计划完成度：' + currentPercent + '%（本年已训练 ' +
        yearWorkouts + ' 次 / 目标 ' + ANNUAL_GOAL + ' 次' +
        (totalWorkouts > yearWorkouts ? ' · 累计 ' + totalWorkouts + ' 次' : '') + '）';
    }

    grid.innerHTML = BADGES.map(function (item) {
      var unlocked = currentPercent >= item.percent;
      var cls = 'achievement-item ' + (unlocked ? 'is-unlocked' : 'locked');
      return '<div class="' + cls + '">' +
        '<img src="' + escapeHtml(item.img) + '" alt="' + escapeHtml(item.name) + '" loading="lazy" decoding="async">' +
        '<div class="badge-name">' + escapeHtml(item.name) + '</div>' +
        '<div class="badge-desc">' + escapeHtml(unlocked ? '✅ 已解锁' : item.desc) + '</div>' +
        '</div>';
    }).join('');
  }

  FP.achievements = {
    init: function () {},
    render: render,
    ANNUAL_GOAL: ANNUAL_GOAL,
    BADGES: BADGES
  };
})(typeof window !== 'undefined' ? window : globalThis);
