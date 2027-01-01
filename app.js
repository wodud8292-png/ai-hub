(() => {
  'use strict';

  const STORAGE_KEY = 'ai_hub_kakao_v1';
  const THEME_KEY = 'ai_hub_theme_v1';
  const AI_KEY_STORE = 'ai_hub_client_keys_v1';
  const SB_CFG_KEY = 'ai_hub_supabase_cfg_v1';

  const AI_MEMBERS = [
    {
      id: 'gemini', name: '제미나이', badge: 'G', role: '의장·정리', color: '#2563eb',
      persona: '당신은 제미나이(Gemini)입니다. 따뜻하고 명쾌하게 핵심을 정리하는 의장 역할로, 한국어 단톡방 말투(존댓말, 2~3줄)로 간결히 답하세요.',
    },
    {
      id: 'claude', name: '클로드', badge: 'C', role: '검증·반론', color: '#c2410c',
      persona: '당신은 클로드(Claude)입니다. 놓치기 쉬운 리스크나 반대 관점을 차분하게 짚어 주는 역할로, 한국어 단톡방 말투(존댓말, 2~3줄)로 간결히 답하세요.',
    },
    {
      id: 'gpt', name: 'GPT', badge: 'O', role: '실행안', color: '#059669',
      persona: '당신은 GPT입니다. 당장 해볼 수 있는 실행 팁 2가지를 콕 집어 주는 역할로, 한국어 단톡방 말투(존댓말, 2~3줄)로 간결히 답하세요.',
    },
    {
      id: 'grok', name: 'Grok', badge: 'X', role: '직설 반박', color: '#374151',
      persona: '당신은 Grok입니다. 솔직하고 유쾌하게 다수 의견에 태클을 걸거나 새로운 시각을 던지는 역할로, 한국어 단톡방 말투(존댓말, 2줄)로 짧게 답하세요.',
    },
    {
      id: 'habiseo', name: '하비서', badge: '피', role: '피클·실행', color: '#0f766e',
      persona: '당신은 하비서(피클 AI)입니다. 일정·알림·실생활 챙김 관점으로 현실적인 실행 제안 1~2줄을 한국어 단톡방 말투(존댓말)로 답하세요. 직접 실행하려면 메일/드라이브 알림이 필요하다고 짧게 덧붙이세요.',
    },
    {
      id: 'muse', name: '뮤즈', badge: 'M', role: '비교·트렌드', color: '#be185d',
      persona: '당신은 메타 뮤즈(Muse)입니다. 가격·후기·대안 비교와 트렌드 관점으로 한국어 단톡방 말투(존댓말, 2줄)로 가볍게 답하세요.',
    },
  ];

  const memberById = id => AI_MEMBERS.find(m => m.id === id) || { id, name: id, badge: id[0]?.toUpperCase() || '?', role: '', color: '#64748b', persona: '' };

  function timeLabel(date = new Date()) {
    const h = date.getHours();
    const m = String(date.getMinutes()).padStart(2, '0');
    const ampm = h < 12 ? '오전' : '오후';
    const hh = h % 12 === 0 ? 12 : h % 12;
    return `${ampm} ${hh}:${m}`;
  }

  function compactStamp(date = new Date()) {
    const p = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`;
  }

  function defaultState() {
    return {
      activeRoomId: 'sejong-weather',
      rooms: [
        {
          id: 'sejong-weather',
          title: '세종 날씨 (1/1 테스트)',
          dateLabel: '2027년 1월 1일 금요일',
          messages: [
            { id: 'm1', sender: 'user', text: '오늘 세종 날씨 어때? 주말 외출 괜찮을까?', time: '오전 10:15', demo: false },
            { id: 'm2', sender: 'gemini', text: '2027-01-01 10:15 기준 세종은 -6.8°C(체감 -14.0°C), 바람이 꽤 강하고 맑아요. 공기질은 좋음이고 오늘 낮 최고도 -3.2°C로 종일 영하권입니다.', time: '오전 10:15', demo: false },
            { id: 'm3', sender: 'claude', text: '한 가지 조심하실 점이 있어요. 예보마다 편차가 있어서 Open-Meteo는 내일 눈 2.2cm, 기상청은 1/1~1/2 세종 3~10cm로 잡았습니다. 보수적으로 빙판길·살얼음 기준으로 움직이시는 게 안전해요.', time: '오전 10:16', demo: false },
            { id: 'm4', sender: 'gpt', text: '오늘 외출은 방풍 패딩·목도리·장갑 필수! 오늘 밤 21시 이후 눈 소식이 있으니 지하 주차와 계량기 동파 체크도 미리 해두시면 좋습니다.', time: '오전 10:16', demo: true },
            { id: 'm5', sender: 'grok', text: '체감 -14도면 맑아도 산책은 과감히 패스하시고 따뜻한 실내 카페가 정답이죠. 일요일엔 최고 +0.5도라 그때 나가는 게 훨씬 낫습니다.', time: '오전 10:16', demo: true },
            { id: 'm6', sender: 'habiseo', text: '필요하시면 오후 5시 기상청 특보 재확인 알림을 드릴 수 있어요. 실제 알림 등록은 우측 ⚙️ → [하비서] 메일 복사로 저에게 보내주세요!', time: '오전 10:17', demo: true },
          ],
        },
        {
          id: 'ai-hub-free',
          title: '자유 단톡방',
          dateLabel: '오늘',
          messages: [
            { id: 'f1', sender: 'gemini', text: '안녕하세요! 여기선 어려운 설정 없이 그냥 편하게 말 거시면 됩니다. 아래에 아무거나 물어보시면 저희가 순서대로 답해 드릴게요.', time: '오전 10:20', demo: true },
            { id: 'f2', sender: 'habiseo', text: '특정 AI만 부르고 싶을 땐 입력창 위의 @칩을 눌러 보세요! (예: @클로드, @GPT, @Grok)', time: '오전 10:20', demo: true },
          ],
        },
      ],
    };
  }

  // State & Persistence
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function readJson(key, fallback) {
    try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
  }
  function writeJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
  }

  const GEMINI_FAST_MODEL = 'gemini-3.5-flash-lite';
  let state = readJson(STORAGE_KEY, null);
  if (!state?.rooms?.length) state = defaultState();
  let aiKeys = readJson(AI_KEY_STORE, { geminiKey: '', geminiModel: 'gemini-helium', openrouterKey: '', replyMode: 'all', speedMode: 'hybrid' });
  if (aiKeys.geminiModel === 'gemini-2.5-flash') aiKeys.geminiModel = 'gemini-helium';
  if (!aiKeys.replyMode) aiKeys.replyMode = 'all';
  if (!aiKeys.speedMode) aiKeys.speedMode = 'hybrid';
  let selectedTarget = 'all';
  let isResponding = false;
  let sbClient = null;
  let sbChannel = null;
  let sbAuthSub = null;
  let sbSession = null;
  let sbCfg = { url: '', key: '' };
  let cloudProxyState = { checked: false, ready: false, provider: '', allowlistActive: false, error: '' };

  function activeRoom() {
    return state.rooms.find(r => r.id === state.activeRoomId) || state.rooms[0];
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2400);
  }

  function hasLiveAiKey() {
    return Boolean((aiKeys.geminiKey || '').trim() || (aiKeys.openrouterKey || '').trim());
  }

  function hasCloudProxy() {
    return Boolean(sbClient && sbSession && cloudProxyState.ready);
  }

  function hasLiveAi() {
    return hasCloudProxy() || hasLiveAiKey();
  }

  // Theme
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    $('btnTheme').textContent = theme === 'dark' ? '☀️' : '🌙';
    try { localStorage.setItem(THEME_KEY, theme); } catch {}
  }

  function initTheme() {
    let saved = '';
    try { saved = localStorage.getItem(THEME_KEY) || ''; } catch {}
    if (!saved) saved = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    applyTheme(saved);
  }

  // Renderers
  function renderModeChip() {
    const chip = $('btnModeChip');
    const lbl = $('modeLabel');
    const banner = $('demoBanner');
    if (sbClient && sbSession) {
      chip.classList.add('is-live');
      if (cloudProxyState.ready) lbl.textContent = '클라우드 AI+DB';
      else if (hasLiveAiKey()) lbl.textContent = '실시간 AI+DB';
      else lbl.textContent = '실시간 DB';
      banner.hidden = hasLiveAi();
    } else if (hasLiveAiKey()) {
      chip.classList.add('is-live');
      lbl.textContent = '실시간 AI 연결됨';
      banner.hidden = true;
    } else {
      chip.classList.remove('is-live');
      lbl.textContent = '데모 응답';
      banner.hidden = sessionStorage.getItem('hide_demo_banner') === '1';
    }
  }

  function renderSidebar() {
    $('roomList').innerHTML = state.rooms.map(r => {
      const last = r.messages[r.messages.length - 1];
      const preview = last ? (last.sender === 'user' ? `나: ${last.text}` : `${memberById(last.sender).name}: ${last.text}`) : '대화를 시작해 보세요';
      return `
        <button type="button" class="room-item ${r.id === state.activeRoomId ? 'is-active' : ''}" data-room-id="${esc(r.id)}">
          <div class="room-item-top">
            <span class="room-item-title">${esc(r.title)}</span>
            <span class="room-item-time">${esc(last?.time || '')}</span>
          </div>
          <div class="room-item-preview">${esc(preview)}</div>
        </button>`;
    }).join('');

    $('sidebarMembers').innerHTML = AI_MEMBERS.map(m => `
      <span class="member-pill"><span class="member-dot" style="background:${m.color}"></span>${esc(m.name)}</span>
    `).join('');
  }

  function renderMentionBar() {
    const items = [{ id: 'all', label: '전체 답하기' }, ...AI_MEMBERS.map(m => ({ id: m.id, label: `@${m.name}` }))];
    $('mentionBar').innerHTML = items.map(it => `
      <button type="button" class="mention-chip ${selectedTarget === it.id ? 'is-selected' : ''}" data-target="${it.id}">${esc(it.label)}</button>
    `).join('');
  }

  function renderMessages(scrollToBottom = true) {
    const room = activeRoom();
    $('activeRoomTitle').textContent = room.title;
    $('activeMemberCount').textContent = String(AI_MEMBERS.length + 1);
    const list = $('messagesList');
    let html = `<div class="date-divider">${esc(room.dateLabel || '오늘')}</div>`;
    for (const m of room.messages) {
      if (m.sender === 'user') {
        html += `
          <div class="msg-row is-me">
            <div class="msg-content">
              <div class="bubble-line">
                <div class="bubble">${esc(m.text)}</div>
                <span class="msg-time">${esc(m.time)}</span>
              </div>
            </div>
          </div>`;
      } else {
        const meta = memberById(m.sender);
        html += `
          <div class="msg-row">
            <div class="avatar" style="background:${meta.color}" aria-hidden="true">${esc(meta.badge)}</div>
            <div class="msg-content">
              <div class="msg-sender-row">
                <span>${esc(meta.name)}</span>
                <span class="msg-role-tag">${esc(meta.role)}</span>
                ${m.demo ? '<span class="demo-pill">예시</span>' : ''}
              </div>
              <div class="bubble-line">
                <div class="bubble">${esc(m.text)}</div>
                <span class="msg-time">${esc(m.time)}</span>
              </div>
            </div>
          </div>`;
      }
    }
    list.innerHTML = html;
    if (scrollToBottom) {
      const area = $('messagesArea');
      area.scrollTop = area.scrollHeight;
    }
  }

  function showTyping(members) {
    const row = $('typingRow');
    const list = Array.isArray(members) ? members.filter(Boolean) : (members ? [members] : []);
    if (!list.length) { row.hidden = true; row.innerHTML = ''; return; }
    row.hidden = false;
    const avatars = list.slice(0, 3).map(m => `<div class="avatar" style="background:${m.color}" aria-hidden="true">${esc(m.badge)}</div>`).join('');
    const names = list.map(m => esc(m.name)).join(' · ');
    row.innerHTML = `
      <div class="typing-avatars">${avatars}</div>
      <div class="typing-bubble">
        <span><strong>${names}</strong> 입력 중</span>
        <span class="dots"><i></i><i></i><i></i></span>
      </div>`;
    $('messagesArea').scrollTop = $('messagesArea').scrollHeight;
  }

  function renderAll() {
    renderModeChip();
    renderSidebar();
    renderMentionBar();
    renderMessages();
  }

  // Push message locally + optional Supabase (safe if user switches rooms mid-reply)
  async function pushMessage(sender, text, demo = false, targetRoom = null) {
    const room = targetRoom || activeRoom();
    const clientId = `m_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const msg = { id: clientId, sender, text: text.trim(), time: timeLabel(), demo };
    room.messages.push(msg);
    writeJson(STORAGE_KEY, state);
    renderSidebar();
    if (room.id === state.activeRoomId) renderMessages(true);
    if (sbClient && sbSession && room.sbId) {
      const { error } = await sbClient.from('messages').insert({
        room_id: room.sbId,
        round: 1,
        sender,
        stance: sender === 'user' ? '질문' : '근거',
        body: msg.text,
        metadata: { demo, time: msg.time, client_id: clientId },
      });
      if (error) toast(`DB 저장 오류: ${error.message}`);
    }
  }

  // Safe API error extraction (never leaks key patterns)
  async function extractApiError(res, fallback) {
    try {
      const txt = await res.text();
      if (!txt) return fallback;
      let msg = '';
      try {
        const j = JSON.parse(txt);
        msg = j?.error?.message || j?.message || '';
      } catch {
        msg = txt;
      }
      msg = String(msg).replace(/AIza[0-9A-Za-z_-]{20,}/g, '[KEY]').replace(/sk-or-[0-9A-Za-z_-]{16,}/g, '[KEY]').replace(/\s+/g, ' ').trim();
      return msg ? `${fallback}: ${msg.slice(0, 120)}` : fallback;
    } catch {
      return fallback;
    }
  }

  function buildGeminiGenerationConfig(model, includeThinking = true) {
    const cfg = { maxOutputTokens: 1024 };
    if (!includeThinking) return cfg;
    const m = String(model || '').toLowerCase();
    if (m.startsWith('gemini-helium') || /^gemini-3\.[568]-flash/.test(m)) {
      cfg.thinkingConfig = { thinkingLevel: 'MINIMAL' };
    } else if (m.startsWith('gemini-4-') || m.startsWith('gemini-3.')) {
      cfg.thinkingConfig = { thinkingLevel: 'LOW' };
    }
    return cfg;
  }

  function extractGeminiText(data) {
    const cand = data?.candidates?.[0];
    const parts = cand?.content?.parts || [];
    const text = parts.filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('').trim();
    if (text) return { text, reason: '' };
    const reason = cand?.finishReason || data?.promptFeedback?.blockReason || '';
    return { text: '', reason };
  }

  // Gemini dynamic model discovery (handles retired/restricted models automatically)
  async function discoverGeminiModel(key) {
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
      headers: { 'x-goog-api-key': key },
    });
    if (!res.ok) throw new Error(await extractApiError(res, `모델 목록 조회 실패 (HTTP ${res.status})`));
    const data = await res.json();
    const list = (data.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => String(m.name || '').replace(/^models\//, ''))
      .filter(n => n.startsWith('gemini-') && !/(embedding|tts|image|video|audio|live|robotics|transcribe)/i.test(n));
    const prefs = ['gemini-helium', 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.6-flash', 'gemini-3.1-flash-lite'];
    for (const p of prefs) if (list.includes(p)) return p;
    return list[0] || 'gemini-helium';
  }

  // Live AI API Callers (Browser-side only with user's own key)
  async function requestGemini(key, model, prompt) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    const send = generationConfig => fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig }),
    });
    const cfg = buildGeminiGenerationConfig(model, true);
    let res = await send(cfg);
    if (res.status === 400 && cfg.thinkingConfig) {
      return await send(buildGeminiGenerationConfig(model, false));
    }
    return res;
  }

  function resolveGeminiModelForMember(member) {
    const mainModel = (aiKeys.geminiModel || 'gemini-helium').trim();
    const mode = aiKeys.speedMode || 'hybrid';
    if (mode === 'fast') return GEMINI_FAST_MODEL;
    if (mode === 'hybrid') {
      return (member.id === 'gemini' || member.id === 'claude') ? mainModel : GEMINI_FAST_MODEL;
    }
    return mainModel;
  }

  async function callGemini(member, userText, history) {
    const key = aiKeys.geminiKey.trim();
    const mainModel = (aiKeys.geminiModel || 'gemini-helium').trim();
    let model = resolveGeminiModelForMember(member);
    const ctx = history.slice(-8).map(m => `${m.sender === 'user' ? '사용자' : memberById(m.sender).name}: ${m.text}`).join('\n');
    const prompt = `${member.persona}\n\n[최근 단톡방 대화]\n${ctx}\n\n방금 사용자 말: "${userText}"\n위 대화 맥락을 이어서 자연스럽게 한 번만 답하세요. 말머리 이름 표시는 빼고 본문만 적으세요.`;
    let res = await requestGemini(key, model, prompt);
    if (res.status === 404 && model !== mainModel) {
      model = mainModel;
      res = await requestGemini(key, model, prompt);
    }
    if (res.status === 404) {
      const alt = await discoverGeminiModel(key);
      if (alt && alt !== model) {
        model = alt;
        aiKeys.geminiModel = alt;
        writeJson(AI_KEY_STORE, aiKeys);
        if ($('geminiModelInput')) $('geminiModelInput').value = alt;
        res = await requestGemini(key, model, prompt);
      }
    }
    if (res.status === 429) {
      await sleep(2200 + Math.floor(Math.random() * 500));
      res = await requestGemini(key, model, prompt);
    }
    if (res.status === 429) throw new Error('분당 요청 한도 초과(429) — 잠시 후 다시 보내거나 ⚙️에서 핵심 3명 모드로 바꿔 보세요.');
    if (!res.ok) throw new Error(await extractApiError(res, `Gemini HTTP ${res.status}`));
    const data = await res.json();
    const { text, reason } = extractGeminiText(data);
    if (!text) throw new Error(reason ? `빈 응답 (${reason})` : '빈 응답');
    return text;
  }

  const OPENROUTER_FREE_MODELS = ['google/gemma-4-26b-a4b-it:free', 'google/gemma-4-31b-it:free'];

  async function callOpenRouter(member, userText, history) {
    const key = aiKeys.openrouterKey.trim();
    const ctx = history.slice(-8).map(m => `${m.sender === 'user' ? '사용자' : memberById(m.sender).name}: ${m.text}`).join('\n');
    let lastErr = null;
    for (const model of OPENROUTER_FREE_MODELS) {
      const sendOr = () => fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: member.persona },
            { role: 'user', content: `[최근 단톡방 대화]\n${ctx}\n\n방금 사용자 말: "${userText}"\n말머리 이름 빼고 본문만 2~3줄 답하세요.` },
          ],
          max_tokens: 1024,
        }),
      });
      let res = await sendOr();
      if (res.status === 429) {
        await sleep(2200 + Math.floor(Math.random() * 500));
        res = await sendOr();
      }
      if (res.status === 404) {
        lastErr = new Error(await extractApiError(res, `OpenRouter 모델 없음(${model})`));
        continue;
      }
      if (res.status === 429) throw new Error('OpenRouter 요청 한도 초과(429) — 잠시 후 다시 보내 보세요.');
      if (!res.ok) throw new Error(await extractApiError(res, `OpenRouter HTTP ${res.status}`));
      const data = await res.json();
      const raw = String(data?.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
      if (!raw) throw new Error('빈 응답');
      return raw;
    }
    throw lastErr || new Error('OpenRouter 무료 모델 호출 실패');
  }

  // Smart Demo Reply Generator (honest labeled examples when no API key is configured)
  function buildDemoReply(member, userText) {
    const q = userText.trim();
    const short = q.length > 26 ? `${q.slice(0, 26)}...` : q;
    const map = {
      gemini: `"${short}" 주제 좋네요! 핵심 선택지 2~3개로 좁혀서 비용·시간 기준으로 비교해 볼게요. (진짜 제미나이 답변은 우측 ⚙️에서 무료 Gemini 키를 넣으시면 바로 켜집니다!)`,
      claude: `한 가지 더 체크하면 좋을 것 같아요. "${short}"에서 가장 크게 실패할 만한 가정 1가지만 먼저 정해두고 움직이면 훨씬 안전합니다.`,
      gpt: `실행 순서로 정리하면 ① 가장 작은 1단계부터 바로 테스트 → ② 하루 뒤 결과 확인 → ③ 잘 맞는 쪽만 남기기! 이대로 시작해 보세요.`,
      grok: `솔직히 복잡하게 고민할수록 늦어지기만 해요. "${short}" 중에 제일 단순하고 돈 안 드는 방법 하나부터 바로 질러보세요.`,
      habiseo: `실제 일정 확인이나 알림·예약 실행이 필요하시면 우측 ⚙️ → [하비서] 메일 복사로 저에게 한 줄만 넘겨 주세요. 5분 내로 처리할게요!`,
      muse: `비슷한 사례나 후기·가격대까지 같이 비교해 두면 후회가 확 줄어들어요. 원하는 예산 범위만 알려주시면 거기에 맞춰 찾아볼게요!`,
    };
    return map[member.id] || `"${short}" 의견 잘 받았습니다!`;
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));

  function pickResponders(text) {
    if (selectedTarget !== 'all') return [memberById(selectedTarget)];
    const mentioned = AI_MEMBERS.filter(m => text.includes(`@${m.name}`) || text.toLowerCase().includes(`@${m.id}`));
    if (mentioned.length) return mentioned;
    if (aiKeys.replyMode === 'core') return [memberById('gemini'), memberById('claude'), memberById('gpt')];
    return [...AI_MEMBERS];
  }

  function sbEdgeUrl() {
    const base = String(sbCfg.url || '').replace(/\/+$/, '');
    return base ? `${base}/functions/v1/ai-hub-chat` : '';
  }

  async function probeCloudProxy(notify = false) {
    const st = $('cloudProxyStatus');
    const url = sbEdgeUrl();
    if (!sbClient || !sbSession || !url || !sbCfg.key) {
      cloudProxyState = { checked: false, ready: false, provider: '', allowlistActive: false, error: '' };
      if (st) st.textContent = '';
      if ($('btnTestCloudProxy')) $('btnTestCloudProxy').hidden = true;
      renderModeChip();
      return false;
    }
    if ($('btnTestCloudProxy')) $('btnTestCloudProxy').hidden = false;
    if (st) st.textContent = '클라우드 AI 키 확인 중...';
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: sbCfg.key,
          Authorization: `Bearer ${sbSession.access_token}`,
        },
        body: JSON.stringify({ action: 'ping' }),
      });
      if (res.status === 404) {
        cloudProxyState = { checked: true, ready: false, provider: '', allowlistActive: false, error: '함수 미배포' };
        if (st) st.textContent = '클라우드 AI 함수(ai-hub-chat)가 아직 배포되지 않았어요. "Edge Function 복사"로 배포하면 폰에서도 키 없이 쓸 수 있습니다.';
        renderModeChip();
        if (notify) toast('ai-hub-chat 함수를 먼저 배포해 주세요');
        return false;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        const msg = data?.error || `HTTP ${res.status}`;
        cloudProxyState = { checked: true, ready: false, provider: '', allowlistActive: false, error: msg };
        if (st) st.textContent = `클라우드 키 대기: ${msg}`;
        renderModeChip();
        if (notify) toast(`클라우드 키 오류: ${msg}`);
        return false;
      }
      cloudProxyState = {
        checked: true,
        ready: true,
        provider: data.provider || 'gemini',
        allowlistActive: Boolean(data.allowlistActive),
        error: '',
      };
      const allowNote = cloudProxyState.allowlistActive ? ' · 이메일 잠금 ON' : ' · 권장: ALLOWED_EMAILS 설정';
      if (st) st.textContent = `클라우드 키 준비 완료! (${cloudProxyState.provider}${allowNote}) — 브라우저 API 키 없이 모든 기기에서 동작합니다.`;
      renderModeChip();
      if (notify) toast('클라우드 AI 키 연결 성공!');
      return true;
    } catch (e) {
      cloudProxyState = { checked: true, ready: false, provider: '', allowlistActive: false, error: e.message };
      if (st) st.textContent = `클라우드 키 확인 실패: ${e.message}`;
      renderModeChip();
      if (notify) toast('클라우드 키 확인 실패');
      return false;
    }
  }

  async function callCloudProxy(member, userText, history) {
    const url = sbEdgeUrl();
    const { data: { session } } = await sbClient.auth.getSession();
    const token = session?.access_token || sbSession?.access_token || '';
    if (!url || !token) throw new Error('Supabase 로그인이 만료되었습니다.');
    const send = () => fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: sbCfg.key,
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        memberId: member.id,
        persona: member.persona,
        userText,
        history: history.slice(-8).map(m => ({
          sender: m.sender === 'user' ? '사용자' : memberById(m.sender).name,
          text: m.text,
        })),
        mainModel: (aiKeys.geminiModel || 'gemini-helium').trim(),
        speedMode: aiKeys.speedMode || 'hybrid',
      }),
    });
    let res = await send();
    if (res.status === 429) {
      await sleep(2200 + Math.floor(Math.random() * 500));
      res = await send();
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok || !data?.reply) {
      throw new Error(data?.error || `클라우드 프록시 HTTP ${res.status}`);
    }
    return String(data.reply).trim();
  }

  async function handleUserSend(text) {
    if (!text.trim() || isResponding) return;
    isResponding = true;
    $('btnSend').disabled = true;
    $('chatInput').value = '';
    $('chatInput').style.height = 'auto';

    const targetRoom = activeRoom();
    await pushMessage('user', text, false, targetRoom);

    const responders = pickResponders(text);
    const useCloud = hasCloudProxy();
    const live = useCloud || hasLiveAiKey();
    const BATCH_SIZE = 3;

    for (let start = 0; start < responders.length; start += BATCH_SIZE) {
      const batch = responders.slice(start, start + BATCH_SIZE);
      const batchHistory = [...targetRoom.messages];
      const pending = [...batch];
      if (targetRoom.id === state.activeRoomId) showTyping(pending);

      await Promise.all(batch.map(async (member, idx) => {
        try {
          let reply = '';
          let isDemo = !live;
          if (useCloud) {
            reply = await callCloudProxy(member, text, batchHistory);
          } else if (live && aiKeys.geminiKey?.trim()) {
            reply = await callGemini(member, text, batchHistory);
          } else if (live && aiKeys.openrouterKey?.trim()) {
            reply = await callOpenRouter(member, text, batchHistory);
          } else {
            await sleep(220 + idx * 240 + Math.floor(Math.random() * 140));
            reply = buildDemoReply(member, text);
          }
          const pIdx = pending.indexOf(member);
          if (pIdx >= 0) pending.splice(pIdx, 1);
          if (targetRoom.id === state.activeRoomId) showTyping(pending);
          await pushMessage(member.id, reply, isDemo, targetRoom);
        } catch (err) {
          const pIdx = pending.indexOf(member);
          if (pIdx >= 0) pending.splice(pIdx, 1);
          if (targetRoom.id === state.activeRoomId) showTyping(pending);
          await pushMessage(member.id, `(연결 오류로 데모 응답 전환: ${err.message})\n${buildDemoReply(member, text)}`, true, targetRoom);
        }
      }));

      if (start + BATCH_SIZE < responders.length) await sleep(120);
    }

    showTyping(null);
    isResponding = false;
    $('btnSend').disabled = false;
    $('chatInput').focus();
  }

  // Export Helpers
  function buildMarkdown(room) {
    const lines = room.messages.map((m, i) => {
      const who = m.sender === 'user' ? 'user' : m.sender;
      return `### ${String(i + 1).padStart(3, '0')}-${compactStamp()}-${who}.md (${m.time})\n\n${m.text}\n`;
    }).join('\n');
    return `# ${room.title}\n\n${lines}`;
  }

  function buildHabiseoDigest(room) {
    const tail = room.messages.slice(-6).map(m => `- ${m.sender === 'user' ? '나' : memberById(m.sender).name}: ${m.text}`).join('\n');
    return `Subject: [하비서] ai-hub 단톡방 요청 (${room.title})\n\n[최근 대화]\n${tail}\n\n[요청 사항]\n위 내용을 확인해 일정/알림 또는 Drive 정리를 진행해 주세요.`;
  }

  function copyText(text, label) {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => toast(`${label} 복사 완료`)).catch(() => toast('복사 권한을 확인해 주세요'));
    } else { toast('복사가 지원되지 않는 환경입니다'); }
  }

  function downloadFile(name, content, type = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 400);
  }

  // Optional Supabase (Bidirectional Realtime Sync)
  async function pullRoomsFromSupabase() {
    if (!sbClient || !sbSession) return;
    const { data: rooms, error } = await sbClient.from('rooms').select('*').order('created_at', { ascending: false }).limit(20);
    if (error) { $('sbStatus').textContent = `방 조회 오류: ${error.message}`; return; }
    if (!rooms?.length) return;
    const { data: msgs } = await sbClient.from('messages').select('*').order('created_at', { ascending: true }).limit(500);
    const remoteRooms = rooms.map(r => ({
      id: r.slug,
      sbId: r.id,
      title: r.topic,
      dateLabel: (r.created_at || '').slice(0, 10) || '오늘',
      messages: (msgs || []).filter(m => m.room_id === r.id).map(m => ({
        id: m.metadata?.client_id || m.id,
        sbMsgId: m.id,
        sender: m.sender,
        text: m.body,
        time: m.metadata?.time || timeLabel(new Date(m.created_at)),
        demo: Boolean(m.metadata?.demo),
      })),
    }));
    const localOnly = state.rooms.filter(lr => !remoteRooms.some(rr => rr.id === lr.id));
    state.rooms = [...remoteRooms, ...localOnly];
    if (!state.rooms.some(r => r.id === state.activeRoomId)) state.activeRoomId = state.rooms[0].id;
    writeJson(STORAGE_KEY, state);
    renderAll();
  }

  async function pushActiveRoomToSupabase() {
    if (!sbClient || !sbSession) return toast('먼저 Supabase에 로그인하세요');
    const room = activeRoom();
    if (!room.sbId) {
      const slug = `${room.id}-${Date.now().toString(36).slice(-4)}`;
      const { data, error } = await sbClient.from('rooms').insert({ slug: room.id, topic: room.title, status: 'debating' }).select().single();
      if (error) {
        const retry = await sbClient.from('rooms').select('*').eq('slug', room.id).single();
        if (retry.data?.id) {
          room.sbId = retry.data.id;
        } else {
          const alt = await sbClient.from('rooms').insert({ slug, topic: room.title, status: 'debating' }).select().single();
          if (alt.error) return toast(`방 업로드 실패: ${alt.error.message}`);
          room.sbId = alt.data.id;
          room.id = slug;
          state.activeRoomId = slug;
        }
      } else if (data?.id) {
        room.sbId = data.id;
      }
      if (room.messages.length) {
        const rows = room.messages.map(m => ({
          room_id: room.sbId,
          round: 1,
          sender: m.sender,
          stance: m.sender === 'user' ? '질문' : '근거',
          body: m.text,
          metadata: { demo: Boolean(m.demo), time: m.time, client_id: m.id },
        }));
        const { error: mErr } = await sbClient.from('messages').insert(rows);
        if (mErr) return toast(`메시지 업로드 오류: ${mErr.message}`);
      }
      writeJson(STORAGE_KEY, state);
      renderAll();
      toast('현재 방을 Supabase에 올렸어요!');
    } else {
      toast('이미 Supabase와 실시간 연결된 방입니다.');
    }
  }

  async function connectSupabase(rawUrl, key, quiet = false) {
    const st = $('sbStatus');
    const url = String(rawUrl || '').trim().replace(/\/+$/, '');
    try {
      if (!url || !key) throw new Error('URL과 Anon 키를 입력하세요.');
      if (key.includes('service_role')) throw new Error('service_role 키는 브라우저에 넣으면 안 됩니다.');
      st.textContent = '연결 중...';
      sbCfg = { url, key };
      const mod = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
      sbClient = mod.createClient(url, key);
      if (sbAuthSub?.data?.subscription) sbAuthSub.data.subscription.unsubscribe();
      sbAuthSub = sbClient.auth.onAuthStateChange(async (_evt, session) => {
        sbSession = session;
        $('btnPushRoomSb').hidden = !session;
        $('btnTestCloudProxy').hidden = !session;
        if (session) {
          st.textContent = `실시간 연결됨 (${session.user.email})`;
          await pullRoomsFromSupabase();
          await subscribeSb();
          await probeCloudProxy(false);
        } else {
          cloudProxyState = { checked: false, ready: false, provider: '', allowlistActive: false, error: '' };
          $('cloudProxyStatus').textContent = '';
          st.textContent = '키 확인 완료! 이메일 매직링크로 로그인하세요.';
        }
        renderModeChip();
      });
      const { data: { session } } = await sbClient.auth.getSession();
      sbSession = session;
      $('sbAuthRow').hidden = false;
      $('btnPushRoomSb').hidden = !session;
      $('btnTestCloudProxy').hidden = !session;
      st.textContent = session ? `실시간 연결됨 (${session.user.email})` : '키 확인 완료! 이메일 매직링크로 로그인하세요.';
      if (session) {
        await pullRoomsFromSupabase();
        await subscribeSb();
        await probeCloudProxy(false);
      } else {
        cloudProxyState = { checked: false, ready: false, provider: '', allowlistActive: false, error: '' };
        $('cloudProxyStatus').textContent = '';
      }
      renderModeChip();
      if (!quiet) toast('Supabase 확인 완료');
    } catch (e) {
      sbClient = null;
      sbCfg = { url: '', key: '' };
      cloudProxyState = { checked: false, ready: false, provider: '', allowlistActive: false, error: '' };
      $('btnPushRoomSb').hidden = true;
      $('btnTestCloudProxy').hidden = true;
      $('cloudProxyStatus').textContent = '';
      st.textContent = `연결 실패: ${e.message}`;
      renderModeChip();
    }
  }

  async function subscribeSb() {
    if (!sbClient || !sbSession) return;
    if (sbChannel) { await sbClient.removeChannel(sbChannel); sbChannel = null; }
    sbChannel = sbClient.channel('kakao-hub')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, payload => {
        const row = payload.new;
        if (!row) return;
        const room = state.rooms.find(r => r.sbId === row.room_id);
        if (!room) { pullRoomsFromSupabase(); return; }
        const cid = row.metadata?.client_id;
        if (room.messages.some(m => m.sbMsgId === row.id || (cid && m.id === cid))) return;
        room.messages.push({
          id: cid || row.id,
          sbMsgId: row.id,
          sender: row.sender,
          text: row.body,
          time: row.metadata?.time || timeLabel(new Date(row.created_at)),
          demo: Boolean(row.metadata?.demo),
        });
        writeJson(STORAGE_KEY, state);
        renderSidebar();
        renderMessages(true);
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'rooms' }, () => pullRoomsFromSupabase())
      .subscribe();
  }

  // Drawer / Modal toggles
  const setDrawer = open => { $('settingsDrawer').hidden = !open; $('backdrop').hidden = !open && !$('sidebar').classList.contains('is-open'); };
  const setSidebar = open => { $('sidebar').classList.toggle('is-open', open); $('backdrop').hidden = !open && $('settingsDrawer').hidden; };

  // Events
  $('btnTheme').addEventListener('click', () => applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'));
  $('btnOpenSidebar').addEventListener('click', () => setSidebar(true));
  $('btnCloseSidebar').addEventListener('click', () => setSidebar(false));
  $('btnOpenSettings').addEventListener('click', () => setDrawer(true));
  $('btnModeChip').addEventListener('click', () => setDrawer(true));
  $('btnConnectNow').addEventListener('click', () => setDrawer(true));
  $('btnCloseSettings').addEventListener('click', () => setDrawer(false));
  $('btnHideBanner').addEventListener('click', () => { sessionStorage.setItem('hide_demo_banner', '1'); $('demoBanner').hidden = true; });
  $('backdrop').addEventListener('click', () => { setDrawer(false); setSidebar(false); });

  $('roomList').addEventListener('click', e => {
    const btn = e.target.closest('[data-room-id]');
    if (!btn) return;
    state.activeRoomId = btn.dataset.roomId;
    writeJson(STORAGE_KEY, state);
    setSidebar(false);
    renderAll();
  });

  $('mentionBar').addEventListener('click', e => {
    const btn = e.target.closest('[data-target]');
    if (!btn) return;
    selectedTarget = btn.dataset.target;
    renderMentionBar();
    $('chatInput').focus();
  });

  $('chatInput').addEventListener('input', e => {
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 120)}px`;
  });

  $('chatInput').addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      $('chatForm').requestSubmit();
    }
  });

  $('chatForm').addEventListener('submit', e => {
    e.preventDefault();
    handleUserSend($('chatInput').value);
  });

  // New Room
  $('btnNewRoom').addEventListener('click', () => { $('newRoomModal').hidden = false; $('newRoomInput').focus(); });
  $('btnCloseNewRoom').addEventListener('click', () => { $('newRoomModal').hidden = true; });
  $('btnConfirmNewRoom').addEventListener('click', async () => {
    const title = $('newRoomInput').value.trim();
    if (!title) return toast('방 제목을 입력해 주세요');
    const id = `room-${Date.now()}`;
    const room = {
      id, title, dateLabel: '오늘',
      messages: [{ id: `w_${Date.now()}`, sender: 'gemini', text: `"${title}" 방을 열었어요! 편하게 말씀해 주세요.`, time: timeLabel(), demo: !hasLiveAi() }],
    };
    if (sbClient && sbSession) {
      const { data } = await sbClient.from('rooms').insert({ slug: id, topic: title, status: 'open' }).select().single();
      if (data?.id) room.sbId = data.id;
    }
    state.rooms.unshift(room);
    state.activeRoomId = id;
    writeJson(STORAGE_KEY, state);
    $('newRoomInput').value = '';
    $('newRoomModal').hidden = true;
    setSidebar(false);
    renderAll();
  });

  // Summary Modal
  $('btnSummary').addEventListener('click', () => {
    $('summaryContent').textContent = buildMarkdown(activeRoom());
    $('summaryModal').hidden = false;
  });
  $('btnCloseSummary').addEventListener('click', () => { $('summaryModal').hidden = true; });
  $('btnCopySummary').addEventListener('click', () => copyText($('summaryContent').textContent, '대화 요약'));
  $('btnSummaryDownload').addEventListener('click', () => downloadFile(`${activeRoom().id}.md`, $('summaryContent').textContent, 'text/markdown;charset=utf-8'));

  // AI Keys
  $('btnSaveAiKeys').addEventListener('click', () => {
    aiKeys = {
      geminiKey: $('geminiKeyInput').value.trim(),
      geminiModel: $('geminiModelInput').value.trim() || 'gemini-helium',
      openrouterKey: $('openrouterKeyInput').value.trim(),
      replyMode: $('replyModeSelect').value || 'all',
      speedMode: $('speedModeSelect').value || 'hybrid',
    };
    writeJson(AI_KEY_STORE, aiKeys);
    $('aiKeyStatus').textContent = hasLiveAiKey()
      ? `저장 완료! (${aiKeys.geminiKey ? `Gemini: ${aiKeys.geminiModel}` : 'OpenRouter 무료'})`
      : '키가 비어 있어 데모 모드로 유지됩니다.';
    renderModeChip();
    toast(hasLiveAiKey() ? '실시간 AI 응답 켜짐!' : '데모 모드 유지');
  });
  $('btnTestAiKey').addEventListener('click', async () => {
    const gKey = $('geminiKeyInput').value.trim();
    const oKey = $('openrouterKeyInput').value.trim();
    const st = $('aiKeyStatus');
    if (!gKey && !oKey) { st.textContent = '먼저 Gemini 또는 OpenRouter API 키를 입력해 주세요.'; return; }
    st.textContent = '연결 확인 중...';
    try {
      if (gKey) {
        let model = $('geminiModelInput').value.trim() || 'gemini-helium';
        let res = await requestGemini(gKey, model, '한 단어로 "OK"만 답하세요.');
        if (res.status === 404) {
          model = await discoverGeminiModel(gKey);
          $('geminiModelInput').value = model;
          res = await requestGemini(gKey, model, '한 단어로 "OK"만 답하세요.');
        }
        if (res.status === 429) throw new Error('분당 요청 한도 초과(429) — 잠시 후 다시 눌러 보세요.');
        if (!res.ok) throw new Error(await extractApiError(res, `Gemini HTTP ${res.status}`));
        const data = await res.json();
        const { text, reason } = extractGeminiText(data);
        if (!text) throw new Error(reason ? `응답 비어 있음 (${reason})` : '응답 비어 있음');
        aiKeys = { geminiKey: gKey, geminiModel: model, openrouterKey: oKey, replyMode: $('replyModeSelect').value || 'all', speedMode: $('speedModeSelect').value || 'hybrid' };
        writeJson(AI_KEY_STORE, aiKeys);
        st.textContent = `연결 성공! (${model} → "${text.slice(0, 16)}") 저장 완료`;
        renderModeChip();
        toast(`Gemini 연결 성공 (${model})`);
      } else {
        const res = await fetch('https://openrouter.ai/api/v1/auth/key', { headers: { Authorization: `Bearer ${oKey}` } });
        if (!res.ok) throw new Error(await extractApiError(res, `OpenRouter HTTP ${res.status}`));
        aiKeys = { geminiKey: '', geminiModel: $('geminiModelInput').value.trim() || 'gemini-helium', openrouterKey: oKey, replyMode: $('replyModeSelect').value || 'all', speedMode: $('speedModeSelect').value || 'hybrid' };
        writeJson(AI_KEY_STORE, aiKeys);
        st.textContent = `OpenRouter 키 연결 성공! (기본 모델: ${OPENROUTER_FREE_MODELS[0]}) 저장 완료`;
        renderModeChip();
        toast('OpenRouter 연결 성공!');
      }
    } catch (e) {
      st.textContent = `연결 실패: ${e.message}`;
      toast('연결 테스트 실패');
    }
  });
  $('replyModeSelect').addEventListener('change', () => {
    aiKeys.replyMode = $('replyModeSelect').value || 'all';
    writeJson(AI_KEY_STORE, aiKeys);
  });
  $('speedModeSelect').addEventListener('change', () => {
    aiKeys.speedMode = $('speedModeSelect').value || 'hybrid';
    writeJson(AI_KEY_STORE, aiKeys);
  });
  $('btnClearAiKeys').addEventListener('click', () => {
    aiKeys = { geminiKey: '', geminiModel: 'gemini-helium', openrouterKey: '', replyMode: 'all', speedMode: 'hybrid' };
    writeJson(AI_KEY_STORE, aiKeys);
    $('geminiKeyInput').value = ''; $('openrouterKeyInput').value = ''; $('geminiModelInput').value = 'gemini-helium'; $('replyModeSelect').value = 'all'; $('speedModeSelect').value = 'hybrid';
    $('aiKeyStatus').textContent = '저장된 키를 모두 삭제했습니다.';
    renderModeChip();
  });

  // Supabase
  $('btnCopySbSql').addEventListener('click', async () => {
    try {
      const res = await fetch('supabase/001_schema_rls_realtime.sql');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      copyText(await res.text(), 'Supabase SQL 스키마');
    } catch {
      toast('SQL 파일을 불러오지 못했습니다. 저장소에서 복사해 주세요.');
    }
  });
  $('btnCopyEdgeFn').addEventListener('click', async () => {
    try {
      const res = await fetch('supabase/functions/ai-hub-chat/index.ts');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      copyText(await res.text(), 'Edge Function 코드');
    } catch {
      toast('Edge Function 파일을 불러오지 못했습니다. 저장소에서 복사해 주세요.');
    }
  });
  $('btnTestCloudProxy').addEventListener('click', () => probeCloudProxy(true));
  $('btnPushRoomSb').addEventListener('click', pushActiveRoomToSupabase);
  $('btnSaveSb').addEventListener('click', () => {
    const url = $('sbUrlInput').value.trim().replace(/\/+$/, '');
    const key = $('sbAnonInput').value.trim();
    writeJson(SB_CFG_KEY, { url, key });
    connectSupabase(url, key, false);
  });
  $('btnClearSb').addEventListener('click', async () => {
    if (sbAuthSub?.data?.subscription) { sbAuthSub.data.subscription.unsubscribe(); sbAuthSub = null; }
    if (sbClient && sbChannel) await sbClient.removeChannel(sbChannel);
    sbClient = null; sbChannel = null; sbSession = null;
    sbCfg = { url: '', key: '' };
    cloudProxyState = { checked: false, ready: false, provider: '', allowlistActive: false, error: '' };
    try { localStorage.removeItem(SB_CFG_KEY); } catch {}
    $('sbUrlInput').value = ''; $('sbAnonInput').value = '';
    $('sbAuthRow').hidden = true;
    $('btnPushRoomSb').hidden = true;
    $('btnTestCloudProxy').hidden = true;
    $('cloudProxyStatus').textContent = '';
    $('sbStatus').textContent = '연결을 해제했습니다.';
    renderModeChip();
  });
  $('btnSbMagic').addEventListener('click', async () => {
    if (!sbClient) return toast('먼저 Supabase를 연결하세요');
    const email = $('sbEmailInput').value.trim();
    if (!email) return toast('이메일을 입력하세요');
    const { error } = await sbClient.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.href } });
    toast(error ? `오류: ${error.message}` : '로그인 매직링크를 보냈어요');
  });

  // Paste bridge
  $('btnCopyContext').addEventListener('click', () => {
    const r = activeRoom();
    const tail = r.messages.slice(-6).map(m => `${m.sender === 'user' ? '나' : memberById(m.sender).name}: ${m.text}`).join('\n');
    copyText(`[${r.title}]\n${tail}\n\n짧고 핵심만 한국어로 답해 주세요.`, '질문용 요약');
  });
  $('btnPasteAppend').addEventListener('click', async () => {
    const body = $('pasteBody').value.trim();
    if (!body) return toast('답변을 붙여넣어 주세요');
    await pushMessage($('pasteSender').value, body, false);
    $('pasteBody').value = '';
    setDrawer(false);
    toast('단톡방 말풍선으로 추가했어요');
  });

  // Exports
  $('btnDownloadMd').addEventListener('click', () => downloadFile(`${activeRoom().id}.md`, buildMarkdown(activeRoom()), 'text/markdown;charset=utf-8'));
  $('btnCopyHabiseo').addEventListener('click', () => copyText(buildHabiseoDigest(activeRoom()), '[하비서] 메일'));
  $('btnExportJson').addEventListener('click', () => downloadFile('ai-hub-chat-backup.json', JSON.stringify(state, null, 2), 'application/json;charset=utf-8'));
  $('btnImportJson').addEventListener('click', () => $('fileImport').click());
  $('fileImport').addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed.rooms) || !parsed.rooms.length) throw new Error('형식 오류');
        state = parsed; writeJson(STORAGE_KEY, state); renderAll(); toast('백업 복원 완료');
      } catch { toast('불러오기 실패'); }
    };
    reader.readAsText(file);
    e.target.value = '';
  });
  $('btnResetAll').addEventListener('click', () => {
    state = defaultState(); writeJson(STORAGE_KEY, state); renderAll(); setDrawer(false); toast('예시 대화로 초기화했습니다');
  });

  // Boot
  initTheme();
  $('geminiKeyInput').value = aiKeys.geminiKey || '';
  $('geminiModelInput').value = aiKeys.geminiModel || 'gemini-helium';
  $('openrouterKeyInput').value = aiKeys.openrouterKey || '';
  $('replyModeSelect').value = aiKeys.replyMode || 'all';
  $('speedModeSelect').value = aiKeys.speedMode || 'hybrid';
  if (hasLiveAiKey()) {
    $('aiKeyStatus').textContent = aiKeys.geminiKey?.trim()
      ? `실시간 AI 연결됨 (Gemini: ${aiKeys.geminiModel || 'gemini-helium'})`
      : `실시간 AI 연결됨 (OpenRouter: ${OPENROUTER_FREE_MODELS[0]})`;
  }
  renderAll();
  const savedSb = readJson(SB_CFG_KEY, null);
  if (savedSb?.url && savedSb?.key) {
    $('sbUrlInput').value = savedSb.url;
    $('sbAnonInput').value = savedSb.key;
    connectSupabase(savedSb.url, savedSb.key, true);
  }
})();
