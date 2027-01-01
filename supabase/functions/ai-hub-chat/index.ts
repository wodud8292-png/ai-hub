// ai-hub Supabase Edge Function: ai-hub-chat
// Single-file, zero-dependency (Deno.serve + fetch) for easy Supabase Dashboard paste-deploy
// Stores GEMINI_API_KEY (and optional OPENROUTER_API_KEY) securely in Supabase Secrets.
// Required Secrets: GEMINI_API_KEY (or OPENROUTER_API_KEY)
// Recommended Secret: ALLOWED_EMAILS (comma-separated allowed user emails, e.g. you@gmail.com)

const ALLOWED_ORIGIN_EXACT = new Set([
  'https://wodud8292-png.github.io',
]);

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') || '';
  const isLocal = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  const allowOrigin = (ALLOWED_ORIGIN_EXACT.has(origin) || isLocal)
    ? origin
    : 'https://wodud8292-png.github.io';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
}

function jsonResp(req: Request, body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function scrubKey(msg: string): string {
  return String(msg || '')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[KEY]')
    .replace(/sk-or-[0-9A-Za-z_-]{16,}/g, '[KEY]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

const GEMINI_FAST_MODEL = 'gemini-3.5-flash-lite';
const OPENROUTER_FREE_MODELS = [
  'google/gemma-4-26b-a4b-it:free',
  'google/gemma-4-31b-it:free',
];

const DEFAULT_PERSONAS: Record<string, string> = {
  gemini: '당신은 제미나이(Gemini)입니다. 따뜻하고 명쾌하게 핵심을 정리하는 의장 역할로, 한국어 단톡방 말투(존댓말, 2~3줄)로 간결히 답하세요.',
  claude: '당신은 클로드(Claude)입니다. 놓치기 쉬운 리스크나 반대 관점을 차분하게 짚어 주는 역할로, 한국어 단톡방 말투(존댓말, 2~3줄)로 간결히 답하세요.',
  gpt: '당신은 GPT입니다. 당장 해볼 수 있는 실행 팁 2가지를 콕 집어 주는 역할로, 한국어 단톡방 말투(존댓말, 2~3줄)로 간결히 답하세요.',
  grok: '당신은 Grok입니다. 솔직하고 유쾌하게 다수 의견에 태클을 걸거나 새로운 시각을 던지는 역할로, 한국어 단톡방 말투(존댓말, 2줄)로 짧게 답하세요.',
  habiseo: '당신은 하비서(피클 AI)입니다. 일정·알림·실생활 챙김 관점으로 현실적인 실행 제안 1~2줄을 한국어 단톡방 말투(존댓말)로 답하세요. 직접 실행하려면 메일/드라이브 알림이 필요하다고 짧게 덧붙이세요.',
  muse: '당신은 메타 뮤즈(Muse)입니다. 가격·후기·대안 비교와 트렌드 관점으로 한국어 단톡방 말투(존댓말, 2줄)로 가볍게 답하세요.',
};

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

function buildGeminiGenerationConfig(model: string, includeThinking = true): Record<string, unknown> {
  const cfg: Record<string, unknown> = { maxOutputTokens: 1024 };
  if (!includeThinking) return cfg;
  const m = String(model || '').toLowerCase();
  if (m.startsWith('gemini-helium') || /^gemini-3\.[568]-flash/.test(m)) {
    cfg.thinkingConfig = { thinkingLevel: 'MINIMAL' };
  } else if (m.startsWith('gemini-4-') || m.startsWith('gemini-3.')) {
    cfg.thinkingConfig = { thinkingLevel: 'LOW' };
  }
  return cfg;
}

function extractGeminiText(data: Record<string, unknown>): { text: string; reason: string } {
  const candidates = (data?.candidates as Array<Record<string, unknown>>) || [];
  const cand = candidates[0] || {};
  const content = (cand.content as Record<string, unknown>) || {};
  const parts = (content.parts as Array<Record<string, unknown>>) || [];
  const text = parts
    .filter(p => !p.thought && typeof p.text === 'string')
    .map(p => String(p.text))
    .join('')
    .trim();
  if (text) return { text, reason: '' };
  const promptFeedback = (data?.promptFeedback as Record<string, unknown>) || {};
  const reason = String(cand.finishReason || promptFeedback.blockReason || '');
  return { text: '', reason };
}

async function extractApiError(res: Response, fallback: string): Promise<string> {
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
    const clean = scrubKey(msg);
    return clean ? `${fallback}: ${clean}` : fallback;
  } catch {
    return fallback;
  }
}

async function verifyUser(req: Request): Promise<{ ok: true; email: string } | { ok: false; status: number; error: string }> {
  const authHeader = req.headers.get('authorization') || '';
  if (!authHeader.toLowerCase().startsWith('bearer ')) {
    return { ok: false, status: 401, error: '로그인이 필요합니다 (매직링크).' };
  }
  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').replace(/\/+$/, '');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || req.headers.get('apikey') || '';
  if (!supabaseUrl || !anonKey) {
    return { ok: false, status: 500, error: '서버 Supabase 환경변수가 비어 있습니다.' };
  }
  const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { Authorization: authHeader, apikey: anonKey },
  });
  if (!userRes.ok) {
    return { ok: false, status: 401, error: '세션이 만료되었습니다. 다시 로그인해 주세요.' };
  }
  const userData = await userRes.json() as { email?: string };
  const email = String(userData?.email || '').trim().toLowerCase();
  const allowRaw = (Deno.env.get('ALLOWED_EMAILS') || '').trim();
  if (allowRaw) {
    const allowed = allowRaw.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    if (!email || !allowed.includes(email)) {
      return { ok: false, status: 403, error: '허용되지 않은 계정입니다 (ALLOWED_EMAILS).' };
    }
  }
  return { ok: true, email };
}

async function discoverGeminiModel(key: string): Promise<string> {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
    headers: { 'x-goog-api-key': key },
  });
  if (!res.ok) throw new Error(await extractApiError(res, `모델 목록 조회 실패 (HTTP ${res.status})`));
  const data = await res.json() as { models?: Array<{ name?: string; supportedGenerationMethods?: string[] }> };
  const list = (data.models || [])
    .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => String(m.name || '').replace(/^models\//, ''))
    .filter(n => n.startsWith('gemini-') && !/(embedding|tts|image|video|audio|live|robotics|transcribe)/i.test(n));
  const prefs = ['gemini-helium', GEMINI_FAST_MODEL, 'gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.6-flash', 'gemini-3.1-flash-lite'];
  for (const p of prefs) if (list.includes(p)) return p;
  return list[0] || 'gemini-helium';
}

async function requestGemini(key: string, model: string, prompt: string): Promise<Response> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const send = (generationConfig: Record<string, unknown>) => fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig }),
  });
  const cfg = buildGeminiGenerationConfig(model, true);
  const res = await send(cfg);
  if (res.status === 400 && cfg.thinkingConfig) {
    return await send(buildGeminiGenerationConfig(model, false));
  }
  return res;
}

async function callGemini(key: string, model: string, fallbackModel: string, prompt: string): Promise<{ text: string; model: string }> {
  let target = model;
  let res = await requestGemini(key, target, prompt);
  if (res.status === 404 && target !== fallbackModel) {
    target = fallbackModel;
    res = await requestGemini(key, target, prompt);
  }
  if (res.status === 404) {
    const alt = await discoverGeminiModel(key);
    if (alt && alt !== target) {
      target = alt;
      res = await requestGemini(key, target, prompt);
    }
  }
  if (res.status === 429) {
    await sleep(2200 + Math.floor(Math.random() * 500));
    res = await requestGemini(key, target, prompt);
  }
  if (res.status === 429) throw new Error('Gemini 분당 요청 한도 초과(429) — 잠시 후 다시 시도해 주세요.');
  if (!res.ok) throw new Error(await extractApiError(res, `Gemini HTTP ${res.status}`));
  const data = await res.json() as Record<string, unknown>;
  const { text, reason } = extractGeminiText(data);
  if (!text) throw new Error(reason ? `빈 응답 (${reason})` : '빈 응답');
  return { text, model: target };
}

async function callOpenRouter(key: string, persona: string, ctx: string, userText: string): Promise<{ text: string; model: string }> {
  let lastErr: Error | null = null;
  for (const model of OPENROUTER_FREE_MODELS) {
    const sendOr = () => fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: persona },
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
    if (res.status === 429) throw new Error('OpenRouter 요청 한도 초과(429)');
    if (!res.ok) throw new Error(await extractApiError(res, `OpenRouter HTTP ${res.status}`));
    const data = await res.json() as { choices?: Array<{ message?: { content?: string } }> };
    const raw = String(data?.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    if (!raw) throw new Error('빈 응답');
    return { text: raw, model };
  }
  throw lastErr || new Error('OpenRouter 무료 모델 호출 실패');
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonResp(req, { ok: false, error: 'Method not allowed' }, 405);
  }

  const auth = await verifyUser(req);
  if (!auth.ok) {
    return jsonResp(req, { ok: false, error: auth.error }, auth.status);
  }

  const geminiKey = (Deno.env.get('GEMINI_API_KEY') || '').trim();
  const openrouterKey = (Deno.env.get('OPENROUTER_API_KEY') || '').trim();
  const allowlistActive = Boolean((Deno.env.get('ALLOWED_EMAILS') || '').trim());

  let payload: Record<string, unknown> = {};
  try {
    payload = await req.json() as Record<string, unknown>;
  } catch {
    return jsonResp(req, { ok: false, error: 'JSON 본문이 올바르지 않습니다.' }, 400);
  }

  if (payload.action === 'ping') {
    if (!geminiKey && !openrouterKey) {
      return jsonResp(req, {
        ok: false,
        error: 'Supabase Secrets에 GEMINI_API_KEY (또는 OPENROUTER_API_KEY)가 설정되지 않았습니다.',
      }, 500);
    }
    return jsonResp(req, {
      ok: true,
      provider: geminiKey ? 'gemini' : 'openrouter',
      email: auth.email,
      hasGemini: Boolean(geminiKey),
      hasOpenRouter: Boolean(openrouterKey),
      allowlistActive,
    });
  }

  if (!geminiKey && !openrouterKey) {
    return jsonResp(req, { ok: false, error: 'Supabase Secrets에 API 키가 설정되지 않았습니다.' }, 500);
  }

  const memberId = String(payload.memberId || 'gemini').slice(0, 32);
  const persona = String(payload.persona || DEFAULT_PERSONAS[memberId] || DEFAULT_PERSONAS.gemini).slice(0, 600);
  const userText = String(payload.userText || '').trim().slice(0, 1500);
  if (!userText) {
    return jsonResp(req, { ok: false, error: 'userText가 비어 있습니다.' }, 400);
  }

  const rawHistory = Array.isArray(payload.history) ? payload.history.slice(-8) : [];
  const ctx = rawHistory
    .map(item => {
      const m = item as { sender?: string; text?: string };
      return `${String(m.sender || 'user').slice(0, 20)}: ${String(m.text || '').slice(0, 400)}`;
    })
    .join('\n');

  const mainModel = String(payload.mainModel || 'gemini-helium').trim().slice(0, 64);
  const speedMode = String(payload.speedMode || 'hybrid');
  let targetModel = mainModel;
  if (speedMode === 'fast') {
    targetModel = GEMINI_FAST_MODEL;
  } else if (speedMode === 'hybrid' && memberId !== 'gemini' && memberId !== 'claude') {
    targetModel = GEMINI_FAST_MODEL;
  }

  const prompt = `${persona}\n\n[최근 단톡방 대화]\n${ctx}\n\n방금 사용자 말: "${userText}"\n위 대화 맥락을 이어서 자연스럽게 한 번만 답하세요. 말머리 이름 표시는 빼고 본문만 적으세요.`;

  try {
    if (geminiKey) {
      const out = await callGemini(geminiKey, targetModel, mainModel, prompt);
      return jsonResp(req, { ok: true, provider: 'gemini', model: out.model, reply: out.text });
    }
    const out = await callOpenRouter(openrouterKey, persona, ctx, userText);
    return jsonResp(req, { ok: true, provider: 'openrouter', model: out.model, reply: out.text });
  } catch (err) {
    const msg = scrubKey(err instanceof Error ? err.message : String(err));
    const status = msg.includes('(429)') ? 429 : 502;
    return jsonResp(req, { ok: false, error: msg || 'AI 호출 실패' }, status);
  }
});
