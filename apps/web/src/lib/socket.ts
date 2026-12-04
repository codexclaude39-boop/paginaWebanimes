import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents, Ack } from '@animearena/shared';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

let socket: GameSocket | null = null;
/** serverNow - clientNow, estimated with NTP-style round trips (lowest RTT wins). */
let clockOffset = 0;
let bestRtt = Infinity;

export function getSocket(): GameSocket {
  if (socket) return socket;
  socket = io({ path: '/socket.io', transports: ['websocket', 'polling'], withCredentials: true, reconnectionDelayMax: 4000 });
  socket.on('connect', () => {
    bestRtt = Infinity;
    void syncClock();
  });
  return socket;
}

export function resetSocket() {
  socket?.disconnect();
  socket = null;
}

export async function syncClock(samples = 5) {
  const s = getSocket();
  for (let i = 0; i < samples; i++) {
    await new Promise<void>((resolve) => {
      const t0 = Date.now();
      const timer = setTimeout(resolve, 2000);
      s.emit('time:sync', { t0 }, (r) => {
        clearTimeout(timer);
        const t1 = Date.now();
        const rtt = t1 - t0;
        if (rtt < bestRtt) {
          bestRtt = rtt;
          clockOffset = r.serverNow - (t0 + rtt / 2);
        }
        resolve();
      });
    });
  }
}

/** Use every server timestamp we receive to keep the offset honest if no sync has completed yet. */
export function hintServerNow(serverNow: number) {
  if (bestRtt === Infinity) clockOffset = serverNow - Date.now();
}

export const serverNow = () => Date.now() + clockOffset;

export function emitAck<T = unknown>(event: keyof ClientToServerEvents, payload: unknown = {}, timeoutMs = 8000): Promise<T> {
  const s = getSocket();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('El servidor no responde. Comprueba tu conexión.')), timeoutMs);
    const ack: Ack<T> = (r) => {
      clearTimeout(timer);
      if (r.ok) resolve(r.data as T);
      else reject(new Error(r.error));
    };
    (s.emit as any)(event, payload, ack);
  });
}
