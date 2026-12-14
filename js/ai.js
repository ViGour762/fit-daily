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
    lastFocus: null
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

  function renderMessages() {
    var box = $('aiMessages');
    if (!box) return;
    var hist = aiState().history;
    if (!hist.length) {
      box.innerHTML =
        '<div class="ai-empty">' +
          '<p>你好！我是你的 FitDaily AI 私人教练。填写你自己的 API Key 后即可开始对话。</p>' +
          '<p>点击下方任意快捷问题，或输入你的训练/饮食困惑。</p>' +
        '</div>';
      return;
    }
    box.innerHTML = hist.map(function (msg) {
      var isUser = msg.role === 'user';
      var body = isUser ? ('<p>' + esc(msg.content) + '</p>') : renderMarkdown(msg.content || '思考中…');
      return '<div class="ai-msg ' + (isUser ? 'ai-msg-user' : 'ai-msg-assistant') + '">' +
        '<div class="ai-msg-role">' + (isUser ? '我' : 'AI 教练') + '</div>' +
        '<div class="ai-msg-body">' + body + '</div>' +
      '</div>';
    }).join('');
    box.scrollTop = box.scrollHeight;
  }

  function render() {
    var overlay = $('aiOverlay');
    if (!overlay || overlay.hidden) return;
    syncOfflineUi();
    renderQuickPrompts();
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
    cfg.history.push({ role: role, content: content });
    if (cfg.history.length > 20) cfg.history = cfg.history.slice(-20);
  }

  function sendPrompt(text) {
    var prompt = String(text || '').trim();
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
    pushHistory('user', prompt);
    pushHistory('assistant', '');
    renderMessages();

    var inputEl = $('aiInput');
    if (inputEl) inputEl.value = '';

    var endpoint = String(cfg.baseUrl || PRESETS.deepseek.baseUrl).replace(/\/+$/, '') + '/chat/completions';
    var messages = [{ role: 'system', content: sysPrompt }].concat(prior).concat([{ role: 'user', content: prompt }]);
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
        if (FP.save) FP.save();
        renderMessages();
        if (FP.toast) FP.toast('已清空对话记录');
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
