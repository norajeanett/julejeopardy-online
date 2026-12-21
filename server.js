const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 });

const defaults = JSON.parse(fs.readFileSync(path.join(__dirname, 'questions.json'), 'utf8'));

const MAX_TEAMS = 8;
const MAX_ROOMS = 500;
const ROOM_TTL_MS = 12 * 60 * 60 * 1000;   // rom ryddes bort etter 12 timer uten aktivitet
const MAX_PHOTO_BYTES = 800 * 1024;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';   // uten I og O, så koden er lett å lese opp

// ===== Rom =====
// Hvert rom har sin egen spilltilstand og sine egne lagbilder (kun i minnet – ingenting lagres på disk).
const rooms = new Map();

function newCode() {
  for (let n = 0; n < 50; n++) {
    let code = '';
    for (let i = 0; i < 4; i++) code += CODE_CHARS[crypto.randomInt(CODE_CHARS.length)];
    if (!rooms.has(code)) return code;
  }
  return null;
}

function freshState(teams) {
  return {
    phase: 'teams',            // teams | game | podium
    podium: 0,                 // antall plasser avslørt på pallen
    reveal: 0,                 // antall lag avslørt
    finished: false,
    honorary: null,
    teams: teams || [1, 2, 3].map(n => ({ name: `Lag ${n}`, score: 0, photo: null })),
    categories: defaults.categories.map(c => ({
      name: c.name,
      clues: c.clues.map(cl => ({ ...cl, used: false })),
    })),
    current: null,             // { c, r, showAnswer }
  };
}

function createRoom() {
  if (rooms.size >= MAX_ROOMS) return null;
  const code = newCode();
  if (!code) return null;
  const room = { code, state: freshState(), photos: [], ver: 0, touched: Date.now() };
  rooms.set(code, room);
  return room;
}

const getRoom = code => rooms.get(String(code || '').toUpperCase().slice(0, 4));

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) if (now - room.touched > ROOM_TTL_MS) rooms.delete(code);
}, 10 * 60 * 1000).unref();

// Lagbilder: ligger i minnet, og lagets `photo` i tilstanden er en versjonert URL (så nettleseren henter på nytt ved endring)
function refreshPhotos(room) {
  room.state.teams.forEach((t, i) => {
    t.photo = room.photos[i] ? `/api/rooms/${room.code}/team/${i}/photo?v=${++room.ver}` : null;
  });
}

function broadcast(room) {
  const msg = JSON.stringify(room.state);
  for (const ws of wss.clients) if (ws.room === room && ws.readyState === 1) ws.send(msg);
}

// ===== Handlinger =====
const int = v => (Number.isInteger(v) ? v : null);

const actions = {
  showTeams: s => { s.phase = 'teams'; s.reveal = 0; s.current = null; },
  revealNext: s => { if (s.reveal < s.teams.length) s.reveal++; else s.phase = 'game'; },
  revealPrev: s => { if (s.reveal > 0) s.reveal--; },
  startGame: s => { s.phase = 'game'; },
  openClue: (s, { c, r }) => {
    const clue = s.categories[int(c)]?.clues[int(r)];
    if (clue) s.current = { c, r, showAnswer: false, playing: false, nonce: 0 };
  },
  toggleAudio: s => { if (s.current) s.current.playing = !s.current.playing; },
  restartAudio: s => { if (s.current) { s.current.nonce++; s.current.playing = true; } },
  showAnswer: s => { if (s.current) s.current.showAnswer = true; },
  closeClue: s => {
    if (s.current) s.categories[s.current.c].clues[s.current.r].used = true;
    s.current = null;
    if (s.categories.every(c => c.clues.every(cl => cl.used))) actions.showPodium(s);   // siste luke → pall
  },
  cancelClue: s => { s.current = null; },
  showPodium: s => { s.current = null; s.phase = 'podium'; s.podium = 0; },
  podiumNext: s => {   // trinn = antall plasseringer (delt plass teller som én) + taperlaget hvis de ikke alt står på pallen
    const tc = new Set(s.teams.map(t => t.score)).size;
    if (s.podium < Math.min(3, tc) + (tc > 3 ? 1 : 0)) s.podium++;
  },
  podiumPrev: s => { if (s.podium > 0) s.podium--; },
  points: (s, { team, delta }) => {
    const t = s.teams[int(team)];
    if (t && Number.isFinite(delta)) t.score += Math.max(-1000, Math.min(1000, Math.trunc(delta)));
  },
  renameTeam: (s, { team, name }) => {
    const t = s.teams[int(team)];
    if (t) t.name = String(name).trim().slice(0, 30) || t.name;
  },
  toggleFinish: s => {
    s.finished = !s.finished;
    if (s.finished) actions.showPodium(s); else s.phase = 'game';
  },
  // Handlinger som også rører bildene trenger tilgang til rommet
  addTeam: (s, _, room) => {
    if (s.teams.length >= MAX_TEAMS) return;
    s.teams.push({ name: `Lag ${s.teams.length + 1}`, score: 0, photo: null });
    refreshPhotos(room);
  },
  removeTeam: (s, { team }, room) => {
    const i = int(team);
    if (s.teams.length <= 1 || !s.teams[i]) return;
    s.teams.splice(i, 1); room.photos.splice(i, 1);
    s.reveal = Math.min(s.reveal, s.teams.length);
    refreshPhotos(room);
  },
  removePhoto: (s, { team }, room) => {
    const i = int(team);
    if (!s.teams[i]) return;
    room.photos[i] = null;
    refreshPhotos(room);
  },
  reset: (s, _, room) => {   // nullstill poeng og brett, men behold lag og bilder
    const names = s.teams.map(t => ({ name: t.name, score: 0, photo: null }));
    room.state = freshState(names);
    refreshPhotos(room);
  },
};

server.on('upgrade', (req, socket, head) => {
  const room = getRoom(new URL(req.url, 'http://x').searchParams.get('rom'));
  wss.handleUpgrade(req, socket, head, ws => {
    if (!room) return ws.close(4004, 'Rommet finnes ikke');
    ws.room = room;
    room.touched = Date.now();
    ws.send(JSON.stringify(room.state));
    ws.on('message', raw => {
      try {
        const { action, ...args } = JSON.parse(raw);
        if (!Object.hasOwn(actions, action)) return;
        room.touched = Date.now();
        actions[action](room.state, args, room);
        broadcast(room);
      } catch (e) { console.error(e.message); }
    });
  });
});

// ===== HTTP =====
app.disable('x-powered-by');

app.post('/api/rooms', (req, res) => {
  const room = createRoom();
  if (!room) return res.status(503).json({ error: 'Kunne ikke lage nytt rom akkurat nå. Prøv igjen senere.' });
  res.json({ code: room.code });
});

app.get('/api/rooms/:code', (req, res) => {
  const room = getRoom(req.params.code);
  if (!room) return res.status(404).json({ error: 'Fant ikke rommet' });
  res.json({ code: room.code });
});

app.get('/api/rooms/:code/team/:i/photo', (req, res) => {
  const room = getRoom(req.params.code);
  const buf = room && room.photos[Number(req.params.i)];
  if (!buf) return res.sendStatus(404);
  res.set({ 'Content-Type': 'image/jpeg', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'public, max-age=86400' });
  res.send(buf);
});

// Klienten skalerer ned og sender JPEG. Vi sjekker størrelse og at det faktisk er en JPEG.
app.post('/api/rooms/:code/team/:i/photo',
  express.raw({ type: 'image/jpeg', limit: MAX_PHOTO_BYTES }),
  (req, res) => {
    const room = getRoom(req.params.code);
    const i = Number(req.params.i);
    if (!room || !room.state.teams[i]) return res.sendStatus(404);
    const b = req.body;
    if (!Buffer.isBuffer(b) || b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return res.status(400).json({ error: 'Ikke en JPEG' });
    room.photos[i] = b;
    room.touched = Date.now();
    refreshPhotos(room);
    broadcast(room);
    res.sendStatus(204);
  });

app.use((err, req, res, next) => {   // f.eks. for stort bilde
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Bildet er for stort' });
  console.error(err.message);
  res.sendStatus(err.status || 500);
});

app.use(express.static(path.join(__dirname, 'public')));

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Jule-Jeopardy: http://localhost:${PORT}`));
