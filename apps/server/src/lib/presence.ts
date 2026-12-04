/** In-process presence: userId → number of connected sockets, and current room. */
const sockets = new Map<string, number>();
const rooms = new Map<string, string>();

export const presence = {
  connect(userId: string) {
    sockets.set(userId, (sockets.get(userId) ?? 0) + 1);
  },
  disconnect(userId: string) {
    const n = (sockets.get(userId) ?? 1) - 1;
    if (n <= 0) sockets.delete(userId);
    else sockets.set(userId, n);
  },
  isOnline: (userId: string) => (sockets.get(userId) ?? 0) > 0,
  setRoom(userId: string, code: string | null) {
    if (code) rooms.set(userId, code);
    else rooms.delete(userId);
  },
  roomOf: (userId: string) => rooms.get(userId) ?? null,
  onlineCount: () => sockets.size,
};
