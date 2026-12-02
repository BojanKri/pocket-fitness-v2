import type { RealtimeEvent } from '@pf/contracts';

interface Connection {
  send: (event: RealtimeEvent) => void;
  close: () => void;
}

/** Otvorene SSE veze po korisniku (u ovom procesu). */
export class RealtimeHub {
  private readonly byUser = new Map<string, Set<Connection>>();

  subscribe(userId: string, conn: Connection): () => void {
    let set = this.byUser.get(userId);
    if (!set) this.byUser.set(userId, (set = new Set()));
    set.add(conn);
    return () => {
      set.delete(conn);
      if (set.size === 0) this.byUser.delete(userId);
    };
  }

  publish(userId: string, event: RealtimeEvent): number {
    const set = this.byUser.get(userId);
    if (!set) return 0;
    for (const c of set) c.send(event);
    return set.size;
  }

  connections(): number {
    let n = 0;
    for (const s of this.byUser.values()) n += s.size;
    return n;
  }

  closeAll(): void {
    for (const s of this.byUser.values()) for (const c of s) c.close();
    this.byUser.clear();
  }
}
