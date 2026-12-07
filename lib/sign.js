// Signs AI results so /api/words only archives text that /api/interpret actually produced.
const crypto = require('crypto');
const SECRET = process.env.ARCHIVE_SECRET || process.env.GEMINI_API_KEY || 'dev';

const payload = (r) => JSON.stringify([r.word, r.pos, r.roots, r.meaning, r.example]);
const sign = (r) => crypto.createHmac('sha256', SECRET).update(payload(r)).digest('hex');
const verify = (r, token) => {
  const a = Buffer.from(sign(r)), b = Buffer.from(String(token || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

module.exports = { sign, verify };
