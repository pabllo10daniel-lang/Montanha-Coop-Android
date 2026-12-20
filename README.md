# Montanha Coop — Web Edition

A lightweight cooperative first-person climbing prototype built with Three.js, TypeScript, Vite and a Node.js WebSocket server. The existing Godot Android project remains in the repository; the browser game lives at the repository root.

## Requirements

- Node.js 20.19+ or 22+
- npm

## Run locally

Terminal 1 — game client:

```bash
npm install
npm run dev
```

Open http://localhost:5173.

Terminal 2 — multiplayer server:

```bash
npm run server
```

Run the automated room-capacity and room-isolation checks with `npm run test:server`.

The local client automatically connects to `ws://localhost:2567`. Open another browser tab or a PC on the same network and use the same room code.

## Controls

- WASD: move relative to camera direction
- Mouse: look around; click the game to request Pointer Lock
- Right mouse drag: fallback camera control when Pointer Lock is unavailable
- E or Shift: grab a climbable surface (hold)
- W while holding: climb
- Space: jump / push away from a wall
- V or the on-screen CÂMERA button: toggle first-person / third-person view
- Touch screens: left virtual joystick to move, right-side buttons to grab and jump, CÂMERA button to switch view, drag the open screen area to look around

## Multiplayer deployment

The static web client and WebSocket server are separate services.

1. Deploy the multiplayer service using the repository's Render Blueprint. [Deploy Montanha Coop server to Render](https://render.com/deploy?repo=https://github.com/pabllo10daniel-lang/Montanha-Coop-Android). The included `render.yaml` configures the Node service, `/health` check and WebSocket support. Approve the repository connection and wait for Render to provide its public `onrender.com` address.
2. In the browser client, add the WebSocket endpoint as a query parameter: `?server=wss://YOUR-WEBSOCKET-HOST`.
3. Share the same client URL and room code with friends. The server limits each room to four players.

Free hosting availability and sleep limits vary by provider; a sleeping service may take time to wake up.

## GitHub Pages

In repository Settings → Pages, choose GitHub Actions as the build/deployment source. For a Pages build, set `GITHUB_PAGES=true` when running the build:

```bash
GITHUB_PAGES=true npm run build
```

For local preview of the production build:

```bash
npm run build
npm run preview
```

The included Web Build workflow runs TypeScript checking, Vite production build, multiplayer integration tests (four-player room limit and room isolation), server syntax validation and a health-endpoint smoke test on pushes and pull requests. GitHub Pages serves the static client only; it does not host the WebSocket server.

## Current prototype scope

Included: low-poly mountain route, camera-aimed climb raycasts, stamina drain/recovery, wall-jump impulse, solid block collision, platform landing, grounded checkpoint/respawn, summit completion, first- and third-person camera toggle with a visible local avatar, animated remote player representations, room roster and 20 Hz position updates.

Physics are intentionally lightweight and arcade-like rather than a full rigid-body simulation. Remote players are interpolated capsule characters, not a full skeletal ragdoll. This keeps the prototype small enough for older mobile hardware and DeX.

## Test checklist

- [ ] Start client and server; confirm the scene renders.
- [ ] Click the scene and verify mouse look / Pointer Lock.
- [ ] Hold right mouse and drag to verify fallback camera look.
- [ ] Move with WASD; verify movement follows camera yaw.
- [ ] Approach a marked wall, hold E and press W; verify climbing and stamina.
- [ ] Reach the middle checkpoint and verify respawn uses it.
- [ ] Open a second tab with the same room code; verify both players appear.
- [ ] Connect a PC browser to the deployed client and WebSocket server.
- [ ] On a phone touchscreen, verify the virtual joystick, grab and jump buttons.

## ECO DO PICO

A expedição agora tem três Faróis de Pedra ao longo da rota. Acenda cada farol ao chegar à sua plataforma: ele salva o checkpoint, recupera fôlego e ilumina a trilha seguinte. Acenda os três e alcance o cume para concluir a expedição. O cronômetro registra o tempo da tentativa e a tela de vitória permite reiniciar rapidamente.

### Controles e acessibilidade
- **Touch:** joystick no canto inferior esquerdo; arraste a metade direita da tela para olhar; AGARRAR e PULAR ficam separados no canto inferior direito.
- **Mouse:** arraste com o botão direito para olhar ou clique para Pointer Lock; WASD move, E agarra e Espaço pula. V alterna a câmera.
- O botão ÁUDIO liga/desliga os efeitos procedurais. O áudio é sintetizado localmente e não baixa arquivos.
- O jogo usa geometria low-poly, sem sombras dinâmicas, e fontes do sistema para reduzir custo de renderização e requisições externas.
