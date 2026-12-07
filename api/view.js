// POST {key} -> {views}
const { redis, allow, body, keyOf } = require('../lib/store');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ code: 'method' });
  const k = keyOf(body(req).key).slice(0, 48);
  if (!k) return res.status(400).json({ code: 'empty' });
  try {
    if (!(await redis('HEXISTS', 'views', k)) && !(await redis('HVALS', 'words')).some((s) => keyOf(JSON.parse(s).word) === k))
      return res.status(404).json({ code: 'unknown' });
    if (!(await allow(req, 'view', 120, 600))) return res.status(429).json({ code: 'rate_limited' });
    res.json({ views: await redis('HINCRBY', 'views', k, 1) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ code: 'server' });
  }
};
