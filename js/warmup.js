/*!
 * warmup.js — 练前动态热身矢量动图库（纯 SVG + SMIL 循环动画）
 *
 * 设计规范：
 *   - 风格对齐现有 .webp 动作图：纯白画布 + 灰阶层次解剖人物 + 黑色短裤 + 鲜红目标肌群/关节高亮
 *   - viewBox="0 0 240 160"，纯内联属性，不使用 <defs>/url(#...)，不产生额外 CSS class
 *   - 严格 ES5 IIFE，零外部依赖，100% 离线可用
 */
(function (root) {
  'use strict';

  var FP = (root.FP = root.FP || {});

  var C = {
    bg: '#ffffff',
    floor: '#e5eaf0',
    wall: '#dce3ec',
    skinHi: '#eef2f6',
    skin: '#d7dde6',
    skinShade: '#b8c2cf',
    stroke: '#4e5866',
    hair: '#2a2f38',
    shorts: '#232730',
    red: '#d9412e',
    redHi: '#f07462',
    redDark: '#9e281b'
  };

  function xmlEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function wrapSvg(label, body) {
    return '<svg class="pre-warmup-svg" viewBox="0 0 240 160" role="img" aria-label="' +
      xmlEsc(label || '热身动作演示') + '" xmlns="http://www.w3.org/2000/svg">' +
      '<rect width="240" height="160" rx="12" fill="' + C.bg + '"/>' +
      body +
      '</svg>';
  }

  function floorShadow(cx, cy, rx, ry) {
    return '<ellipse cx="' + cx + '" cy="' + (cy || 144) + '" rx="' + (rx || 44) + '" ry="' + (ry || 6) + '" fill="' + C.floor + '"/>';
  }

  function matBase(x, y, w) {
    return '<rect x="' + (x || 34) + '" y="' + (y || 138) + '" width="' + (w || 172) + '" height="6" rx="3" fill="' + C.floor + '" stroke="' + C.wall + '" stroke-width="1"/>';
  }

  function headFront(cx, cy) {
    return '<circle cx="' + cx + '" cy="' + cy + '" r="10.5" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.5"/>' +
      '<path d="M' + (cx - 10) + ',' + (cy - 2) + ' C' + (cx - 9) + ',' + (cy - 12) + ' ' + (cx + 9) + ',' + (cy - 12) + ' ' + (cx + 10) + ',' + (cy - 2) +
      ' C' + (cx + 7) + ',' + (cy - 6) + ' ' + (cx - 7) + ',' + (cy - 6) + ' ' + (cx - 10) + ',' + (cy - 2) + ' Z" fill="' + C.hair + '"/>';
  }

  function headSide(cx, cy, faceRight) {
    var dir = faceRight === false ? -1 : 1;
    return '<circle cx="' + cx + '" cy="' + cy + '" r="9.5" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.5"/>' +
      '<path d="M' + (cx - 9 * dir) + ',' + (cy + 1) + ' C' + (cx - 10 * dir) + ',' + (cy - 10) + ' ' + (cx + 7 * dir) + ',' + (cy - 11) + ' ' + (cx + 8 * dir) + ',' + (cy - 3) +
      ' C' + (cx + 2 * dir) + ',' + (cy - 5) + ' ' + (cx - 4 * dir) + ',' + (cy - 2) + ' ' + (cx - 9 * dir) + ',' + (cy + 1) + ' Z" fill="' + C.hair + '"/>';
  }

  function standingLegs(cx, hipY) {
    return '<path d="M' + (cx - 14) + ',' + hipY + ' L' + (cx + 14) + ',' + hipY + ' L' + (cx + 16) + ',' + (hipY + 20) +
      ' L' + (cx + 3) + ',' + (hipY + 20) + ' L' + cx + ',' + (hipY + 12) + ' L' + (cx - 3) + ',' + (hipY + 20) +
      ' L' + (cx - 16) + ',' + (hipY + 20) + ' Z" fill="' + C.shorts + '"/>' +
      '<path d="M' + (cx - 14) + ',' + (hipY + 20) + ' L' + (cx - 5) + ',' + (hipY + 20) + ' L' + (cx - 7) + ',139 L' + (cx - 15) + ',139 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
      '<path d="M' + (cx + 5) + ',' + (hipY + 20) + ' L' + (cx + 14) + ',' + (hipY + 20) + ' L' + (cx + 15) + ',139 L' + (cx + 7) + ',139 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
      '<ellipse cx="' + (cx - 12) + '" cy="141" rx="7" ry="3.2" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
      '<ellipse cx="' + (cx + 12) + '" cy="141" rx="7" ry="3.2" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>';
  }

  function torsoFront(cx, shY, hipY, highlightMode) {
    var chestRed = highlightMode === 'chest';
    var coreRed = highlightMode === 'core';
    var shoulderRed = highlightMode === 'shoulders';
    var body =
      '<path d="M' + (cx - 19) + ',' + shY + ' L' + (cx + 19) + ',' + shY + ' L' + (cx + 14) + ',' + hipY +
      ' L' + (cx - 14) + ',' + hipY + ' Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.5"/>' +
      '<path d="M' + (cx - 17) + ',' + (shY + 2) + ' Q' + cx + ',' + (shY + 12) + ' ' + (cx + 17) + ',' + (shY + 2) +
      ' L' + (cx + 15) + ',' + (shY + 17) + ' Q' + cx + ',' + (shY + 21) + ' ' + (cx - 15) + ',' + (shY + 17) + ' Z" ' +
      'fill="' + (chestRed ? C.red : C.skinHi) + '" stroke="' + (chestRed ? C.redDark : C.skinShade) + '" stroke-width="1.1"/>';
    if (chestRed) {
      body += '<line x1="' + cx + '" y1="' + (shY + 4) + '" x2="' + cx + '" y2="' + (shY + 18) + '" stroke="' + C.redDark + '" stroke-width="1.2"/>' +
        '<path d="M' + (cx - 12) + ',' + (shY + 9) + ' Q' + (cx - 6) + ',' + (shY + 12) + ' ' + (cx - 2) + ',' + (shY + 11) + '" fill="none" stroke="' + C.redHi + '" stroke-width="1.2"/>' +
        '<path d="M' + (cx + 12) + ',' + (shY + 9) + ' Q' + (cx + 6) + ',' + (shY + 12) + ' ' + (cx + 2) + ',' + (shY + 11) + '" fill="none" stroke="' + C.redHi + '" stroke-width="1.2"/>';
    }
    if (coreRed) {
      body += '<rect x="' + (cx - 9) + '" y="' + (shY + 18) + '" width="18" height="' + (hipY - shY - 21) + '" rx="5" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1.1"/>' +
        '<line x1="' + cx + '" y1="' + (shY + 19) + '" x2="' + cx + '" y2="' + (hipY - 4) + '" stroke="' + C.redDark + '" stroke-width="1.1"/>';
    } else {
      body += '<line x1="' + cx + '" y1="' + (shY + 19) + '" x2="' + cx + '" y2="' + (hipY - 4) + '" stroke="' + C.skinShade + '" stroke-width="1"/>' +
        '<line x1="' + (cx - 7) + '" y1="' + (shY + 24) + '" x2="' + (cx + 7) + '" y2="' + (shY + 24) + '" stroke="' + C.skinShade + '" stroke-width="0.9"/>' +
        '<line x1="' + (cx - 6) + '" y1="' + (shY + 31) + '" x2="' + (cx + 6) + '" y2="' + (shY + 31) + '" stroke="' + C.skinShade + '" stroke-width="0.9"/>';
    }
    if (shoulderRed) {
      body += '<ellipse cx="' + (cx - 19) + '" cy="' + (shY + 3) + '" rx="7" ry="6" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1.1"/>' +
        '<ellipse cx="' + (cx + 19) + '" cy="' + (shY + 3) + '" rx="7" ry="6" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1.1"/>' +
        '<circle cx="' + (cx - 20) + '" cy="' + (shY + 2) + '" r="2.5" fill="' + C.redHi + '" opacity="0.75"/>' +
        '<circle cx="' + (cx + 20) + '" cy="' + (shY + 2) + '" r="2.5" fill="' + C.redHi + '" opacity="0.75"/>';
    }
    return body;
  }

  var SVGS = {
    arm_circles: function () {
      var body = floorShadow(120, 144, 42, 6) +
        '<circle cx="62" cy="54" r="24" fill="none" stroke="' + C.red + '" stroke-width="1.8" stroke-dasharray="4 4" opacity="0.68"/>' +
        '<circle cx="178" cy="54" r="24" fill="none" stroke="' + C.red + '" stroke-width="1.8" stroke-dasharray="4 4" opacity="0.68"/>' +
        standingLegs(120, 92) +
        headFront(120, 29) +
        torsoFront(120, 48, 92, 'shoulders') +
        '<g transform="translate(101,51)">' +
          '<g>' +
            '<animateTransform attributeName="transform" type="rotate" from="0 0 0" to="360 0 0" dur="2.1s" repeatCount="indefinite"/>' +
            '<rect x="-42" y="-4" width="42" height="8" rx="4" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
            '<circle cx="-43" cy="0" r="4.2" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
            '<ellipse cx="-8" cy="0" rx="8" ry="4.6" fill="' + C.red + '" opacity="0.88"/>' +
          '</g>' +
        '</g>' +
        '<g transform="translate(139,51)">' +
          '<g>' +
            '<animateTransform attributeName="transform" type="rotate" from="0 0 0" to="-360 0 0" dur="2.1s" repeatCount="indefinite"/>' +
            '<rect x="0" y="-4" width="42" height="8" rx="4" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
            '<circle cx="43" cy="0" r="4.2" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
            '<ellipse cx="8" cy="0" rx="8" ry="4.6" fill="' + C.red + '" opacity="0.88"/>' +
          '</g>' +
        '</g>';
      return wrapSvg('大臂画圈绕肩热身动图', body);
    },

    chest_opener: function () {
      var body = floorShadow(120, 144, 44, 6) +
        '<path d="M58,56 Q120,38 182,56" fill="none" stroke="' + C.red + '" stroke-width="1.8" stroke-dasharray="4 3" opacity="0.72"/>' +
        standingLegs(120, 92) +
        headFront(120, 29) +
        torsoFront(120, 48, 92, 'chest') +
        '<g transform="translate(101,52)">' +
          '<g>' +
            '<animateTransform attributeName="transform" type="rotate" values="18 0 0; -48 0 0; 18 0 0" keyTimes="0;0.5;1" dur="2s" repeatCount="indefinite"/>' +
            '<rect x="-42" y="-4" width="42" height="8" rx="4" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
            '<circle cx="-43" cy="0" r="4.2" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
          '</g>' +
        '</g>' +
        '<g transform="translate(139,52)">' +
          '<g>' +
            '<animateTransform attributeName="transform" type="rotate" values="-18 0 0; 48 0 0; -18 0 0" keyTimes="0;0.5;1" dur="2s" repeatCount="indefinite"/>' +
            '<rect x="0" y="-4" width="42" height="8" rx="4" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
            '<circle cx="43" cy="0" r="4.2" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
          '</g>' +
        '</g>';
      return wrapSvg('动态扩胸夹背热身动图', body);
    },

    scapular_pushup: function () {
      var body = matBase(28, 136, 184) +
        '<path d="M126,64 L126,80" fill="none" stroke="' + C.red + '" stroke-width="2" stroke-dasharray="3 2" opacity="0.8"/>' +
        '<!-- 支撑双臂与双足固定 -->' +
        '<path d="M158,78 L166,136 L157,136 L149,80 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.5"/>' +
        '<ellipse cx="163" cy="136" rx="8" ry="3.2" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
        '<path d="M56,118 L48,135 L57,135 L64,120 Z" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
        '<!-- 上下沉肩胛的躯干 -->' +
        '<g>' +
          '<animateTransform attributeName="transform" type="translate" values="0,0; 0,8; 0,0" keyTimes="0;0.5;1" dur="2.2s" repeatCount="indefinite"/>' +
          '<path d="M60,104 L132,74 L148,79 L142,93 L64,116 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.5"/>' +
          '<path d="M88,92 L114,82 L111,98 L85,107 Z" fill="' + C.shorts + '"/>' +
          '<!-- 鲜红肩胛/前锯肌区域 -->' +
          '<ellipse cx="144" cy="79" rx="13" ry="7.5" transform="rotate(-14 144 79)" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1.1"/>' +
          '<ellipse cx="143" cy="77" rx="6" ry="3" transform="rotate(-14 143 77)" fill="' + C.redHi + '" opacity="0.7"/>' +
          headSide(168, 69, true) +
        '</g>';
      return wrapSvg('肩胛俯卧撑激活动图', body);
    },

    wall_slide: function () {
      var body = floorShadow(120, 144, 42, 6) +
        '<rect x="92" y="16" width="56" height="122" rx="8" fill="' + C.floor + '" opacity="0.55"/>' +
        '<path d="M74,50 L66,24 M166,50 L174,24" fill="none" stroke="' + C.red + '" stroke-width="1.8" stroke-dasharray="3 3" opacity="0.75"/>' +
        standingLegs(120, 92) +
        headFront(120, 30) +
        torsoFront(120, 49, 92, 'shoulders') +
        '<ellipse cx="120" cy="59" rx="14" ry="7" fill="' + C.red + '" opacity="0.35"/>' +
        '<!-- 左臂 W-Y 滑举 -->' +
        '<g>' +
          '<animateTransform attributeName="transform" type="translate" values="0,6; -4,-18; 0,6" keyTimes="0;0.5;1" dur="2.3s" repeatCount="indefinite"/>' +
          '<path d="M101,53 L78,56 L78,30" fill="none" stroke="' + C.stroke + '" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M101,53 L78,56 L78,30" fill="none" stroke="' + C.skin + '" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<circle cx="78" cy="29" r="3.8" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.2"/>' +
        '</g>' +
        '<!-- 右臂 W-Y 滑举 -->' +
        '<g>' +
          '<animateTransform attributeName="transform" type="translate" values="0,6; 4,-18; 0,6" keyTimes="0;0.5;1" dur="2.3s" repeatCount="indefinite"/>' +
          '<path d="M139,53 L162,56 L162,30" fill="none" stroke="' + C.stroke + '" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<path d="M139,53 L162,56 L162,30" fill="none" stroke="' + C.skin + '" stroke-width="5.2" stroke-linecap="round" stroke-linejoin="round"/>' +
          '<circle cx="162" cy="29" r="3.8" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.2"/>' +
        '</g>';
      return wrapSvg('站姿 W-Y 滑举动图', body);
    },

    cat_cow: function () {
      var body = matBase(32, 136, 176) +
        '<!-- 四足支撑固定手脚 -->' +
        '<path d="M150,82 L154,136 L146,136 L142,84 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.5"/>' +
        '<path d="M76,94 L76,136 L85,136 L86,96 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.5"/>' +
        '<path d="M76,130 L52,135 L52,138 L84,138 Z" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
        '<!-- 脊柱弓背(猫)与塌腰延展(牛)平滑插值 -->' +
        '<path stroke="' + C.stroke + '" stroke-width="1.6" fill="' + C.skin + '">' +
          '<animate attributeName="d" values="' +
            'M74,84 Q114,50 152,80 L150,96 Q114,68 78,98 Z;' +
            'M74,86 Q114,104 152,82 L150,98 Q114,118 78,100 Z;' +
            'M74,84 Q114,50 152,80 L150,96 Q114,68 78,98 Z" ' +
            'keyTimes="0;0.5;1" dur="3s" repeatCount="indefinite"/>' +
        '</path>' +
        '<!-- 鲜红胸椎/竖脊肌高亮带 -->' +
        '<path fill="none" stroke="' + C.red + '" stroke-width="7" stroke-linecap="round" opacity="0.9">' +
          '<animate attributeName="d" values="M84,82 Q114,56 144,80; M84,90 Q114,104 144,84; M84,82 Q114,56 144,80" keyTimes="0;0.5;1" dur="3s" repeatCount="indefinite"/>' +
        '</path>' +
        '<path d="M68,84 L86,82 L86,100 L68,100 Z" fill="' + C.shorts + '"/>' +
        '<g>' +
          '<animateTransform attributeName="transform" type="translate" values="0,8; 0,-6; 0,8" keyTimes="0;0.5;1" dur="3s" repeatCount="indefinite"/>' +
          headSide(165, 76, true) +
        '</g>';
      return wrapSvg('猫牛式胸椎伸展动图', body);
    },

    band_pull_apart: function () {
      var body = floorShadow(120, 144, 44, 6) +
        '<path d="M74,56 L48,56 M166,56 L192,56" fill="none" stroke="' + C.red + '" stroke-width="2" stroke-dasharray="3 3" opacity="0.78"/>' +
        standingLegs(120, 92) +
        headFront(120, 29) +
        '<!-- 背面肩背与菱形肌高亮 -->' +
        '<path d="M101,48 L139,48 L134,92 L106,92 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.5"/>' +
        '<path d="M106,52 L134,52 L127,76 L113,76 Z" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1.1"/>' +
        '<ellipse cx="102" cy="54" rx="7" ry="6" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1"/>' +
        '<ellipse cx="138" cy="54" rx="7" ry="6" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1"/>' +
        '<!-- 水平外展双臂 -->' +
        '<g transform="translate(101,54)">' +
          '<g>' +
            '<animateTransform attributeName="transform" type="rotate" values="55 0 0; -6 0 0; 55 0 0" keyTimes="0;0.5;1" dur="2s" repeatCount="indefinite"/>' +
            '<rect x="-42" y="-4" width="42" height="8" rx="4" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
            '<circle cx="-43" cy="0" r="4" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
          '</g>' +
        '</g>' +
        '<g transform="translate(139,54)">' +
          '<g>' +
            '<animateTransform attributeName="transform" type="rotate" values="-55 0 0; 6 0 0; -55 0 0" keyTimes="0;0.5;1" dur="2s" repeatCount="indefinite"/>' +
            '<rect x="0" y="-4" width="42" height="8" rx="4" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
            '<circle cx="43" cy="0" r="4" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
          '</g>' +
        '</g>';
      return wrapSvg('徒手水平外展夹背动图', body);
    },

    thoracic_rotation: function () {
      var body = floorShadow(120, 144, 42, 6) +
        '<ellipse cx="120" cy="64" rx="54" ry="12" fill="none" stroke="' + C.red + '" stroke-width="1.6" stroke-dasharray="4 4" opacity="0.65"/>' +
        standingLegs(120, 92) +
        '<g>' +
          '<animateTransform attributeName="transform" type="rotate" values="-16 120 88; 16 120 88; -16 120 88" keyTimes="0;0.5;1" dur="2.6s" repeatCount="indefinite"/>' +
          headFront(120, 29) +
          torsoFront(120, 48, 92, 'core') +
          '<path d="M104,52 L136,52 L132,70 L108,70 Z" fill="' + C.red + '" opacity="0.72"/>' +
          '<rect x="74" y="51" width="28" height="8" rx="4" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
          '<rect x="138" y="51" width="28" height="8" rx="4" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
          '<circle cx="72" cy="55" r="4" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.2"/>' +
          '<circle cx="168" cy="55" r="4" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.2"/>' +
        '</g>';
      return wrapSvg('站姿胸椎旋转热身动图', body);
    },

    elbow_wrist_flow: function () {
      var body = floorShadow(120, 144, 40, 6) +
        '<circle cx="80" cy="68" r="14" fill="none" stroke="' + C.red + '" stroke-width="1.6" stroke-dasharray="3 3" opacity="0.72"/>' +
        '<circle cx="160" cy="68" r="14" fill="none" stroke="' + C.red + '" stroke-width="1.6" stroke-dasharray="3 3" opacity="0.72"/>' +
        standingLegs(120, 92) +
        headFront(120, 29) +
        torsoFront(120, 48, 92, '') +
        '<!-- 固定上臂与肘关节红点 -->' +
        '<rect x="92" y="52" width="11" height="27" rx="5" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
        '<rect x="137" y="52" width="11" height="27" rx="5" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
        '<ellipse cx="97" cy="66" rx="5" ry="9" fill="' + C.red + '" opacity="0.82"/>' +
        '<ellipse cx="143" cy="66" rx="5" ry="9" fill="' + C.red + '" opacity="0.82"/>' +
        '<!-- 前臂画圈预热 -->' +
        '<g transform="translate(96,76)">' +
          '<g>' +
            '<animateTransform attributeName="transform" type="rotate" values="10 0 0; -115 0 0; 10 0 0" keyTimes="0;0.5;1" dur="2s" repeatCount="indefinite"/>' +
            '<rect x="-24" y="-4" width="24" height="8" rx="4" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
            '<circle cx="-25" cy="0" r="4.5" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1.2"/>' +
          '</g>' +
        '</g>' +
        '<g transform="translate(144,76)">' +
          '<g>' +
            '<animateTransform attributeName="transform" type="rotate" values="-10 0 0; 115 0 0; -10 0 0" keyTimes="0;0.5;1" dur="2s" repeatCount="indefinite"/>' +
            '<rect x="0" y="-4" width="24" height="8" rx="4" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
            '<circle cx="25" cy="0" r="4.5" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1.2"/>' +
          '</g>' +
        '</g>';
      return wrapSvg('肘腕关节绕环激活动图', body);
    },

    triceps_swing: function () {
      var body = floorShadow(120, 144, 42, 6) +
        '<path d="M90,26 Q72,44 82,76 M150,26 Q168,44 158,76" fill="none" stroke="' + C.red + '" stroke-width="1.7" stroke-dasharray="3 3" opacity="0.7"/>' +
        standingLegs(120, 92) +
        headFront(120, 29) +
        torsoFront(120, 48, 92, '') +
        '<!-- 上臂外侧三头肌高亮并做过顶交替伸展 -->' +
        '<g transform="translate(101,52)">' +
          '<g>' +
            '<animateTransform attributeName="transform" type="rotate" values="108 0 0; -48 0 0; 108 0 0" keyTimes="0;0.5;1" dur="2.2s" repeatCount="indefinite"/>' +
            '<rect x="-4" y="-40" width="8" height="40" rx="4" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
            '<ellipse cx="0" cy="-16" rx="4.6" ry="10" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1"/>' +
            '<circle cx="0" cy="-41" r="4" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.2"/>' +
          '</g>' +
        '</g>' +
        '<g transform="translate(139,52)">' +
          '<g>' +
            '<animateTransform attributeName="transform" type="rotate" values="-48 0 0; 108 0 0; -48 0 0" keyTimes="0;0.5;1" dur="2.2s" repeatCount="indefinite"/>' +
            '<rect x="-4" y="-40" width="8" height="40" rx="4" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
            '<ellipse cx="0" cy="-16" rx="4.6" ry="10" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1"/>' +
            '<circle cx="0" cy="-41" r="4" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.2"/>' +
          '</g>' +
        '</g>';
      return wrapSvg('过顶伸展与臂摆激活动图', body);
    },

    leg_swings: function () {
      var body = floorShadow(116, 144, 52, 6) +
        '<!-- 墙面参考线 -->' +
        '<rect x="172" y="18" width="8" height="122" rx="3" fill="' + C.wall + '"/>' +
        '<!-- 摆腿圆弧引导 -->' +
        '<path d="M72,130 Q116,148 160,126" fill="none" stroke="' + C.red + '" stroke-width="1.8" stroke-dasharray="4 3" opacity="0.72"/>' +
        '<!-- 支撑腿与扶墙躯干 -->' +
        '<path d="M110,88 L120,88 L120,140 L110,140 Z" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
        '<ellipse cx="117" cy="141" rx="8" ry="3.2" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
        '<path d="M107,46 L124,46 L122,88 L108,88 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.5"/>' +
        headSide(116, 30, true) +
        '<path d="M122,53 L172,56 L172,63 L122,60 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
        '<path d="M106,84 L125,84 L124,102 L106,102 Z" fill="' + C.shorts + '"/>' +
        '<!-- 动态摆动腿（股四头肌与腘绳肌高亮） -->' +
        '<g transform="translate(115,89)">' +
          '<g>' +
            '<animateTransform attributeName="transform" type="rotate" values="-42 0 0; 36 0 0; -42 0 0" keyTimes="0;0.5;1" dur="1.8s" repeatCount="indefinite"/>' +
            '<rect x="-5" y="0" width="11" height="51" rx="5" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
            '<ellipse cx="0" cy="16" rx="5.2" ry="12" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1"/>' +
            '<ellipse cx="2" cy="52" rx="7.5" ry="3.2" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
          '</g>' +
        '</g>';
      return wrapSvg('扶墙前后动态摆腿动图', body);
    },

    bodyweight_squat_warmup: function () {
      var body = floorShadow(120, 144, 44, 6) +
        '<path d="M88,40 L88,68" fill="none" stroke="' + C.red + '" stroke-width="1.8" stroke-dasharray="3 3" opacity="0.72"/>' +
        '<!-- 脚踝与双足固定 -->' +
        '<ellipse cx="104" cy="140" rx="8.5" ry="3.5" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
        '<ellipse cx="136" cy="140" rx="8.5" ry="3.5" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
        '<!-- 小腿轻微前倾 -->' +
        '<path d="M100,108 L108,108 L108,139 L100,139 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
        '<path d="M132,108 L140,108 L140,139 L132,139 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
        '<!-- 大腿与臀部动态下蹲（红色股四头肌） -->' +
        '<path stroke="' + C.stroke + '" stroke-width="1.4" fill="' + C.red + '">' +
          '<animate attributeName="d" values="' +
            'M103,86 L113,86 L110,111 L99,111 Z;' +
            'M96,108 L109,108 L109,122 L95,122 Z;' +
            'M103,86 L113,86 L110,111 L99,111 Z" keyTimes="0;0.5;1" dur="2.4s" repeatCount="indefinite"/>' +
        '</path>' +
        '<path stroke="' + C.stroke + '" stroke-width="1.4" fill="' + C.red + '">' +
          '<animate attributeName="d" values="' +
            'M127,86 L137,86 L141,111 L130,111 Z;' +
            'M131,108 L144,108 L145,122 L131,122 Z;' +
            'M127,86 L137,86 L141,111 L130,111 Z" keyTimes="0;0.5;1" dur="2.4s" repeatCount="indefinite"/>' +
        '</path>' +
        '<!-- 躯干与前伸平衡双臂随蹲下沉 -->' +
        '<g>' +
          '<animateTransform attributeName="transform" type="translate" values="0,0; 0,24; 0,0" keyTimes="0;0.5;1" dur="2.4s" repeatCount="indefinite"/>' +
          '<path d="M104,78 L136,78 L138,94 L102,94 Z" fill="' + C.shorts + '"/>' +
          torsoFront(120, 44, 82, '') +
          headFront(120, 26) +
          '<rect x="74" y="47" width="30" height="7" rx="3.5" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
          '<rect x="136" y="47" width="30" height="7" rx="3.5" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
        '</g>';
      return wrapSvg('徒手深蹲与踝背屈动图', body);
    },

    glute_bridge_warmup: function () {
      var body = matBase(26, 136, 188) +
        '<path d="M104,104 L104,76" fill="none" stroke="' + C.red + '" stroke-width="1.8" stroke-dasharray="3 3" opacity="0.75"/>' +
        '<!-- 头部与上背肩部贴垫 -->' +
        headSide(52, 124, true) +
        '<path d="M62,126 L88,124 L88,136 L62,136 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
        '<path d="M74,130 L122,131 L122,136 L74,136 Z" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.2"/>' +
        '<!-- 小腿支撑垫面 -->' +
        '<path d="M156,104 L168,104 L172,135 L161,135 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
        '<ellipse cx="170" cy="135" rx="9" ry="3.2" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
        '<!-- 骨盆与大腿起桥动画 -->' +
        '<path stroke="' + C.stroke + '" stroke-width="1.5" fill="' + C.skin + '">' +
          '<animate attributeName="d" values="' +
            'M84,124 L126,124 L160,102 L166,112 L126,136 L84,136 Z;' +
            'M84,124 L124,88 L160,96 L165,108 L124,104 L84,136 Z;' +
            'M84,124 L126,124 L160,102 L166,112 L126,136 L84,136 Z" keyTimes="0;0.5;1" dur="2.3s" repeatCount="indefinite"/>' +
        '</path>' +
        '<!-- 鲜红臀肌与大腿后侧高亮 -->' +
        '<ellipse cx="122" cy="112" rx="15" ry="9" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1.1">' +
          '<animate attributeName="cy" values="126;97;126" keyTimes="0;0.5;1" dur="2.3s" repeatCount="indefinite"/>' +
        '</ellipse>' +
        '<path d="M110,122 L128,122 L128,135 L110,135 Z" fill="' + C.shorts + '" opacity="0.85">' +
          '<animateTransform attributeName="transform" type="translate" values="0,0; 0,-28; 0,0" keyTimes="0;0.5;1" dur="2.3s" repeatCount="indefinite"/>' +
        '</path>';
      return wrapSvg('动态臀桥激活动图', body);
    },

    worlds_greatest_stretch: function () {
      var body = matBase(24, 136, 192) +
        '<path d="M138,82 Q158,48 148,26" fill="none" stroke="' + C.red + '" stroke-width="1.8" stroke-dasharray="3 3" opacity="0.72"/>' +
        '<!-- 后伸腿 -->' +
        '<path d="M50,128 L102,102 L106,112 L54,135 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
        '<ellipse cx="51" cy="133" rx="6" ry="3.5" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
        '<!-- 弓步前腿（红色股四与腘绳肌） -->' +
        '<path d="M104,102 L144,98 L148,136 L138,136 L135,109 L104,113 Z" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1.3"/>' +
        '<ellipse cx="146" cy="136" rx="8.5" ry="3.2" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
        '<!-- 撑地支撑臂 -->' +
        '<path d="M126,90 L122,135 L130,135 L134,90 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
        '<!-- 躯干与短裤 -->' +
        '<path d="M98,98 L136,78 L142,92 L104,110 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.5"/>' +
        '<path d="M96,98 L112,92 L114,110 L98,113 Z" fill="' + C.shorts + '"/>' +
        '<ellipse cx="125" cy="88" rx="10" ry="6" fill="' + C.red + '" opacity="0.88"/>' +
        headSide(152, 74, true) +
        '<!-- 旋转向天花板打开的手臂 -->' +
        '<g transform="translate(136,83)">' +
          '<g>' +
            '<animateTransform attributeName="transform" type="rotate" values="100 0 0; -20 0 0; 100 0 0" keyTimes="0;0.5;1" dur="2.6s" repeatCount="indefinite"/>' +
            '<rect x="-4" y="-44" width="8" height="44" rx="4" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
            '<circle cx="0" cy="-45" r="4" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1.2"/>' +
          '</g>' +
        '</g>';
      return wrapSvg('世界最伟大拉伸动态版动图', body);
    },

    calf_ankle_rock: function () {
      var body = floorShadow(120, 144, 42, 6) +
        '<path d="M84,126 L84,110 M156,126 L156,110" fill="none" stroke="' + C.red + '" stroke-width="1.8" stroke-dasharray="3 2" opacity="0.78"/>' +
        '<!-- 前脚掌贴地 -->' +
        '<ellipse cx="108" cy="141" rx="8" ry="3.2" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
        '<ellipse cx="132" cy="141" rx="8" ry="3.2" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
        '<!-- 整个人提踵上移并突出鲜红小腿肌群 -->' +
        '<g>' +
          '<animateTransform attributeName="transform" type="translate" values="0,0; 0,-12; 0,0" keyTimes="0;0.5;1" dur="1.7s" repeatCount="indefinite"/>' +
          standingLegs(120, 90) +
          '<ellipse cx="109" cy="126" rx="5.5" ry="11" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1.1"/>' +
          '<ellipse cx="131" cy="126" rx="5.5" ry="11" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1.1"/>' +
          '<ellipse cx="109" cy="123" rx="2.4" ry="5" fill="' + C.redHi + '" opacity="0.7"/>' +
          '<ellipse cx="131" cy="123" rx="2.4" ry="5" fill="' + C.redHi + '" opacity="0.7"/>' +
          torsoFront(120, 46, 90, '') +
          headFront(120, 27) +
          '<rect x="92" y="49" width="8" height="34" rx="4" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
          '<rect x="140" y="49" width="8" height="34" rx="4" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
        '</g>';
      return wrapSvg('动态提踵与踝关节屈伸动图', body);
    },

    dead_bug_warmup: function () {
      var body = matBase(24, 136, 192) +
        '<!-- 仰卧贴垫躯干与红色核心腹壁 -->' +
        headSide(54, 122, true) +
        '<path d="M64,120 L132,120 L132,135 L64,135 Z" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.5"/>' +
        '<rect x="86" y="119" width="32" height="14" rx="5" fill="' + C.red + '" stroke="' + C.redDark + '" stroke-width="1.1"/>' +
        '<rect x="92" y="121" width="20" height="4" rx="2" fill="' + C.redHi + '" opacity="0.65"/>' +
        '<path d="M118,119 L136,119 L136,136 L118,136 Z" fill="' + C.shorts + '"/>' +
        '<!-- 手臂向下后方伸展 -->' +
        '<g transform="translate(78,122)">' +
          '<g>' +
            '<animateTransform attributeName="transform" type="rotate" values="0 0 0; -62 0 0; 0 0 0" keyTimes="0;0.5;1" dur="2.4s" repeatCount="indefinite"/>' +
            '<rect x="-4" y="-38" width="7.5" height="38" rx="3.7" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
            '<circle cx="0" cy="-39" r="3.6" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.2"/>' +
          '</g>' +
        '</g>' +
        '<!-- 对侧腿伸展下放 -->' +
        '<g transform="translate(132,125)">' +
          '<g>' +
            '<animateTransform attributeName="transform" type="rotate" values="-72 0 0; -8 0 0; -72 0 0" keyTimes="0;0.5;1" dur="2.4s" repeatCount="indefinite"/>' +
            '<rect x="0" y="-5" width="46" height="9.5" rx="4.5" fill="' + C.skin + '" stroke="' + C.stroke + '" stroke-width="1.4"/>' +
            '<ellipse cx="47" cy="-1" rx="4" ry="7" fill="' + C.skinShade + '" stroke="' + C.stroke + '" stroke-width="1.3"/>' +
          '</g>' +
        '</g>' +
        '<path d="M40,94 Q56,82 72,90 M154,88 Q174,98 182,118" fill="none" stroke="' + C.red + '" stroke-width="1.6" stroke-dasharray="3 3" opacity="0.72"/>';
      return wrapSvg('死虫式核心预激活动图', body);
    }
  };

  function keys() {
    return Object.keys(SVGS);
  }

  function hasKey(key) {
    return !!(key && Object.prototype.hasOwnProperty.call(SVGS, key));
  }

  function renderWarmupSvg(key, altLabel) {
    if (hasKey(key)) return SVGS[key](altLabel);
    var fallback = floorShadow(120, 144, 42, 6) +
      standingLegs(120, 92) +
      headFront(120, 29) +
      torsoFront(120, 48, 92, 'shoulders') +
      '<circle cx="120" cy="64" r="30" fill="none" stroke="' + C.red + '" stroke-width="1.8" stroke-dasharray="4 4" opacity="0.7"/>';
    return wrapSvg(altLabel || '动态热身动作演示', fallback);
  }

  FP.warmup = {
    svg: renderWarmupSvg,
    hasKey: hasKey,
    keys: keys
  };
})(typeof window !== 'undefined' ? window : globalThis);
