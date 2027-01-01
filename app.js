(() => {
  'use strict';

  const STORAGE_KEY = 'ai_hub_live_state_v1';
  const THEME_KEY = 'ai_hub_theme_v1';
  const SB_CFG_KEY = 'ai_hub_supabase_cfg_v1';

  const ROSTER = [
    { id: 'gemini', label: 'Gemini Pro', tier: '실시간 내장', color: 'var(--c-gemini)' },
    { id: 'claude', label: 'Claude 5.5', tier: '실시간 / 웹', color: 'var(--c-claude)' },
    { id: 'helium', label: 'Gemini Helium', tier: '실시간 요약', color: 'var(--c-helium)' },
    { id: 'gpt', label: 'GPT (무료)', tier: '무료 브리지', color: 'var(--c-gpt)' },
    { id: 'grok', label: 'Grok (무료)', tier: '무료 브리지', color: 'var(--c-grok)' },
    { id: 'habiseo', label: '하비서 (피클)', tier: '비동기 실행', color: 'var(--c-habiseo)' },
    { id: 'muse', label: '메타 뮤즈', tier: '비동기 탐색', color: 'var(--c-muse)' },
  ];

  const ALL_SENDERS = [
    { id: 'user', label: '사용자 (user)' },
    ...ROSTER.map(r => ({ id: r.id, label: `${r.label} (${r.id})` })),
  ];

  const ROLE_BRIEFS = {
    gpt: '실행 설계 역할: 당장 오늘부터 실행 가능한 단계별 체크리스트와 시간·비용 기준을 제시하세요.',
    grok: "반대 의견(Devil's Advocate) 역할: 다수 의견에 정면으로 반박하고 놓친 리스크·대안을 제시하세요.",
    claude: '비평·검증 역할: 논리적 허점, 숨은 가정, 엣지 케이스를 날카롭게 지적하세요.',
    habiseo: '하비서(피클) 맥락·실행 역할: 현실 제약(일정·예산·행정)과 직접 실행 가능한 항목을 알려주세요.',
    muse: '메타 뮤즈 탐색·비교 역할: 실제 후기, 가격/대안 비교, 트렌드 관점에서 보완할 점을 알려주세요.',
  };

  const SWARM_TEMPLATE = `/swarm ai-hub-council 스킬 규칙으로 "{TOPIC}" 주제를 2라운드 추론해 줘.

- 의장(Gemini Neon): 00_context/ 최신 요약(읽기 전용) 기준 R1 가설 제시 및 최종 합의 도출
- 비평가(Claude Sonnet 5.5): R1/R2에서 논리 허점·비용/한도 리스크 반박
- 실무 워커(Gemini Helium): msgs/ 순번-YYYYMMDD-HHMM-ai.md append 기록 및 GPT·Grok·하비서·뮤즈 프롬프트 조립
- 상한: 최대 2~3라운드, 민감정보(계좌·주소·전화·비밀번호·API키) 기재 금지
- 마무리: 합의 시 status='decided' + exported_at 기록 후 02_decisions/YYYYMMDD-결론-주제.md 및 [하비서] 메일 초안 생성`;

  const SQL_SCHEMA = `-- ai-hub · Supabase 실시간 멀티 AI 추론 보드 스키마
-- Append-Only 불변성 트리거 + exported_at 중복 방지 + RLS + Realtime

create extension if not exists pgcrypto;

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  topic text not null check (length(trim(topic)) > 0),
  status text not null default 'open' check (status in ('open','debating','decided','archived')),
  mode text not null default 'council' check (mode in ('council','debate','freeform')),
  max_rounds int not null default 3 check (max_rounds between 1 and 10),
  participants text[] not null default array['user','gemini','claude','gpt','grok','habiseo','muse'],
  conclusion text,
  action_summary text,
  drive_path text,
  exported_at timestamptz,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  round int not null default 1 check (round >= 0),
  sender text not null check (sender in ('user','gemini','claude','gpt','grok','habiseo','pickle','muse','helium','system')),
  role_label text not null default '',
  stance text not null default '메모' check (stance in ('질문','가설','근거','반론','맥락','합의','실행','메모')),
  body text not null check (length(trim(body)) > 0),
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);

create table if not exists public.actions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  assignee text not null check (assignee in ('habiseo','pickle','muse','calendar','gmail','user','gemini','claude')),
  title text not null check (length(trim(title)) > 0),
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'pending' check (status in ('pending','exported','done','cancelled')),
  exported_at timestamptz,
  completed_at timestamptz,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists idx_rooms_status_created on public.rooms (status, created_at desc);
create index if not exists idx_messages_room_created on public.messages (room_id, created_at asc);
create index if not exists idx_actions_status_assignee on public.actions (status, assignee, created_at desc);

create or replace function public.prevent_message_mutation()
returns trigger language plpgsql as $$
begin
  raise exception 'ai-hub messages table is append-only (% blocked)', tg_op using errcode = '42501';
end; $$;

drop trigger if exists trg_messages_no_update on public.messages;
create trigger trg_messages_no_update before update on public.messages
  for each row execute function public.prevent_message_mutation();

drop trigger if exists trg_messages_no_delete on public.messages;
create trigger trg_messages_no_delete before delete on public.messages
  for each row execute function public.prevent_message_mutation();

alter table public.rooms enable row level security;
alter table public.messages enable row level security;
alter table public.actions enable row level security;
revoke all on public.rooms, public.messages, public.actions from anon;
revoke update, delete on public.messages from authenticated;

-- 전체 정책 및 Realtime 등록 파일: supabase/001_schema_rls_realtime.sql`;

  function defaultState() {
    return {
      activeRoomId: 'ai-hub-v2-demo',
      rooms: [
        {
          id: 'ai-hub-v2-demo',
          folder: '20270101-ai-hub-v2-demo',
          topic: '멀티 AI 공동 추론 운영 규칙 확정 (예시 방)',
          status: 'debating',
          context: '추가 과금 0원 · 민감정보 제외 · Append-Only 원칙',
          conclusion: '',
          exportedAt: null,
          messages: [
            {
              seq: 1, round: 1, sender: 'gemini', stance: '가설', simulated: true, ts: '20270101-0910',
              body: '내부 실시간 추론(Gemini·Claude·Helium)과 외부 비동기 실행(하비서·뮤즈: Drive·[하비서] 메일)을 이단 구조로 분리하면 충돌과 비용을 동시에 줄일 수 있습니다.',
            },
            {
              seq: 2, round: 1, sender: 'claude', stance: '반론', simulated: true, ts: '20270101-0910',
              body: '5명이 매 라운드 전부 참여하면 토큰과 시간이 빨리 닳습니다. 최대 2~3라운드 상한과 exported_at 중복 발송 가드를 필수로 두어야 합니다.',
            },
            {
              seq: 3, round: 1, sender: 'habiseo', stance: '맥락', simulated: true, ts: '20270101-0927',
              body: '원본 README 규칙(msgs/ 불변, 00_context/ 하비서 갱신, 민감정보 금지)이 그대로 지켜집니다. 즉시 처리가 필요한 요청은 99_actions/ 등록 + [하비서] 메일 1줄 알림 조합이 가장 빠릅니다.',
            },
          ],
        },
      ],
      tickets: [
        { id: 't1', roomSlug: 'ai-hub-v2-demo', assignee: 'habiseo', title: '00_context/ 최신 공통 배경 요약 유지', status: 'done' },
        { id: 't2', roomSlug: 'ai-hub-v2-demo', assignee: 'user', title: '선택: Supabase 무료 프로젝트 연결 후 SQL 스키마 적용', status: 'pending' },
      ],
    };
  }

  // Utilities
  const $ = id => document.getElementById(id);
  const esc = str => String(str ?? '').replace(/[&<>"']/g, s => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[s]));

  function fmtNow() {
    const d = new Date();
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
  }

  function msgFilename(m) {
    const tsPart = String(m.ts || fmtNow()).replace(/[^0-9-]/g, '').slice(0, 13) || fmtNow();
    return `${String(m.seq).padStart(3, '0')}-${tsPart}-${m.sender}.md`;
  }

  function slugify(text) {
    return String(text || '').trim().toLowerCase().replace(/[^a-z0-9가-힣_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'topic';
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }

  function copyText(text, label) {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => toast(`${label} 복사 완료`)).catch(() => fallbackCopy(text, label));
    } else {
      fallbackCopy(text, label);
    }
  }

  function fallbackCopy(text, label) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast(`${label} 복사 완료`);
  }

  function downloadFile(filename, content, type = 'text/plain;charset=utf-8') {
    const blob = new Blob([content], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 500);
  }

  function senderMeta(id) {
    if (id === 'user') return { label: '사용자', tier: '직접', color: 'var(--c-user)' };
    return ROSTER.find(r => r.id === id) || { label: id, tier: '외부', color: 'var(--text-muted)' };
  }

  // Theme
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    $('iconSun').style.display = theme === 'dark' ? 'none' : 'block';
    $('iconMoon').style.display = theme === 'dark' ? 'block' : 'none';
    try { localStorage.setItem(THEME_KEY, theme); } catch {}
  }

  function initTheme() {
    let saved = '';
    try { saved = localStorage.getItem(THEME_KEY) || ''; } catch {}
    if (!saved) saved = window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    applyTheme(saved);
  }

  // State
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      return (parsed && Array.isArray(parsed.rooms) && parsed.rooms.length) ? parsed : defaultState();
    } catch { return defaultState(); }
  }

  let state = loadState();
  let sbClient = null;
  let sbChannel = null;
  let sbSession = null;

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
  }

  function activeRoom() {
    return state.rooms.find(r => r.id === state.activeRoomId) || state.rooms[0];
  }

  // Renderers
  function renderRoster() {
    $('rosterStrip').innerHTML = ROSTER.map(r => `
      <div class="roster-card">
        <div class="roster-head">
          <span class="roster-dot" style="background:${r.color}"></span>
          <span class="roster-name">${esc(r.label)}</span>
        </div>
        <div class="roster-tier">${esc(r.tier)}</div>
      </div>
    `).join('');
  }

  function populateSelects() {
    $('filterSender').innerHTML = '<option value="all">전체 발언자</option>' +
      ALL_SENDERS.map(s => `<option value="${s.id}">${esc(s.label)}</option>`).join('');
    $('msgSender').innerHTML = ALL_SENDERS.map(s => `<option value="${s.id}">${esc(s.label)}</option>`).join('');
    $('msgSender').value = 'gemini';
  }

  function renderRoomsBar() {
    const sel = $('roomSelect');
    sel.innerHTML = state.rooms.map(r => `<option value="${esc(r.id)}" ${r.id === state.activeRoomId ? 'selected' : ''}>${esc(r.id)} · ${esc(r.topic)}</option>`).join('');
    const room = activeRoom();
    const pill = $('roomStatusPill');
    pill.textContent = room.status;
    pill.className = 'status-tag ' + (room.status === 'decided' ? 'is-decided' : room.status === 'debating' ? 'is-debating' : '');
    $('metaTopic').textContent = room.topic;
    $('metaContext').textContent = `맥락: ${room.context || '(없음)'}`;
    $('metaExported').textContent = room.exportedAt ? `exported_at: ${room.exportedAt}` : 'exported_at: null';
    $('decideLockLabel').textContent = room.exportedAt ? '확정됨 (잠금)' : '미확정';
    $('decideConclusion').value = room.conclusion || '';
    const nextSeq = room.messages.length ? Math.max(...room.messages.map(m => m.seq)) + 1 : 1;
    $('nextFilePreview').textContent = `${String(nextSeq).padStart(3, '0')}-${fmtNow()}-${$('msgSender').value}.md`;
  }

  function renderTimeline() {
    const room = activeRoom();
    const fs = $('filterSender').value;
    const fr = $('filterRound').value;
    const list = room.messages.filter(m => (fs === 'all' || m.sender === fs) && (fr === 'all' || String(m.round) === fr));
    const el = $('timeline');
    if (!list.length) {
      el.innerHTML = '<div class="empty-state">조건에 맞는 발언이 없습니다. 오른쪽 입력창 또는 무료 AI 브리지에서 새 발언을 추가하세요.</div>';
      return;
    }
    el.innerHTML = list.map(m => {
      const sm = senderMeta(m.sender);
      return `
        <article class="msg-item">
          <div class="msg-head">
            <div class="msg-author">
              <span class="roster-dot" style="background:${sm.color}"></span>
              <strong>${esc(sm.label)}</strong>
              <span class="badge mono">R${m.round}</span>
              <span class="badge">${esc(m.stance)}</span>
              ${m.simulated ? '<span class="badge badge-sim">예시</span>' : ''}
            </div>
            <span class="msg-file">${esc(msgFilename(m))}</span>
          </div>
          <p class="msg-body">${esc(m.body)}</p>
        </article>`;
    }).join('');
  }

  function renderBridge() {
    const room = activeRoom();
    const target = $('bridgeTarget').value;
    const round = $('bridgeRound').value;
    const nextSeq = room.messages.length ? Math.max(...room.messages.map(m => m.seq)) + 1 : 1;
    $('bridgeFilePreview').textContent = `${String(nextSeq).padStart(3, '0')}-${fmtNow()}-${target}.md`;
    const history = room.messages.slice(-8).map(m => `### ${msgFilename(m)} (${m.stance})\n${m.body}`).join('\n\n') || '(이전 발언 없음)';
    $('bridgePromptOut').textContent = `[ai-hub 공동 추론 요청]
- 토론방: ${room.folder}/msgs/ (Round ${round}/3)
- 주제: ${room.topic}
- 배경 맥락 (민감정보 제외): ${room.context || '(00_context/ 최신 요약 참조)'}
- 당신의 역할 (${target}): ${ROLE_BRIEFS[target]}

[지금까지의 토론 로그]
${history}

[답변 형식 — 한국어, 400자 내외]
- stance: 가설 / 근거 / 반론 / 맥락 / 합의 / 실행 중 선택
- 핵심 주장: (1~2줄)
- 근거 또는 반박 포인트: (최대 3개 불릿)
- 다음 실행/확인 제안: (1줄)`;
  }

  function renderExport() {
    const room = activeRoom();
    const dateTag = fmtNow().slice(0, 8);
    const msgLines = room.messages.map(m => `│           ├── ${msgFilename(m)}`).join('\n');
    const decLines = room.exportedAt ? `├── ${dateTag}-결론-${room.id}.md\n    │   ├── ${dateTag}-하비서메일-${room.id}.md` : '├── (결론 확정 시 자동 생성)';
    const pending = state.tickets.filter(t => t.status !== 'done');
    const done = state.tickets.filter(t => t.status === 'done');

    $('driveTreeOut').textContent = `ai-hub/
├── README.md                  [원본 규칙 유지]
├── 00_context/                [하비서 갱신 · 읽기 전용]
├── 01_rooms/
│   └── ${room.folder}/
│       ├── topic.md
│       └── msgs/
${msgLines || '│           └── (발언 없음)'}
├── 02_decisions/
│   ${decLines}
├── 99_actions/                [실행 요청 전용]
│   ├── (${pending.length}건 대기)
│   └── done/ (${done.length}건 완료)
└── tools/                     [CLI · SQL · 콘솔]`;

    $('ticketStats').textContent = `대기 ${pending.length} · 완료 ${done.length}`;
    const tl = $('ticketList');
    tl.innerHTML = state.tickets.length ? state.tickets.map(t => `
      <label class="ticket-item">
        <input type="checkbox" data-ticket-id="${esc(t.id)}" ${t.status === 'done' ? 'checked' : ''} />
        <div>
          <div class="ticket-title ${t.status === 'done' ? 'is-done' : ''}">${esc(t.title)}</div>
          <div class="ticket-meta">${esc(t.assignee)} · room:${esc(t.roomSlug)}${t.status === 'done' ? ' → done/' : ''}</div>
        </div>
      </label>
    `).join('') : '<div class="empty-state">등록된 실행 티켓이 없습니다.</div>';

    const rTickets = state.tickets.filter(t => t.roomSlug === room.id);
    const tLines = rTickets.length ? rTickets.map(t => `- [${t.assignee}] ${t.title} (${t.status})`).join('\n') : '- (후속 실행 항목 없음)';
    $('gmailDigestOut').textContent = `Subject: [하비서] ai-hub 결론 실행 요청 (${room.id})

room_slug: ${room.id}
status: ${room.status}
exported_at: ${room.exportedAt || '(미확정)'}

[결정 요약]
${room.conclusion || '(아직 결론이 확정되지 않았습니다.)'}

[담당자별 실행 항목]
${tLines}

[참고 Drive 경로]
ai-hub/02_decisions/${dateTag}-결론-${room.id}.md`;
  }

  function renderSetup() {
    $('swarmPromptOut').textContent = SWARM_TEMPLATE.replace('{TOPIC}', activeRoom().topic);
    $('sqlCodeOut').textContent = SQL_SCHEMA;
  }

  function renderAll() {
    renderRoster();
    renderRoomsBar();
    renderTimeline();
    renderBridge();
    renderExport();
    renderSetup();
  }

  // Mutations (Local + Optional Supabase sync)
  async function appendMsg(sender, round, stance, body, simulated = false) {
    const room = activeRoom();
    const nextSeq = room.messages.length ? Math.max(...room.messages.map(m => m.seq)) + 1 : 1;
    const ts = fmtNow();
    const msg = { seq: nextSeq, round: Number(round), sender, stance, body: body.trim(), ts, simulated };
    room.messages.push(msg);
    if (room.status === 'open') room.status = 'debating';
    saveState();
    renderAll();

    if (sbClient && sbSession && room.sbId) {
      const { error } = await sbClient.from('messages').insert({
        room_id: room.sbId,
        round: msg.round,
        sender: msg.sender,
        stance: msg.stance,
        body: msg.body,
        metadata: { file: msgFilename(msg), seq: msg.seq, simulated },
      });
      if (error) toast(`Supabase 기록 실패: ${error.message}`);
    }
    return msgFilename(msg);
  }

  // Optional Supabase Lazy Loader
  function loadSbCfg() {
    try { return JSON.parse(localStorage.getItem(SB_CFG_KEY) || 'null'); } catch { return null; }
  }

  async function initSupabase(url, anonKey, quiet = false) {
    const msgEl = $('sbStatusMsg');
    const badge = $('sbBadge');
    const ind = $('syncIndicator');
    const lbl = $('syncLabel');
    try {
      if (!url || !anonKey) throw new Error('URL과 Anon 키를 모두 입력하세요.');
      if (anonKey.includes('service_role')) throw new Error('service_role 키는 브라우저에 입력할 수 없습니다.');
      msgEl.textContent = '연결 중...';
      const mod = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
      sbClient = mod.createClient(url, anonKey);
      const { data: { session } } = await sbClient.auth.getSession();
      sbSession = session;
      $('sbAuthBox').hidden = false;
      badge.textContent = session ? '로그인됨' : '키 연결됨';
      badge.className = 'status-tag ' + (session ? 'is-decided' : 'is-debating');
      ind.classList.toggle('is-live', Boolean(session));
      lbl.textContent = session ? 'Supabase 실시간 연결' : 'Supabase 로그인 대기';
      $('sbSessionInfo').textContent = session ? `로그인: ${session.user.email}` : '아직 로그인되지 않았습니다.';
      msgEl.textContent = session ? '실시간 DB 구독이 활성화되었습니다.' : '이메일 매직링크로 로그인하면 실시간 DB와 동기화됩니다.';
      if (session) await subscribeSupabase();
      if (!quiet) toast('Supabase 설정 확인 완료');
    } catch (err) {
      sbClient = null;
      badge.textContent = '연결 오류';
      msgEl.textContent = err?.message || String(err);
      if (!quiet) toast('Supabase 연결 오류');
    }
  }

  async function subscribeSupabase() {
    if (!sbClient || !sbSession) return;
    if (sbChannel) { await sbClient.removeChannel(sbChannel); sbChannel = null; }
    await pullSupabaseRooms();
    sbChannel = sbClient
      .channel('ai-hub-live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages' }, () => pullSupabaseRooms())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms' }, () => pullSupabaseRooms())
      .subscribe();
  }

  async function pullSupabaseRooms() {
    if (!sbClient || !sbSession) return;
    const { data: rooms, error } = await sbClient.from('rooms').select('*').order('created_at', { ascending: false }).limit(20);
    if (error || !rooms?.length) return;
    const { data: msgs } = await sbClient.from('messages').select('*').order('created_at', { ascending: true }).limit(500);
    state.rooms = rooms.map(r => ({
      id: r.slug,
      sbId: r.id,
      folder: r.drive_path?.split('/').pop() || r.slug,
      topic: r.topic,
      status: r.status,
      context: '',
      conclusion: r.conclusion || '',
      exportedAt: r.exported_at,
      messages: (msgs || []).filter(m => m.room_id === r.id).map((m, idx) => ({
        seq: m.metadata?.seq || idx + 1,
        round: m.round,
        sender: m.sender,
        stance: m.stance,
        body: m.body,
        ts: (m.created_at || '').slice(0, 16).replace(/[-:]/g, '').replace('T', '-'),
        simulated: Boolean(m.metadata?.simulated),
      })),
    }));
    if (!state.rooms.some(r => r.id === state.activeRoomId)) state.activeRoomId = state.rooms[0].id;
    saveState();
    renderAll();
  }

  // Event Wiring
  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('.nav-tab').forEach(b => b.setAttribute('aria-selected', String(b === btn)));
      ['room', 'bridge', 'export', 'sync'].forEach(id => {
        $(`panel-${id}`).hidden = id !== target;
      });
      if (target === 'bridge') renderBridge();
      if (target === 'export') renderExport();
      if (target === 'sync') renderSetup();
    });
  });

  $('btnThemeToggle').addEventListener('click', () => {
    const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(next);
  });

  $('roomSelect').addEventListener('change', e => {
    state.activeRoomId = e.target.value;
    saveState();
    renderAll();
  });

  $('btnToggleNewRoom').addEventListener('click', () => {
    $('newRoomForm').hidden = !$('newRoomForm').hidden;
  });

  $('btnCreateRoom').addEventListener('click', async () => {
    const topic = $('newRoomTopic').value.trim();
    if (!topic) return toast('토론 주제를 입력해 주세요.');
    const slug = slugify($('newRoomSlug').value || topic);
    if (state.rooms.some(r => r.id === slug)) return toast(`이미 있는 slug입니다: ${slug}`);
    const context = $('newRoomContext').value.trim();
    const folder = `${fmtNow().slice(0, 8)}-${slug}`;
    const room = { id: slug, folder, topic, status: 'open', context, conclusion: '', exportedAt: null, messages: [] };
    if (sbClient && sbSession) {
      const { data, error } = await sbClient.from('rooms').insert({ slug, topic, status: 'open', drive_path: `ai-hub/01_rooms/${folder}` }).select().single();
      if (!error && data) room.sbId = data.id;
    }
    state.rooms.unshift(room);
    state.activeRoomId = slug;
    $('newRoomTopic').value = '';
    $('newRoomSlug').value = '';
    $('newRoomContext').value = '';
    $('newRoomForm').hidden = true;
    saveState();
    renderAll();
    toast(`새 토론방 생성: ${slug}`);
  });

  $('msgSender').addEventListener('change', renderRoomsBar);
  $('filterSender').addEventListener('change', renderTimeline);
  $('filterRound').addEventListener('change', renderTimeline);

  $('btnAppendMsg').addEventListener('click', async () => {
    const body = $('msgBody').value.trim();
    if (!body) return toast('발언 내용을 입력해 주세요.');
    const fn = await appendMsg($('msgSender').value, $('msgRound').value, $('msgStance').value, body, false);
    $('msgBody').value = '';
    toast(`추가 완료: ${fn}`);
  });

  $('btnSimRound').addEventListener('click', async () => {
    const r = activeRoom();
    const turns = [
      { sender: 'grok', round: 2, stance: '반론', body: `[예시] "${r.topic}"에서 가장 흔한 실패 원인은 규칙이 너무 복잡한 것입니다. 1주일 안에 검증 가능한 지표 1개만 남기세요.` },
      { sender: 'gpt', round: 2, stance: '실행', body: '[예시] 1단계: 핵심 목표 1줄 → 2단계: 하비서에게 일정/알림 1건 위임 → 3단계: 7일 후 02_decisions/ 회고.' },
      { sender: 'muse', round: 2, stance: '근거', body: '[예시] 추가 과금 0원 유지와 기존 도구(Drive·Gmail) 재사용이 장기 지속률에 가장 유리합니다.' },
      { sender: 'gemini', round: 3, stance: '합의', body: '[예시 종합] 최소 규칙으로 1주 실행 후 결론만 1회 Export하고, 실무는 하비서·뮤즈로 위임합니다.' },
    ];
    for (const t of turns) await appendMsg(t.sender, t.round, t.stance, t.body, true);
    toast('예시 R2~R3 발언 4건 추가됨');
  });

  $('btnResetDemo').addEventListener('click', () => {
    state = defaultState();
    saveState();
    renderAll();
    toast('예시 상태로 초기화 완료');
  });

  $('btnDecide').addEventListener('click', async () => {
    const room = activeRoom();
    if (room.exportedAt) return toast(`이미 확정·잠금 완료 (${room.exportedAt})`);
    const conclusion = $('decideConclusion').value.trim();
    if (!conclusion) return toast('최종 결론을 입력해 주세요.');
    const ts = fmtNow();
    room.status = 'decided';
    room.conclusion = conclusion;
    room.exportedAt = ts;
    const h = $('decideActionHabiseo').value.trim();
    const m = $('decideActionMuse').value.trim();
    if (h) state.tickets.unshift({ id: `t${Date.now()}h`, roomSlug: room.id, assignee: 'habiseo', title: h, status: 'pending' });
    if (m) state.tickets.unshift({ id: `t${Date.now()}m`, roomSlug: room.id, assignee: 'muse', title: m, status: 'pending' });
    $('decideActionHabiseo').value = '';
    $('decideActionMuse').value = '';
    saveState();
    renderAll();
    if (sbClient && sbSession && room.sbId) {
      await sbClient.from('rooms').update({ status: 'decided', conclusion, exported_at: new Date().toISOString() }).eq('id', room.sbId);
    }
    toast('결론 확정 & exported_at 잠금 완료');
  });

  ['bridgeTarget', 'bridgeRound'].forEach(id => $(id).addEventListener('change', renderBridge));
  $('btnCopyPrompt').addEventListener('click', () => copyText($('bridgePromptOut').textContent, '프롬프트'));
  $('btnAppendBridge').addEventListener('click', async () => {
    const body = $('bridgeReply').value.trim();
    if (!body) return toast('붙여넣은 답변이 비어 있습니다.');
    const fn = await appendMsg($('bridgeTarget').value, $('bridgeRound').value, $('bridgeStance').value, body, false);
    $('bridgeReply').value = '';
    toast(`브리지 답변 저장: ${fn}`);
  });

  $('btnAddTicket').addEventListener('click', () => {
    const title = $('newTicketTitle').value.trim();
    if (!title) return toast('티켓 제목을 입력하세요.');
    state.tickets.unshift({ id: `t${Date.now()}`, roomSlug: activeRoom().id, assignee: $('newTicketAssignee').value, title, status: 'pending' });
    $('newTicketTitle').value = '';
    saveState();
    renderExport();
    toast('실행 티켓 추가됨');
  });

  $('ticketList').addEventListener('change', e => {
    const id = e.target.dataset.ticketId;
    if (!id) return;
    const t = state.tickets.find(x => x.id === id);
    if (t) { t.status = e.target.checked ? 'done' : 'pending'; saveState(); renderExport(); }
  });

  $('btnCopyGmail').addEventListener('click', () => copyText($('gmailDigestOut').textContent, '[하비서] 메일'));
  $('btnCopySwarm').addEventListener('click', () => copyText($('swarmPromptOut').textContent, '/swarm 프롬프트'));
  $('btnCopySql').addEventListener('click', () => copyText($('sqlCodeOut').textContent, 'SQL 스키마'));

  $('btnDownloadMd').addEventListener('click', () => {
    const r = activeRoom();
    const md = `# ${r.topic}\n\n- slug: \`${r.id}\`\n- status: \`${r.status}\`\n- exported_at: \`${r.exportedAt || 'null'}\`\n\n## 발언 로그\n\n` +
      r.messages.map(m => `### ${msgFilename(m)} (${m.stance})\n\n${m.body}\n`).join('\n') +
      (r.conclusion ? `\n## 최종 결론\n\n${r.conclusion}\n` : '');
    downloadFile(`${r.folder}.md`, md, 'text/markdown;charset=utf-8');
    toast(`${r.folder}.md 다운로드`);
  });

  $('btnExportJson').addEventListener('click', () => {
    downloadFile('ai-hub-backup.json', JSON.stringify(state, null, 2), 'application/json;charset=utf-8');
    toast('JSON 백업 다운로드');
  });

  $('btnImportJson').addEventListener('click', () => $('fileImportJson').click());
  $('fileImportJson').addEventListener('change', e => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed.rooms) || !parsed.rooms.length) throw new Error('rooms 배열이 없습니다.');
        state = parsed;
        saveState();
        renderAll();
        toast('JSON 백업 복원 완료');
      } catch (err) { toast(`복원 실패: ${err.message}`); }
    };
    reader.readAsText(file);
    e.target.value = '';
  });

  $('btnSbConnect').addEventListener('click', async () => {
    const url = $('sbUrl').value.trim();
    const key = $('sbAnonKey').value.trim();
    if (!url || !key) return toast('Supabase URL과 Anon 키를 입력하세요.');
    if (key.includes('service_role')) return toast('보안상 service_role 키는 금지됩니다.');
    try { localStorage.setItem(SB_CFG_KEY, JSON.stringify({ url, key })); } catch {}
    await initSupabase(url, key, false);
  });

  $('btnSbClear').addEventListener('click', async () => {
    if (sbClient && sbChannel) await sbClient.removeChannel(sbChannel);
    sbClient = null; sbChannel = null; sbSession = null;
    try { localStorage.removeItem(SB_CFG_KEY); } catch {}
    $('sbUrl').value = ''; $('sbAnonKey').value = '';
    $('sbAuthBox').hidden = true;
    $('sbBadge').textContent = '미연결';
    $('sbBadge').className = 'status-tag';
    $('syncIndicator').classList.remove('is-live');
    $('syncLabel').textContent = '로컬 저장 모드';
    $('sbStatusMsg').textContent = '로컬 모드로 전환되었습니다.';
    toast('Supabase 연결 해제');
  });

  $('btnSbLogin').addEventListener('click', async () => {
    if (!sbClient) return toast('먼저 Supabase URL/키를 연결하세요.');
    const email = $('sbEmail').value.trim();
    if (!email) return toast('이메일을 입력하세요.');
    const { error } = await sbClient.auth.signInWithOtp({ email, options: { emailRedirectTo: window.location.href } });
    if (error) return toast(`로그인 메일 오류: ${error.message}`);
    toast('로그인 매직링크를 메일로 보냈습니다.');
  });

  // Boot
  initTheme();
  populateSelects();
  renderAll();
  const savedSb = loadSbCfg();
  if (savedSb?.url && savedSb?.key) {
    $('sbUrl').value = savedSb.url;
    $('sbAnonKey').value = savedSb.key;
    initSupabase(savedSb.url, savedSb.key, true);
  }
})();
