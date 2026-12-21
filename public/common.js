// Snø + lysslenge + WebSocket-tilkobling til rommet i ?rom=KODE
const ROOM = (new URLSearchParams(location.search).get('rom') || '').toUpperCase();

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

function connect(onState) {
  if (!ROOM) { location.href = '/'; return; }
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/?rom=${encodeURIComponent(ROOM)}`);
  ws.onmessage = e => { window.lastState = JSON.parse(e.data); onState(window.lastState); };
  ws.onclose = e => {
    if (e.code === 4004) {   // rommet finnes ikke (utløpt eller feil kode)
      document.getElementById('app').innerHTML =
        `<div style="margin:auto;text-align:center"><h1>Fant ikke rommet «${ROOM.replace(/[^A-Z]/g, '')}»</h1>
         <p>Rom slettes etter 12 timer uten aktivitet, eller hvis serveren startes på nytt.</p>
         <p><a href="/" style="color:var(--gold)">Tilbake til forsiden</a></p></div>`;
      return;
    }
    setTimeout(() => connect(onState), 1000);
  };
  window.send = obj => ws.readyState === 1 && ws.send(JSON.stringify(obj));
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
