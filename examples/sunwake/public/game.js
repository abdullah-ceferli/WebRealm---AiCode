import { api, Controls, Loop, clamp, overlap } from '/webrealm.js';
import { Ocean } from './ocean.js';

const $ = id => document.getElementById(id);
const stage = $('stage'), play = $('play');
const ocean = new Ocean($('water'), $('world'));
const controls = new Controls(stage);
window.addEventListener('resize', () => controls.clear());
const count = n => n.toLocaleString('en-US');
const game = {};
let state = 'loading', time = 0, view, best = 0, baseCourse, redraw = true;
try { best = Number(localStorage.getItem('sunwake.best')) || 0; } catch {}
$('best').textContent = count(best);

function choose(mode) {
  view = ocean.mesh ? mode : '2D';
  redraw = true;
  $('camera').disabled = view !== '3D';
  $('flat').setAttribute('aria-pressed', String(view === '2D'));
  $('perspective').setAttribute('aria-pressed', String(view === '3D'));
  controls.clear();
}
function announce(message) {
  const label = $('view-label');
  label.textContent = message;
  label.animate([{opacity:1},{opacity:1,offset:.68},{opacity:0}],1200);
}
$('camera').onclick = () => {
  ocean.high = !ocean.high;
  const label = ocean.high ? 'High' : 'Chase';
  $('camera').querySelector('span').textContent = label;
  $('camera').setAttribute('aria-label', 'Camera: ' + label + '. Switch to ' + (ocean.high ? 'Chase' : 'High'));
  redraw = true;
  announce(label + ' camera');
};
$('world').addEventListener('webglcontextlost', () => {
  choose('2D');
  $('perspective').disabled = true;
  announce('2D view · WebGL paused');
});
$('world').addEventListener('webglcontextrestored', () => {
  $('perspective').disabled = !ocean.mesh;
  redraw = true;
});
choose('3D');
$('perspective').disabled = !ocean.mesh;
if (!ocean.mesh) $('perspective').title = 'This browser needs WebGL for 3D';
$('flat').onclick = () => choose('2D');
$('perspective').onclick = () => choose('3D');
new ResizeObserver(() => { ocean.resize(); redraw = true; }).observe(stage);

function display(next, button = '', heading = '', detail = '') {
  state = next;
  redraw = true;
  stage.dataset.state = state;
  $('pause').disabled = state !== 'running';
  play.hidden = !button;
  play.disabled = false;
  play.querySelector('span').textContent = button;
  $('message').classList.toggle('visible', Boolean(heading));
  $('eyebrow').textContent = next === 'ended' ? 'Run report' : 'Sunwake';
  $('title').textContent = heading;
  $('detail').textContent = detail;
  controls.clear();
}

function hud() {
  const points = Math.floor(game.distance) + game.gems * game.course.bonus;
  $('score').textContent = String(points).padStart(6, '0');
  $('meters').textContent = count(Math.floor(game.distance));
  $('progress').style.width = 100 * game.distance / game.course.distance + '%';
  for (const [i, item] of [...$('hull').children].entries()) item.classList.toggle('lost', i >= game.hull);
  $('hull').setAttribute('aria-label', game.hull + ' remaining');
}

function reset() {
  Object.assign(game, { x:0, vx:0, distance:0, gems:0, course:{ ...baseCourse, rows:baseCourse.rows.map(row=>({...row})) }, hull:baseCourse.hull });
  $('hull').replaceChildren(...Array.from({length: game.hull}, () => document.createElement('i')));
  $('distance').textContent = ' / ' + count(baseCourse.distance) + ' m';
  hud();
}

function start() {
  if (state === 'failed') return location.reload();
  if (!['ready','ended','paused'].includes(state)) return;
  if (state === 'ended') reset();
  play.blur();
  display('running');
}

async function finish() {
  display('saving', '', 'Finishing…');
  try {
    const result = await api('/api/finish', { distance:Math.floor(game.distance), gems:game.gems },
      { signal: globalThis.AbortSignal?.timeout?.(7000) });
    best = Math.max(best,result.score);
    $('best').textContent = count(best);
    try { localStorage.setItem('sunwake.best', String(best)); } catch {}
    display('ended','Race again',result.complete ? 'Finish line!' : 'Hull breached',
      count(result.score) + ' points  ·  ' + game.gems + ' crystals  ·  ' + count(Math.floor(game.distance)) + ' m');
  } catch {
    display('ended','Race again','Score unavailable','Check your AICode server and try again.');
  }
}

function pause() {
  if (state === 'running') display('paused','Resume','Paused','Steer around the red buoys and collect crystals.');
}
$('pause').onclick = pause;
play.onclick = start;
async function fullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.querySelector('main').requestFullscreen();
  } catch { $('expand').disabled = true; }
}
$('expand').onclick = fullscreen;
if (!document.fullscreenEnabled) $('expand').hidden = true;
window.addEventListener('keydown', e => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'KeyP' || (e.code === 'Space' && !e.target.closest('button'))) {
    e.preventDefault();
    if (state === 'running') pause(); else start();
  } else if (e.code === 'Enter' && !e.target.closest('button')) start();
  else if (e.code === 'KeyC') $('camera').click();
  else if (e.code === 'KeyF') fullscreen();
  else if (e.code === 'Escape') pause();
});
window.addEventListener('blur', pause);
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

function update(dt) {
  if (state === 'running' || state === 'ready') time += dt;
  if (state !== 'running') return;
  const target = controls.pointer ? clamp((controls.pointer.x - .5) * 23, -8.7, 8.7) : null;
  const desired = target === null ? controls.axis * 18 : clamp((target-game.x)*10,-21,21);
  game.vx += (desired-game.vx) * (1-Math.exp(-16*dt));
  game.x = clamp(game.x+game.vx*dt,-8.7,8.7);
  game.distance = Math.min(game.course.distance, game.distance + dt*(30+18*game.distance/game.course.distance));
  for (const row of game.course.rows) {
    if (Math.abs(row.z-game.distance) > 3) continue;
    if (!row.taken && overlap(game.x,game.distance,1.28,row.gem*3.55,row.z,1.1)) {
      row.taken = true;
      game.gems++;
      $('score').animate([{color:'#55ffed',transform:'scale(1.08)'},{color:'white',transform:'scale(1)'}],260);
    }
    if (!row.hit && overlap(game.x,game.distance,1.28,row.rock*3.55,row.z,1.35)) {
      row.hit = true;
      game.hull--;
      $('flash').animate([{opacity:1},{opacity:0}],430);
    }
  }
  hud();
  if (game.hull <= 0 || game.distance >= game.course.distance) finish();
}

try {
  baseCourse = await api('/api/course');
  reset();
  display('ready','Start run');
  let idleTime = 0;
  new Loop(update, (_, elapsed) => {
    idleTime += elapsed;
    if (state === 'ready' && !redraw && idleTime < 1/30) return;
    idleTime = 0;
    if (redraw || state === 'running' || state === 'ready') {
      ocean.render(game,time,view);
      redraw = false;
    }
  }).start();
} catch (error) {
  console.error(error);
  display('failed','Retry','Course unavailable','Run this project with WebRealm dev.');
}
