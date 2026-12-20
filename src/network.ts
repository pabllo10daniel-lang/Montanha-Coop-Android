export type PlayerState = {
  id: string; name: string; x: number; y: number; z: number;
  yaw: number; pitch: number; climbing: boolean; fallen: boolean;
};
type NetworkOptions = {
  room: string; name: string;
  onPlayers: (players: PlayerState[]) => void;
  onStatus: (status: string, count: number) => void;
};

export class CoopNetwork {
  private socket: WebSocket | null = null;
  private peers = new Map<string, PlayerState>();
  private timer = 0;
  private latest: Omit<PlayerState, 'id' | 'name'> | null = null;
  private rejectedFull = false;
  private opts: NetworkOptions;
  private playerId = crypto.randomUUID();

  constructor(opts: NetworkOptions) { this.opts = opts; }

  connect() {
    this.rejectedFull = false;
    const configured = new URLSearchParams(location.search).get('server');
    const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const endpoint = configured || (location.hostname === 'localhost' || location.hostname === '127.0.0.1'
      ? 'ws://localhost:2567'
      : '');
    if (!endpoint) {
      this.opts.onStatus('Solo', 1);
      return;
    }
    this.opts.onStatus('Conectando', 1);
    try {
      this.socket = new WebSocket(endpoint.startsWith('ws') ? endpoint : protocol + '//' + endpoint);
      this.socket.addEventListener('open', () => {
        this.socket?.send(JSON.stringify({ type: 'join', room: this.opts.room, name: this.opts.name, id: this.playerId }));
        this.opts.onStatus('Conectado', this.peers.size + 1);
      });
      this.socket.addEventListener('message', event => this.receive(String(event.data)));
      this.socket.addEventListener('close', () => {
        this.peers.clear(); this.opts.onPlayers([]);
        if (!this.rejectedFull) this.opts.onStatus('Desconectado', 1);
      });
      this.socket.addEventListener('error', () => this.opts.onStatus('Servidor indisponível', 1));
    } catch { this.opts.onStatus('Solo', 1); }
  }

  private receive(raw: string) {
    try {
      const message = JSON.parse(raw) as { type: string; players?: PlayerState[]; player?: PlayerState; id?: string };
      if (message.type === 'full') {
        this.rejectedFull = true;
        this.opts.onPlayers([]);
        this.opts.onStatus('Sala cheia (máx. 4)', 4);
        this.socket?.close(1008, 'Sala cheia');
        return;
      }
      if (message.type === 'roster' && message.players) {
        this.peers.clear();
        for (const player of message.players) if (player.id !== this.playerId) this.peers.set(player.id, player);
      } else if (message.type === 'state' && message.player && message.player.id !== this.playerId) {
        this.peers.set(message.player.id, message.player);
      } else if (message.type === 'leave' && message.id) this.peers.delete(message.id);
      this.opts.onPlayers([...this.peers.values()]);
      this.opts.onStatus('Conectado', this.peers.size + 1);
    } catch { /* Ignore malformed network frames. */ }
  }

  update(state: Omit<PlayerState, 'id' | 'name'>) { this.latest = state; }

  start() {
    this.timer = window.setInterval(() => {
      if (this.socket?.readyState === WebSocket.OPEN && this.latest) {
        this.socket.send(JSON.stringify({ type: 'state', player: { ...this.latest, id: this.playerId, name: this.opts.name } }));
      }
    }, 50);
  }

  dispose() {
    window.clearInterval(this.timer);
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: 'leave', id: this.playerId }));
    this.socket?.close();
    this.peers.clear();
  }
}