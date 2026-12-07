// GET -> {entries, views}   POST signed result -> new entry
const fs = require('fs');
const path = require('path');
const { redis, allow, body, keyOf, clip } = require('../lib/store');
const { verify } = require('../lib/sign');

const SEED = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'lib', 'seed.json'), 'utf8'));

async function ensureSeed() {
  // SETNX makes seeding happen once, even with parallel first requests.
  if (!(await redis('SETNX', 'seeded', '1'))) return;
  for (const e of SEED) {
    const { seedViews, ...entry } = e;
    await redis('HSET', 'words', e.id, JSON.stringify(entry));
    if (seedViews) await redis('HINCRBY', 'views', keyOf(e.word), seedViews);
  }
}

module.exports = async (req, res) => {
  try {
    if (req.method === 'GET') {
      await ensureSeed();
      const [w, v] = await Promise.all([redis('HVALS', 'words'), redis('HGETALL', 'views')]);
      const views = {};
      for (let i = 0; i < (v || []).length; i += 2) views[v[i]] = +v[i + 1] || 0;
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ entries: (w || []).map((s) => JSON.parse(s)), views });
    }
    if (req.method === 'POST') {
      const r = body(req);
      const out = {
        word: clip(r.word, 24),
        pos: clip(r.pos, 12),
        roots: clip(r.roots, 160),
        meaning: clip(r.meaning, 240),
        example: clip(Array.isArray(r.examples) ? r.examples[0] : r.example, 140),
      };
      if (!out.word || !verify(out, r.token)) return res.status(400).json({ code: 'invalid' });
      if (!(await allow(req, 'save', 30, 600))) return res.status(429).json({ code: 'rate_limited' });
      const id = 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const lang = /[ㄱ-ㆎ가-힣]/.test(out.word) ? 'ko' : 'en';
      const entry = { id, word: out.word, lang, pos: out.pos, roots: out.roots, meaning: out.meaning, examples: [out.example], createdAt: Date.now() };
      await redis('HSET', 'words', id, JSON.stringify(entry));
      return res.json(entry);
    }
    res.status(405).json({ code: 'method' });
  } catch (e) {
    console.error(e);
    res.status(500).json({ code: 'server' });
  }
};
