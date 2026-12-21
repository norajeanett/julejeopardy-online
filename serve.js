// Enkel statisk filserver for lokal bruk (ingen avhengigheter). Spillet selv kjører i nettleseren.
const http = require('http'), fs = require('fs'), path = require('path');
const sessionId = require('crypto').randomUUID();
const root = path.join(__dirname, 'public');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.mp3': 'audio/mpeg', '.png': 'image/png' };

http.createServer((req, res) => {
  let p = new URL(req.url, 'http://x').pathname;
  if (p === '/session-id') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(sessionId);
  }
  p = decodeURIComponent(p);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(root, p);
  if (!file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Ikke funnet'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(process.env.PORT || 3000, () => console.log(`Jule-Jeopardy: http://localhost:${process.env.PORT || 3000}`));
