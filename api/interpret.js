// POST {word, prev} -> {pos, roots, meaning, example, token} | {blocked:true}
const fs = require('fs');
const path = require('path');
const { allow, body, clip } = require('../lib/store');
const { sign } = require('../lib/sign');

const PROMPT = fs.readFileSync(path.join(__dirname, '..', 'lib', 'prompt.txt'), 'utf8').trim();
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.6-flash';
// 선택: 기본 모델이 바쁠 때 대신 쓸 모델 (Vercel 환경변수에 GEMINI_FALLBACK_MODEL 로 추가)
const FALLBACK = process.env.GEMINI_FALLBACK_MODEL || '';

const ATTEMPT_MS = 10000;  // 한 번 시도에 기다리는 최대 시간
const DEADLINE_MS = 26000; // 전체 제한 (vercel.json maxDuration 30초보다 짧게)
const FATAL = new Set([400, 401, 403, 404]); // 재시도해도 소용없는 설정 오류
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const OUTPUT = `---
[출력 지시 — 웹사이트 연동용]
위 원칙을 그대로 따르되, 출력은 [품사] [뜻] [예문] [언어적 연상] 네 가지만 쓴다. [발음] [사회문화적 해석] [제스처]는 쓰지 않는다. 사회문화적 맥락은 뜻을 만들 때 안에서만 고려하고 뜻에 자연스럽게 녹인다.
결과는 아래 키를 가진 JSON 객체 하나로만 답한다. 다른 글은 쓰지 않는다.
{"pos":"[품사]","roots":"[언어적 연상] 음절이나 조각별 연결고리를 한 줄로. 예: 김 김빠지다 · 하 한숨 \\"하...\\" · 민 민망하다","meaning":"[뜻] 1~2문장","example":"[예문] 40자 이내의 한 줄 구어체, 표제어를 그대로 포함"}
차단해야 하는 단어라면 {"blocked":true} 만 출력한다.`;

// Gemini 한 번 호출. 성공하면 {text}, 실패하면 {status}
async function once(model, task, ms) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY || '' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: task }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 1 },
      }),
      signal: ac.signal,
    });
    const j = await r.json();
    if (!r.ok) {
      console.error('gemini', model, r.status, JSON.stringify(j).slice(0, 500));
      return { status: r.status };
    }
    const text = (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
    return { text };
  } catch (e) {
    console.error('gemini fetch', model, e.name);
    return { status: e.name === 'AbortError' ? 'timeout' : 'network' };
  } finally {
    clearTimeout(timer);
  }
}

// 모델 답변 -> 저장용 객체. 형식이 어긋나면 null
function parse(text, w) {
  try {
    const v = JSON.parse(text.replace(/^[^{]*|[^}]*$/g, ''));
    if (v.blocked) return { blocked: true };
    const out = {
      word: w,
      pos: clip(v.pos, 12),
      roots: clip(v.roots, 160),
      meaning: clip(v.meaning, 240),
      example: clip(Array.isArray(v.examples) ? v.examples[0] : v.example, 140),
    };
    return out.meaning && out.example ? out : null;
  } catch (e) {
    return null;
  }
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ code: 'method' });
  const { word, prev } = body(req);
  const w = clip(word, 24);
  if (!w) return res.status(400).json({ code: 'empty' });
  try {
    if (!(await allow(req, 'ai', 20, 600))) return res.status(429).json({ code: 'rate_limited' });
  } catch (e) { /* storage down: still allow interpretation */ }

  const task = `${PROMPT}\n\n${OUTPUT}${prev ? `\n\n같은 단어에 이미 이런 해석이 있었다: "${clip(prev, 240)}". 이번에는 전혀 다른 연결고리에서 출발해 다른 현상을 만들어라.` : ''}\n\n[표제어] ${w}`;

  // 기본 모델 -> (있으면) 예비 모델 -> 기본 모델 순서로 최대 3번
  const plan = FALLBACK && FALLBACK !== MODEL ? [MODEL, FALLBACK, MODEL] : [MODEL, MODEL, MODEL];
  const t0 = Date.now();
  let last = 'timeout';

  for (let i = 0; i < plan.length; i++) {
    const left = DEADLINE_MS - (Date.now() - t0);
    if (left < 3000) break;
    const r = await once(plan[i], task, Math.min(ATTEMPT_MS, left));
    if (r.text !== undefined) {
      const out = parse(r.text, w);
      if (out && out.blocked) return res.json({ blocked: true });
      if (out) return res.json({ ...out, token: sign(out) });
      last = 'bad';
    } else {
      last = r.status;
      if (FATAL.has(last)) break;
      if (last === 429 && plan[i + 1] === plan[i]) break; // 같은 모델로 429 재시도는 무의미
    }
    if (i < plan.length - 1) await sleep(600);
  }

  if (last === 429) return res.status(429).json({ code: 'rate_limited' });
  if (last === 'bad' || FATAL.has(last)) return res.status(502).json({ code: last === 'bad' ? 'bad' : 'upstream' });
  res.status(503).json({ code: 'busy' }); // 503, 시간 초과, 네트워크 오류 등
};
