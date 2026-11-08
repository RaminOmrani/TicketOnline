// Minimal stand-in for the AI assistant backend (aiassist.softmiliac.com), used by scripts/smoke-ai.mjs.
// POST /chat  → { reply }   (echoes the last user message plus the metadata it received)
// Usage: node scripts/mock-ai.mjs   (listens on PORT, default 4999)
import http from 'node:http';

const PORT = Number(process.env.PORT) || 4999;
const KEY = process.env.MOCK_AI_KEY || 'test-key';

http
  .createServer((req, res) => {
    if (req.method !== 'POST' || !req.url.startsWith('/chat')) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'not found' }));
    }
    const auth = req.headers.authorization || '';
    if (KEY && auth !== `Bearer ${KEY}` && req.headers['x-api-key'] !== KEY) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'unauthorized' }));
    }
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let body = {};
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'bad json' }));
      }
      const last = body.message || body.messages?.at(-1)?.content || '';
      const meta = body.metadata || {};
      const reply = `پاسخ آزمایشی برای «${last}» (شرکت: ${meta.company || '-'}، بخش: ${meta.department || '-'})`;
      console.log('[mock-ai]', JSON.stringify({ last, meta }));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ reply }));
    });
  })
  .listen(PORT, '127.0.0.1', () => console.log(`[mock-ai] listening on http://127.0.0.1:${PORT}/chat (key: ${KEY})`));
