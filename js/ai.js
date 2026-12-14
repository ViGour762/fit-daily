/*!
 * ai.js — AI 私人教练问答抽屉（纯前端 BYOK，OpenAI 兼容接口 + SSE 流式输出）
 * API Key 独立保存在 localStorage['fitdaily-ai-key']，绝不写入 fitdaily-state，防止 JSON 备份泄露。
 */
(function (root) {
  'use strict';

  var FP = (root.FP = root.FP || {});
  var doc = root.document;

  var AI_KEY_STORAGE = 'fitdaily-ai-key';

  var PRESETS = {
    deepseek: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
    siliconflow: { baseUrl: 'https://api.siliconflow.cn/v1', model: 'Qwen/Qwen2.5-7B-Instruct' },
    openrouter: { baseUrl: 'https://openrouter.ai/api/v1', model: 'google/gemini-2.0-flash-001' }
  };

  var QUICK_BY_VIEW = {
    home: ['总结我这周的训练和体重进度', '今天练完后饮食怎么吃最合适？', '我的热量和蛋白质分配合理吗？'],
    training: ['卧推时肩前束不舒服，怎么调整或替换动作？', '今天状态很差只有20分钟怎么练最划算？', '结合我的肌群恢复情况今天该练什么？'],
    diet: ['中午聚餐多吃了500kcal，用热量银行怎么补救？', '没有厨房，今天餐单怎么换成便利店/食堂版？', '训练日和休息日碳水怎么分配更好？'],
    weight: ['最近两周体重变化不大，要调低热量吗？', '减脂期平台期怎么科学突破？', '如何区分水分波动和真实脂肪变化？'],
    achievements: ['帮我制定一个接下来4周的打卡小目标', '每周3练怎样排训练日更容易坚持？', '错过一次训练后怎么调整后续安排？'],
    settings: ['帮我检查一下现在的训练经验与目标匹配吗？', '如果只有哑铃没有健身房器械，怎么微调计划？', '体脂率估算和普通公式差距大吗？']
  };

  var S = {
    inited: false,
    streaming: false,
    abortCtrl: null,
    lastFocus: null,
    pendingImage: null,
    lastUndo: null
  };

  function $(id) { return doc ? doc.getElementById(id) : null; }
  function core() { return FP.core || {}; }
  function state() { return FP.state || {}; }

  function aiState() {
    var st = state();
    if (!st.ai || typeof st.ai !== 'object') {
      st.ai = { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', includeContext: true, history: [] };
    }
    if (!Array.isArray(st.ai.history)) st.ai.history = [];
    return st.ai;
  }

  function getApiKey() {
    try {
      return (root.localStorage && root.localStorage.getItem(AI_KEY_STORAGE)) || '';
    } catch (e) { return ''; }
  }

  function setApiKey(val) {
    try {
      if (!root.localStorage) return;
      var trimmed = String(val || '').trim();
      if (trimmed) root.localStorage.setItem(AI_KEY_STORAGE, trimmed);
      else root.localStorage.removeItem(AI_KEY_STORAGE);
    } catch (e) { /* 忽略 */ }
  }

  function isOnline() {
    if (!root.navigator || root.navigator.onLine === undefined) return true;
    return !!root.navigator.onLine;
  }

  function esc(v) {
    var c = core();
    if (c.escapeHtml) return c.escapeHtml(v);
    return String(v == null ? '' : v);
  }

  function renderMarkdown(text) {
    var c = core();
    if (c.renderSafeMarkdown) return c.renderSafeMarkdown(text);
    return '<p>' + esc(text) + '</p>';
  }

  function syncOfflineUi() {
    var off = !isOnline();
    var note = $('aiOfflineNote');
    var sendBtn = $('aiSendBtn');
    if (note) note.hidden = !off;
    if (sendBtn && !S.streaming) sendBtn.disabled = off;
  }

  function syncConfigInputs() {
    var cfg = aiState();
    var baseEl = $('aiBaseUrl');
    var modelEl = $('aiModel');
    var keyEl = $('aiApiKey');
    var ctxEl = $('aiContextToggle');
    if (baseEl) baseEl.value = cfg.baseUrl || PRESETS.deepseek.baseUrl;
    if (modelEl) modelEl.value = cfg.model || PRESETS.deepseek.model;
    if (keyEl) keyEl.value = getApiKey();
    if (ctxEl) ctxEl.checked = cfg.includeContext !== false;
  }

  function renderQuickPrompts() {
    var box = $('aiQuickPrompts');
    if (!box) return;
    var view = (state().ui && state().ui.view) || 'home';
    var list = QUICK_BY_VIEW[view] || QUICK_BY_VIEW.home;
    box.innerHTML = list.map(function (q) {
      return '<button type="button" class="chip ai-quick-btn" data-ai-prompt="' + esc(q) + '">' + esc(q) + '</button>';
    }).join('');
  }

  function renderImagePreview() {
    var box = $('aiImagePreview');
    if (!box) return;
    if (!S.pendingImage || !S.pendingImage.dataUrl) {
      box.hidden = true;
      box.innerHTML = '';
      return;
    }
    box.hidden = false;
    box.innerHTML =
      '<img class="ai-img-thumb" src="' + esc(S.pendingImage.dataUrl) + '" alt="待发送图片预览" />' +
      '<div class="ai-img-meta">' +
        '<div><b>' + esc(S.pendingImage.name || '已选图片') + '</b> · 发送后不存本地记录</div>' +
        '<div class="ai-img-modes">' +
          '<button type="button" class="btn btn-soft btn-sm" data-ai-vision="meal">🍱 识餐估热量</button>' +
          '<button type="button" class="btn btn-soft btn-sm" data-ai-vision="inbody">📄 识别体测单</button>' +
        '</div>' +
      '</div>' +
      '<button type="button" class="btn btn-ghost btn-sm" id="aiImageClearBtn" aria-label="移除图片">移除</button>';
  }

  function compressImageFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file || typeof root.FileReader !== 'function') {
        reject(new Error('当前浏览器不支持读取图片'));
        return;
      }
      var reader = new root.FileReader();
      reader.onload = function () {
        var rawUrl = reader.result;
        if (typeof root.Image !== 'function' || !doc || typeof doc.createElement !== 'function') {
          resolve(rawUrl);
          return;
        }
        var img = new root.Image();
        img.onload = function () {
          try {
            var maxSide = 1024;
            var w = img.width || maxSide;
            var h = img.height || maxSide;
            var scale = Math.min(1, maxSide / Math.max(w, h));
            var cw = Math.max(1, Math.round(w * scale));
            var ch = Math.max(1, Math.round(h * scale));
            var canvas = doc.createElement('canvas');
            canvas.width = cw;
            canvas.height = ch;
            var ctx = canvas.getContext && canvas.getContext('2d');
            if (!ctx) { resolve(rawUrl); return; }
            ctx.drawImage(img, 0, 0, cw, ch);
            resolve(canvas.toDataURL('image/jpeg', 0.82));
          } catch (e) {
            resolve(rawUrl);
          }
        };
        img.onerror = function () { resolve(rawUrl); };
        img.src = rawUrl;
      };
      reader.onerror = function () { reject(new Error('读取图片失败')); };
      reader.readAsDataURL(file);
    });
  }

  function msgIdOf(msg, msgIdx) {
    if (msg && msg.id) return String(msg.id);
    return 'idx-' + msgIdx;
  }

  function actionKey(msg, msgIdx, actIdx) { return msgIdOf(msg, msgIdx) + ':' + actIdx; }

  function renderActionCardsHtml(actions, msg, msgIdx) {
    if (!actions || !actions.length) return '';
    return actions.map(function (act, actIdx) {
      var key = actionKey(msg, msgIdx, actIdx);
      var applied = !!(msg && msg.applied && msg.applied[actIdx]);
      var canUndo = applied && S.lastUndo && S.lastUndo.key === key;
      return '<div class="ai-action-card glass-inset">' +
        '<div class="ai-action-head"><span>⚡ 可执行建议</span>' +
          '<div class="ai-action-btns">' +
            (applied
              ? '<span class="badge">✓ 已应用</span>' + (canUndo ? '<button type="button" class="btn btn-ghost btn-sm" data-ai-undo="' + esc(key) + '">撤销</button>' : '')
              : '<button type="button" class="btn btn-primary btn-sm" data-ai-apply="' + esc(msgIdx + ':' + actIdx) + '">确认应用</button>') +
          '</div>' +
        '</div>' +
        '<div class="ai-action-desc">' + esc(act.summary) + '</div>' +
      '</div>';
    }).join('');
  }

  function findLibraryExerciseByName(name) {
    if (!name || typeof FP.exerciseList !== 'function') return null;
    var norm = String(name).replace(/\s+/g, '').toLowerCase();
    var list = FP.exerciseList() || [];
    for (var i = 0; i < list.length; i++) {
      var ex = list[i];
      if (!ex || !ex.name) continue;
      if (String(ex.name).replace(/\s+/g, '').toLowerCase() === norm) return ex;
    }
    return null;
  }

  function applyAiAction(msgIdx, actIdx) {
    var c = core();
    var msg = aiState().history[msgIdx];
    if (!msg || typeof c.parseAiActions !== 'function') return;
    if (msg.applied && msg.applied[actIdx]) return;
    var parsed = c.parseAiActions(msg.content);
    var act = parsed.actions[actIdx];
    if (!act) return;

    var st = state();
    var snapshot = {
      overrides: JSON.parse(JSON.stringify(st.overrides || {})),
      mealLogs: JSON.parse(JSON.stringify(st.mealLogs || {})),
      calorieBank: JSON.parse(JSON.stringify(st.calorieBank || { entries: [] })),
      carbCycle: JSON.parse(JSON.stringify(st.carbCycle || { enabled: false, highPct: 12 })),
      deload: JSON.parse(JSON.stringify(st.deload || { active: false, until: null, mode: 'volume' })),
      injuries: (st.injuries || []).slice(),
      weights: JSON.parse(JSON.stringify(st.weights || []))
    };

    var extraToast = '';
    if (act.type === 'log_meal') {
      if (!st.mealLogs || typeof st.mealLogs !== 'object') st.mealLogs = {};
      if (!Array.isArray(st.mealLogs[act.date])) st.mealLogs[act.date] = [];
      st.mealLogs[act.date].push({
        id: 'ml-' + Date.now(),
        name: act.name,
        kcal: act.kcal,
        protein: act.protein,
        carbs: act.carbs,
        fat: act.fat,
        at: new Date().toISOString()
      });
      if (typeof c.calcMealLogSummary === 'function') {
        var todayNut = typeof FP.todayNutrition === 'function' ? FP.todayNutrition() : (typeof FP.plan === 'function' ? FP.plan() : null);
        var mSum = c.calcMealLogSummary(st.mealLogs, todayNut, act.date);
        if (mSum.overeatKcal > 0) {
          extraToast = '（今日已超标 +' + mSum.overeatKcal + ' kcal，可在饮食页转入热量银行摊销）';
        }
      }
    } else if (act.type === 'swap_exercise') {
      if (!st.overrides || typeof st.overrides !== 'object') st.overrides = {};
      var matchedEx = findLibraryExerciseByName(act.name);
      st.overrides[act.slot] = {
        key: (matchedEx && matchedEx.key) ? matchedEx.key : (act.slot + '-ai'),
        name: (matchedEx && matchedEx.name) ? matchedEx.name : act.name,
        sets: act.sets,
        reps: act.reps,
        rest: act.rest,
        muscle: act.muscle || (matchedEx && matchedEx.muscle) || '',
        tip: act.tip || (matchedEx && matchedEx.tip) || ''
      };
    } else if (act.type === 'add_calorie_bank') {
      if (!st.calorieBank || typeof st.calorieBank !== 'object') st.calorieBank = { entries: [] };
      if (!Array.isArray(st.calorieBank.entries)) st.calorieBank.entries = [];
      var today = c.todayISO();
      var weekStart = c.isoDate(c.startOfWeek(c.parseISO(today)));
      st.calorieBank.entries.push({
        id: 'ai-' + Date.now(),
        date: today,
        weekStart: weekStart,
        type: act.entryType,
        deltaKcal: act.entryType === 'save' ? -act.kcal : act.kcal,
        note: act.note
      });
    } else if (act.type === 'toggle_carb_cycle') {
      st.carbCycle = { enabled: !!act.enabled, highPct: act.highPct };
    } else if (act.type === 'set_deload') {
      var until = act.active && c.isoDate && c.addDays && c.parseISO
        ? c.isoDate(c.addDays(c.parseISO(c.todayISO()), Math.max(2, act.days - 1)))
        : null;
      st.deload = { active: !!act.active, until: until, mode: act.mode };
    } else if (act.type === 'set_injuries') {
      st.injuries = act.zones.slice();
    } else if (act.type === 'log_weight') {
      if (!Array.isArray(st.weights)) st.weights = [];
      var replaced = false;
      for (var i = 0; i < st.weights.length; i++) {
        if (st.weights[i] && st.weights[i].date === act.date) {
          st.weights[i].kg = act.kg;
          if (act.bodyFat !== null) st.weights[i].bodyFat = act.bodyFat;
          replaced = true;
          break;
        }
      }
      if (!replaced) st.weights.push({ date: act.date, kg: act.kg, bodyFat: act.bodyFat });
      st.weights.sort(function (a, b) { return a.date < b.date ? -1 : (a.date > b.date ? 1 : 0); });
    }

    var key = actionKey(msg, msgIdx, actIdx);
    if (!msg.applied || typeof msg.applied !== 'object') msg.applied = {};
    msg.applied[actIdx] = true;
    S.lastUndo = { key: key, msgIdx: msgIdx, msgId: msg.id || null, actIdx: actIdx, snapshot: snapshot };
    if (FP.invalidate) FP.invalidate();
    if (FP.save) FP.save(true);
    if (FP.renderAll) FP.renderAll();
    else renderMessages();
    if (FP.toast) FP.toast('已应用：' + act.summary + (extraToast || ''));
  }

  function undoLastAiAction(key) {
    if (!S.lastUndo || S.lastUndo.key !== key) return;
    var st = state();
    var snap = S.lastUndo.snapshot;
    st.overrides = snap.overrides;
    st.mealLogs = snap.mealLogs;
    st.calorieBank = snap.calorieBank;
    st.carbCycle = snap.carbCycle;
    st.deload = snap.deload;
    st.injuries = snap.injuries;
    st.weights = snap.weights;
    var hist = aiState().history || [];
    for (var i = 0; i < hist.length; i++) {
      var m = hist[i];
      if (!m) continue;
      if ((S.lastUndo.msgId && m.id === S.lastUndo.msgId) || (!S.lastUndo.msgId && i === S.lastUndo.msgIdx)) {
        if (m.applied) delete m.applied[S.lastUndo.actIdx];
        break;
      }
    }
    S.lastUndo = null;
    if (FP.invalidate) FP.invalidate();
    if (FP.save) FP.save(true);
    if (FP.renderAll) FP.renderAll();
    else renderMessages();
    if (FP.toast) FP.toast('已撤销上一条 AI 操作');
  }

  function renderMessages() {
    var box = $('aiMessages');
    if (!box) return;
    var hist = aiState().history;
    if (!hist.length) {
      box.innerHTML =
        '<div class="ai-empty">' +
          '<p>你好！我是你的 FitDaily AI 私人教练。填写你自己的 API Key 后即可开始对话。</p>' +
          '<p>支持动作调整、一键应用行动卡，以及上传餐盘/体测单图片识别（需视觉模型）。</p>' +
        '</div>';
      return;
    }
    var c = core();
    box.innerHTML = hist.map(function (msg, idx) {
      var isUser = msg.role === 'user';
      var body = '';
      var cardsHtml = '';
      if (isUser) {
        body = '<p>' + esc(msg.content) + '</p>';
      } else {
        var isStreamingThis = S.streaming && idx === hist.length - 1;
        var raw = msg.content || '思考中…';
        var parsed = (typeof c.parseAiActions === 'function')
          ? c.parseAiActions(raw)
          : { cleanText: raw, actions: [], hasPendingAction: false };
        var fallbackText = parsed.actions.length
          ? '已为你生成以下可执行调整：'
          : (parsed.hasPendingAction ? '思考中…' : raw);
        body = renderMarkdown(parsed.cleanText || fallbackText);
        if (isStreamingThis && parsed.hasPendingAction) {
          cardsHtml = '<div class="ai-action-loading">⚡ 正在生成可执行操作卡片…</div>';
        } else {
          cardsHtml = renderActionCardsHtml(parsed.actions, msg, idx);
        }
      }
      return '<div class="ai-msg ' + (isUser ? 'ai-msg-user' : 'ai-msg-assistant') + '">' +
        '<div class="ai-msg-role">' + (isUser ? '我' : 'AI 教练') + '</div>' +
        '<div class="ai-msg-body">' + body + cardsHtml + '</div>' +
      '</div>';
    }).join('');
    box.scrollTop = box.scrollHeight;
  }

  function render() {
    var overlay = $('aiOverlay');
    if (!overlay || overlay.hidden) return;
    syncOfflineUi();
    renderQuickPrompts();
    renderImagePreview();
    renderMessages();
  }

  function open(opts) {
    opts = opts || {};
    var overlay = $('aiOverlay');
    if (!overlay) return;
    S.lastFocus = (doc && doc.activeElement) ? doc.activeElement : null;
    syncConfigInputs();
    var cfgPanel = $('aiConfigPanel');
    if (cfgPanel) cfgPanel.hidden = !(opts.showConfig || !getApiKey());
    overlay.hidden = false;
    if (doc.body) doc.body.classList.add('no-scroll');
    render();
    var input = $('aiInput');
    if (input && input.focus) { try { input.focus(); } catch (e) { /* 忽略 */ } }
  }

  function close() {
    if (S.streaming) stopStream();
    var overlay = $('aiOverlay');
    if (overlay) overlay.hidden = true;
    if (doc && doc.body && !doc.querySelectorAll('.overlay:not([hidden])').length) {
      doc.body.classList.remove('no-scroll');
    }
    if (S.lastFocus && typeof S.lastFocus.focus === 'function') {
      try { S.lastFocus.focus(); } catch (e) { /* 忽略 */ }
      S.lastFocus = null;
    }
  }

  function setStreaming(on) {
    S.streaming = !!on;
    var sendBtn = $('aiSendBtn');
    var stopBtn = $('aiStopBtn');
    if (sendBtn) sendBtn.hidden = !!on;
    if (stopBtn) stopBtn.hidden = !on;
    syncOfflineUi();
  }

  function stopStream() {
    if (S.abortCtrl) {
      try { S.abortCtrl.abort(); } catch (e) { /* 忽略 */ }
      S.abortCtrl = null;
    }
    setStreaming(false);
    renderMessages();
  }

  function saveConfigFromUi() {
    var cfg = aiState();
    var baseEl = $('aiBaseUrl');
    var modelEl = $('aiModel');
    var keyEl = $('aiApiKey');
    var url = String((baseEl && baseEl.value) || PRESETS.deepseek.baseUrl).trim().replace(/\/+$/, '');
    var model = String((modelEl && modelEl.value) || PRESETS.deepseek.model).trim();
    cfg.baseUrl = url || PRESETS.deepseek.baseUrl;
    cfg.model = model || PRESETS.deepseek.model;
    if (keyEl) setApiKey(keyEl.value);
    if (FP.save) FP.save();
    if (FP.settings && FP.settings.render) FP.settings.render();
    var panel = $('aiConfigPanel');
    if (panel) panel.hidden = true;
    if (FP.toast) FP.toast('AI 配置已保存（Key 仅存于本机）');
  }

  function pushHistory(role, content) {
    var cfg = aiState();
    cfg.history.push({
      id: 'm-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      role: role,
      content: content
    });
    if (cfg.history.length > 20) cfg.history = cfg.history.slice(-20);
  }

  function sendPrompt(text) {
    var prompt = String(text || '').trim();
    if (!prompt && S.pendingImage && S.pendingImage.dataUrl) {
      prompt = '请分析这张图片并结合我的健身与饮食计划给出建议。';
    }
    if (!prompt || S.streaming) return;
    if (!isOnline()) {
      if (FP.toast) FP.toast('当前处于离线状态，无法连接 AI 接口', true);
      return;
    }
    var key = getApiKey();
    if (!key) {
      var panel = $('aiConfigPanel');
      if (panel) panel.hidden = false;
      if (FP.toast) FP.toast('请先填写你的 API Key', true);
      return;
    }
    if (typeof root.fetch !== 'function') {
      if (FP.toast) FP.toast('当前环境不支持 fetch 请求', true);
      return;
    }

    var cfg = aiState();
    var c = core();
    var plan = typeof FP.plan === 'function' ? FP.plan() : null;
    var prog = typeof FP.program === 'function' ? FP.program() : null;
    var todayNut = typeof FP.todayNutrition === 'function' ? FP.todayNutrition() : null;
    var sysPrompt = c.buildAiContext
      ? c.buildAiContext(state(), plan, prog, { includeContext: cfg.includeContext !== false, todayNutrition: todayNut })
      : '你是 FitDaily 的健身与饮食教练。';

    var prior = cfg.history.slice(-8).map(function (m) {
      return { role: m.role, content: m.content };
    });
    var imgToSend = S.pendingImage && S.pendingImage.dataUrl ? S.pendingImage : null;
    var userDisplayText = imgToSend ? ('[已附图：' + (imgToSend.name || '图片') + '] ' + prompt) : prompt;
    var apiUserContent = imgToSend
      ? [{ type: 'text', text: prompt }, { type: 'image_url', image_url: { url: imgToSend.dataUrl } }]
      : prompt;

    S.pendingImage = null;
    renderImagePreview();
    pushHistory('user', userDisplayText);
    pushHistory('assistant', '');
    renderMessages();

    var inputEl = $('aiInput');
    if (inputEl) inputEl.value = '';

    var endpoint = String(cfg.baseUrl || PRESETS.deepseek.baseUrl).replace(/\/+$/, '') + '/chat/completions';
    var messages = [{ role: 'system', content: sysPrompt }].concat(prior).concat([{ role: 'user', content: apiUserContent }]);
    var ctrl = typeof root.AbortController === 'function' ? new root.AbortController() : null;
    S.abortCtrl = ctrl;
    setStreaming(true);

    var fetchOpts = {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key
      },
      body: JSON.stringify({
        model: cfg.model || PRESETS.deepseek.model,
        messages: messages,
        stream: true,
        temperature: 0.7
      })
    };
    if (ctrl) fetchOpts.signal = ctrl.signal;

    var lastMsg = cfg.history[cfg.history.length - 1];

    root.fetch(endpoint, fetchOpts).then(function (res) {
      if (!res.ok) {
        return res.text().then(function (body) {
          throw new Error('HTTP ' + res.status + (body ? '：' + body.slice(0, 120) : ''));
        });
      }
      var contentType = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
      if (!res.body || typeof res.body.getReader !== 'function' || contentType.indexOf('application/json') !== -1) {
        return res.json().then(function (json) {
          var reply = json && json.choices && json.choices[0] && json.choices[0].message && json.choices[0].message.content;
          lastMsg.content = reply || '（未收到有效回复）';
          renderMessages();
        });
      }

      var reader = res.body.getReader();
      var decoder = typeof root.TextDecoder === 'function' ? new root.TextDecoder('utf-8') : null;
      var buffer = '';

      function pump() {
        return reader.read().then(function (chunk) {
          if (chunk.done) return;
          var textPart = decoder ? decoder.decode(chunk.value, { stream: true }) : String(chunk.value || '');
          buffer += textPart;
          var lines = buffer.split(/\r?\n/);
          buffer = lines.pop() || '';
          lines.forEach(function (line) {
            var trimmed = line.trim();
            if (!trimmed || trimmed.indexOf('data:') !== 0) return;
            var payload = trimmed.slice(5).trim();
            if (payload === '[DONE]') return;
            try {
              var obj = JSON.parse(payload);
              var delta = obj && obj.choices && obj.choices[0] && obj.choices[0].delta;
              if (delta && delta.content) {
                lastMsg.content += delta.content;
              }
            } catch (e) { /* 忽略半包 JSON */ }
          });
          renderMessages();
          return pump();
        });
      }
      return pump();
    }).catch(function (err) {
      if (err && err.name === 'AbortError') {
        if (!lastMsg.content) lastMsg.content = '（已停止生成）';
      } else {
        lastMsg.content = '请求失败：' + ((err && err.message) || '请检查 API Key、模型名称或网络跨域设置');
      }
      renderMessages();
    }).then(function () {
      S.abortCtrl = null;
      setStreaming(false);
      renderMessages();
      if (FP.save) FP.save();
    });
  }

  function init() {
    if (S.inited || !doc) return;
    S.inited = true;

    var openBtn = $('aiOpenBtn');
    if (openBtn) openBtn.addEventListener('click', function () { open(); });

    var closeBtn = $('aiCloseBtn');
    if (closeBtn) closeBtn.addEventListener('click', close);

    var overlay = $('aiOverlay');
    if (overlay) {
      overlay.addEventListener('click', function (e) {
        if (e.target === overlay) close();
      });
    }

    var cfgToggle = $('aiConfigToggleBtn');
    if (cfgToggle) {
      cfgToggle.addEventListener('click', function () {
        var panel = $('aiConfigPanel');
        if (panel) panel.hidden = !panel.hidden;
      });
    }

    var clearBtn = $('aiClearBtn');
    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        if (S.streaming) stopStream();
        aiState().history = [];
        S.lastUndo = null;
        if (FP.save) FP.save();
        renderMessages();
        if (FP.toast) FP.toast('已清空对话记录');
      });
    }

    var msgBox = $('aiMessages');
    if (msgBox) {
      msgBox.addEventListener('click', function (e) {
        var applyBtn = e.target && e.target.closest ? e.target.closest('[data-ai-apply]') : null;
        if (applyBtn) {
          var parts = String(applyBtn.getAttribute('data-ai-apply') || '').split(':');
          if (parts.length === 2) applyAiAction(Number(parts[0]), Number(parts[1]));
          return;
        }
        var undoBtn = e.target && e.target.closest ? e.target.closest('[data-ai-undo]') : null;
        if (undoBtn) {
          undoLastAiAction(undoBtn.getAttribute('data-ai-undo'));
        }
      });
    }

    var imgBtn = $('aiImageBtn');
    var imgInput = $('aiImageInput');
    if (imgBtn && imgInput) {
      imgBtn.addEventListener('click', function () {
        if (imgInput.click) imgInput.click();
      });
      imgInput.addEventListener('change', function () {
        var file = imgInput.files && imgInput.files[0];
        if (!file) return;
        compressImageFile(file).then(function (dataUrl) {
          S.pendingImage = { name: file.name || 'image.jpg', dataUrl: dataUrl };
          renderImagePreview();
          if (FP.toast) FP.toast('已选图片，可直接点「识餐估热量」或「识别体测单」发送');
        }, function (err) {
          if (FP.toast) FP.toast((err && err.message) || '图片读取失败', true);
        });
        imgInput.value = '';
      });
    }

    var imgPreview = $('aiImagePreview');
    if (imgPreview) {
      imgPreview.addEventListener('click', function (e) {
        var clr = e.target && e.target.closest ? e.target.closest('#aiImageClearBtn') : null;
        if (clr) {
          S.pendingImage = null;
          renderImagePreview();
          return;
        }
        var vis = e.target && e.target.closest ? e.target.closest('[data-ai-vision]') : null;
        if (vis) {
          var mode = vis.getAttribute('data-ai-vision');
          if (mode === 'meal') {
            sendPrompt('请识别图中的食物，估算份量、总热量与三大营养素（蛋白/碳水/脂肪），并在回答末尾附带一个 log_meal 卡片记入「今日已吃记录」（注意：正常三餐使用 type="log_meal"，不要用 add_calorie_bank）。');
          } else {
            sendPrompt('请识别图中的体测单数据（体重 kg 与体脂率 %），并在回答末尾附带一个 log_weight 卡片帮我录入体重记录。');
          }
        }
      });
    }

    var ctxToggle = $('aiContextToggle');
    if (ctxToggle) {
      ctxToggle.addEventListener('change', function () {
        aiState().includeContext = !!ctxToggle.checked;
        if (FP.save) FP.save();
      });
    }

    var cfgPanel = $('aiConfigPanel');
    if (cfgPanel) {
      cfgPanel.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('[data-ai-preset]') : null;
        if (!btn) return;
        var p = PRESETS[btn.getAttribute('data-ai-preset')];
        if (!p) return;
        var baseEl = $('aiBaseUrl');
        var modelEl = $('aiModel');
        if (baseEl) baseEl.value = p.baseUrl;
        if (modelEl) modelEl.value = p.model;
      });
    }

    var saveCfgBtn = $('aiSaveCfgBtn');
    if (saveCfgBtn) saveCfgBtn.addEventListener('click', saveConfigFromUi);

    var clearKeyBtn = $('aiClearKeyBtn');
    if (clearKeyBtn) {
      clearKeyBtn.addEventListener('click', function () {
        setApiKey('');
        var keyEl = $('aiApiKey');
        if (keyEl) keyEl.value = '';
        if (FP.settings && FP.settings.render) FP.settings.render();
        if (FP.toast) FP.toast('已清除本机 API Key');
      });
    }

    var quickBox = $('aiQuickPrompts');
    if (quickBox) {
      quickBox.addEventListener('click', function (e) {
        var btn = e.target && e.target.closest ? e.target.closest('[data-ai-prompt]') : null;
        if (!btn) return;
        sendPrompt(btn.getAttribute('data-ai-prompt'));
      });
    }

    var form = $('aiForm');
    if (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        var input = $('aiInput');
        sendPrompt(input ? input.value : '');
      });
    }

    var inputEl = $('aiInput');
    if (inputEl) {
      inputEl.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          sendPrompt(inputEl.value);
        }
      });
    }

    var stopBtn = $('aiStopBtn');
    if (stopBtn) stopBtn.addEventListener('click', stopStream);

    doc.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        var ov = $('aiOverlay');
        if (ov && !ov.hidden) close();
      }
    });

    if (root.addEventListener) {
      root.addEventListener('online', syncOfflineUi);
      root.addEventListener('offline', syncOfflineUi);
    }
  }

  FP.ai = {
    init: init,
    render: render,
    open: open,
    close: close
  };
})(typeof window !== 'undefined' ? window : globalThis);
