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
    },
    onHint: message => $('hint').textContent = message,
    onCheckpoint: message => $('checkpoint').textContent = message,
    onToast: notify,
    onCameraMode: mode => cameraButton.textContent = mode === 'third' ? 'CÂMERA · 3ª PESSOA' : 'CÂMERA · 1ª PESSOA'
  });
  game.start();
});

cameraButton.addEventListener('click', () => game?.toggleCamera());

leaveButton.addEventListener('click', () => {
  game?.dispose();
  game = null;
  hud.classList.add('hidden');
  menu.classList.remove('hidden');
});
window.addEventListener('beforeunload', () => game?.dispose());