// Snø + lysslenge + spillmotor som kjører helt i nettleseren

function decorate() {
  const snow = document.createElement('div');
  snow.className = 'snow';
  for (let i = 0; i < 50; i++) {
    const f = document.createElement('span');
    f.className = 'flake';
    f.textContent = Math.random() > .5 ? '❄' : '❅';
    f.style.left = Math.random() * 100 + 'vw';
    f.style.fontSize = 10 + Math.random() * 22 + 'px';
    f.style.animationDuration = 7 + Math.random() * 10 + 's';
    f.style.animationDelay = -Math.random() * 15 + 's';
    snow.appendChild(f);
  }
  document.body.prepend(snow);

  const lights = document.createElement('div');
  lights.className = 'lights';
  lights.innerHTML = '<i></i>'.repeat(30);
  document.body.prepend(lights);
}

// ===== Spillmotor i nettleseren (ingen server) =====
// Tilstanden ligger i localStorage. Host-panel og storskjerm må åpnes i samme nettleser (to vinduer/faner);
// de holder seg synkronisert via BroadcastChannel + storage-hendelser.
const KEY = 'julejeopardy-state-v1';
const SESSION_KEY = 'julejeopardy-session-v1';
const MAX_TEAMS = 8;
let DEFAULTS = null;
let SESSION_ID = null;
const chan = 'BroadcastChannel' in window ? new BroadcastChannel('julejeopardy') : null;

function freshState(teams) {
  return {
    phase: 'game',             // teams | game | podium
    podium: 0, reveal: 0, finished: false,
    teams: teams || [1, 2, 3].map(n => ({ name: `Lag ${n}`, score: 0, photo: null })),
    categories: DEFAULTS.categories.map(c => ({
      name: c.name,
      clues: c.clues.map(cl => ({ ...cl, used: false })),
    })),
    current: null,
  };
}

function loadState() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    if (s && s.teams && s.categories) return s;
  } catch (e) {}
  return null;
}
function saveState(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); }
  catch (e) { alert('Kunne ikke lagre (for lite plass i nettleseren). Prøv et mindre bilde.'); return false; }
  return true;
}

const int = v => (Number.isInteger(v) ? v : null);
const actions = {
  showTeams: s => { s.phase = 'teams'; s.reveal = 0; s.current = null; },
  revealNext: s => { if (s.reveal < s.teams.length) s.reveal++; else s.phase = 'game'; },
  revealPrev: s => { if (s.reveal > 0) s.reveal--; },
  startGame: s => { s.phase = 'game'; },
  openClue: (s, { c, r }) => {
    if (s.categories[int(c)]?.clues[int(r)]) s.current = { c, r, showAnswer: false, playing: false, nonce: 0 };
  },
  toggleAudio: s => { if (s.current) s.current.playing = !s.current.playing; },
  restartAudio: s => { if (s.current) { s.current.nonce++; s.current.playing = true; } },
  showAnswer: s => { if (s.current) s.current.showAnswer = true; },
  closeClue: s => {
    if (s.current) s.categories[s.current.c].clues[s.current.r].used = true;
    s.current = null;
    if (s.categories.every(c => c.clues.every(cl => cl.used))) actions.showPodium(s);
  },
  cancelClue: s => { s.current = null; },
  showPodium: s => { s.current = null; s.phase = 'podium'; s.podium = 0; },
  podiumNext: s => {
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
  addTeam: s => {
    if (s.teams.length < MAX_TEAMS) s.teams.push({ name: `Lag ${s.teams.length + 1}`, score: 0, photo: null });
  },
  removeTeam: (s, { team }) => {
    const i = int(team);
    if (s.teams.length <= 1 || !s.teams[i]) return;
    s.teams.splice(i, 1);
    s.reveal = Math.min(s.reveal, s.teams.length);
  },
  setPhoto: (s, { team, photo }) => {
    const t = s.teams[int(team)];
    if (t && typeof photo === 'string' && photo.startsWith('data:image/jpeg;base64,')) t.photo = photo;
  },
  removePhoto: (s, { team }) => { if (s.teams[int(team)]) s.teams[int(team)].photo = null; },
  reset: s => { Object.assign(s, freshState(s.teams.map(t => ({ name: t.name, score: 0, photo: t.photo })))); },
  newGame: s => {
    Object.assign(s, freshState(s.teams.map(t => ({ name: t.name, score: 0, photo: t.photo }))));
    s.phase = 'game';
  },
};

let onStateCb = null;
function notify() {
  window.lastState = loadState();
  if (window.lastState && onStateCb) onStateCb(window.lastState);
}

// Handlinger kan sendes fra både host og storskjerm (f.eks. Enter på storskjermen)
window.send = obj => {
  const { action, ...args } = obj;
  if (!Object.hasOwn(actions, action)) return;
  const s = loadState() || freshState();
  actions[action](s, args);
  if (!saveState(s)) return;
  chan && chan.postMessage('update');
  notify();
};

async function connect(onState) {
  onStateCb = onState;
  DEFAULTS = await (await fetch('questions.json')).json();
  const sessionResponse = await fetch('session-id', { cache: 'no-store' });
  if (!sessionResponse.ok) throw new Error('Kunne ikke hente spilløkten fra serveren.');
  SESSION_ID = await sessionResponse.text();
  if (localStorage.getItem(SESSION_KEY) !== SESSION_ID) {
    if (!saveState(freshState())) return;
    localStorage.setItem(SESSION_KEY, SESSION_ID);
  } else if (!loadState()) {
    saveState(freshState());
  }
  if (chan) chan.onmessage = notify;
  window.addEventListener('storage', e => { if (e.key === KEY) notify(); });
  notify();
}

decorate();

// Enter = neste, Backspace/venstre = tilbake (også pallavsløring)
document.addEventListener('keydown', e => {
  const s = window.lastState;
  if (!s || s.phase === 'game' || e.target.tagName === 'INPUT' ||
      (e.target.tagName === 'BUTTON' && s.phase !== 'podium')) return;
  const next = e.key === 'Enter' || e.key === 'ArrowRight' || e.key === ' ';
  const prev = e.key === 'Backspace' || e.key === 'ArrowLeft';
  if (!next && !prev) return;
  e.preventDefault();
  if (s.phase === 'podium') send({ action: next ? 'podiumNext' : 'podiumPrev' });
  else if (s.phase === 'teams') send({ action: next ? 'revealNext' : 'revealPrev' });
});
