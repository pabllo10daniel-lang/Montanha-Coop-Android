import './style.css';
import { MountainGame } from './game';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const menu = $('menu');
const hud = $('hud');
const nameInput = $('player-name') as HTMLInputElement;
const roomInput = $('room-code') as HTMLInputElement;
const playButton = $('play') as HTMLButtonElement;
const leaveButton = $('leave') as HTMLButtonElement;
const cameraButton = $('camera-mode') as HTMLButtonElement;
const copyButton = $('copy-room') as HTMLButtonElement;
const toast = $('toast');
const muteButton = $('mute-audio') as HTMLButtonElement;
const victory = $('victory');
const restartButton = $('restart');
const timerLabel = $('timer');
const timerEnabled = $('timer-enabled') as HTMLInputElement;
let startedAt = 0;
let timerFrame = 0;
let game: MountainGame | null = null;
let toastTimer = 0;

function notify(message: string) {
  toast.textContent = message;
  toast.classList.remove('hidden');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toast.classList.add('hidden'), 2600);
}

copyButton.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(roomInput.value.trim().toUpperCase());
    notify('Código da sala copiado!');
  } catch {
    roomInput.select();
    notify('Selecione e copie o código da sala.');
  }
});

playButton.addEventListener('click', () => {
  if (game) return;
  const playerName = nameInput.value.trim().slice(0, 16) || 'Escalador';
  const room = roomInput.value.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12) || 'PICO-01';
  roomInput.value = room;
  menu.classList.add('hidden');
  hud.classList.remove('hidden');
  $('hud-room').textContent = room;
  cameraButton.textContent = 'CÂMERA · 1ª PESSOA';
  muteButton.dataset.muted = 'false'; muteButton.textContent = 'ÁUDIO · ON';
  startedAt = performance.now();
  timerLabel.classList.toggle('hidden', !timerEnabled.checked);
  window.clearInterval(timerFrame);
  if (timerEnabled.checked) {
    timerFrame = window.setInterval(() => {
      const seconds = Math.floor((performance.now() - startedAt) / 1000);
      timerLabel.textContent = `${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
    }, 500);
  }
  game = new MountainGame({
    container: $('game'),
    name: playerName,
    room,
    onStatus: (state, count) => {
      $('connection-label').textContent = state;
      $('connection-dot').className = state === 'Conectado' ? 'online' : state === 'Conectando' ? 'waiting' : '';
      $('players').textContent = count + ' / 4';
    },
    onStamina: value => {
      $('stamina-fill').style.width = value + '%';
      $('stamina-value').textContent = Math.round(value) + '%';
      document.querySelector('.stamina')?.classList.toggle('low', value <= 24);
    },
    onHint: message => $('hint').textContent = message,
    onCheckpoint: message => $('checkpoint').textContent = message,
    onToast: notify,
    onCameraMode: mode => cameraButton.textContent = mode === 'third' ? 'CÂMERA · 3ª PESSOA' : 'CÂMERA · 1ª PESSOA',
    onBeacon: (lit, total) => $('beacon-count').textContent = `${lit}/${total}`,
    onVictory: seconds => { $('victory-time').textContent = `${Math.floor(seconds/60)}m ${seconds%60}s`; $('victory-time').classList.toggle('hidden', !timerEnabled.checked); victory.classList.remove('hidden'); }
  });
  game.start();
});

cameraButton.addEventListener('click', () => game?.toggleCamera());
muteButton.addEventListener('click', () => { const muted = muteButton.dataset.muted !== 'true'; muteButton.dataset.muted = String(muted); muteButton.textContent = muted ? 'ÁUDIO · OFF' : 'ÁUDIO · ON'; game?.setMuted(muted); });
restartButton.addEventListener('click', () => { victory.classList.add('hidden'); leaveButton.click(); playButton.click(); });

leaveButton.addEventListener('click', () => {
  game?.dispose();
  game = null;
  window.clearInterval(timerFrame);
  timerLabel.classList.remove('hidden');
  timerLabel.textContent = '00:00';
  hud.classList.add('hidden');
  menu.classList.remove('hidden');
});
window.addEventListener('beforeunload', () => game?.dispose());