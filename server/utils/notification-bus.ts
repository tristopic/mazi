/**
 * Notification bus.
 *
 * `createNotification` (notifications.ts) publishes a one-line event here
 * after persisting; the SSE endpoint (routers/notifications.ts) subscribes
 * per logged-in user and pipes events to that client.
 *
 * With one server instance an in-process emitter is enough. With several, a
 * member's browser holds its stream open on one instance while the action
 * that notifies them may be handled by another. So every event is also sent
 * through PostgreSQL NOTIFY, and each instance LISTENs and re-emits what the
 * others published. No extra service: the database is already shared.
 *
 * The bridge is best-effort by design. Local delivery never waits for it, a
 * failed NOTIFY is logged and dropped, and the listener reconnects by itself.
 * A missed live event costs nothing durable: the notification is already in
 * the database and appears on the next load.
 */

import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';

export interface NotificationEvent {
  userId: number;
  type: string;
  title: string;
  message: string | null;
  proposalId: number | null;
  sortitionBodyId: number | null;
  communityId: number | null;
  actionUrl: string | null;
  createdAt: string;
}

/** Not a notice: tells every server to close the live streams of an account that may no longer be signed in. */
export const SIGNED_OUT = 'signed_out';

export const NOTIFY_CHANNEL = 'mazi_notifications';
/** NOTIFY payloads are capped at 8000 bytes; stay well under it. */
const MAX_PAYLOAD_BYTES = 7000;

/** What a listener needs from a database client; node-postgres' Client fits. */
export interface ListenClient {
  connect(): Promise<unknown>;
  query(text: string): Promise<unknown>;
  on(event: 'notification', handler: (msg: { channel: string; payload?: string }) => void): unknown;
  on(event: 'error' | 'end', handler: (err?: Error) => void): unknown;
  end(): Promise<unknown>;
}

/** The wire form: the event plus which instance sent it. */
export function encodeForNotify(origin: string, event: NotificationEvent): string {
  let wire = JSON.stringify({ origin, event });
  if (Buffer.byteLength(wire) > MAX_PAYLOAD_BYTES) {
    // The message is the only unbounded field. The full text is in the
    // database; the live event only has to announce it.
    wire = JSON.stringify({ origin, event: { ...event, message: null } });
  }
  return wire;
}

/**
 * One event for many members, as few payloads as fit under the limit. A
 * single member keeps the plain form, which every version of the server reads.
 */
export function encodeManyForNotify(origin: string, userIds: number[], event: NotificationEvent): string[] {
  if (userIds.length === 1) return [encodeForNotify(origin, { ...event, userId: userIds[0] })];
  const common = encodeForNotify(origin, event).slice(0, -1);
  const wires: string[] = [];
  let ids = '';
  // The common part can hold up to the limit by itself; there is always room for some ids.
  const room = Math.max(500, MAX_PAYLOAD_BYTES - Buffer.byteLength(common));
  for (const id of userIds) {
    if (ids && ids.length + String(id).length + 1 > room) { wires.push(`${common},"userIds":[${ids}]}`); ids = ''; }
    ids += ids ? `,${id}` : id;
  }
  if (ids) wires.push(`${common},"userIds":[${ids}]}`);
  return wires;
}

export function decodeFromNotify(payload: string | undefined): { origin: string; event: NotificationEvent; userIds?: number[] } | null {
  if (!payload) return null;
  try {
    const parsed = JSON.parse(payload);
    if (typeof parsed?.origin !== 'string' || typeof parsed?.event?.userId !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

class NotificationBus extends EventEmitter {
  /** Identifies this process, so it can ignore its own NOTIFYs. */
  readonly instanceId = randomUUID();
  private send: ((payload: string) => Promise<unknown>) | null = null;

  constructor() {
    super();
    this.setMaxListeners(0);
  }

  publish(event: NotificationEvent): void { this.publishMany([event.userId], event); }

  /**
   * The same event to many members. The NOTIFYs go out one after another: a
   * vote that opens for ten thousand members holds one connection of the
   * pool, not all of them ahead of every request.
   */
  publishMany(userIds: number[], event: Omit<NotificationEvent, 'userId'>): void {
    if (userIds.length === 0) return;
    this.emitTo(userIds, event);
    if (!this.send) return;
    for (const payload of encodeManyForNotify(this.instanceId, userIds, { ...event, userId: userIds[0] })) {
      this.waiting.push(payload);
    }
    if (!this.sending) this.sending = this.drain();
  }

  private readonly waiting: string[] = [];
  private sending: Promise<void> | null = null;
  private async drain(): Promise<void> {
    for (let payload = this.waiting.shift(); payload !== undefined; payload = this.waiting.shift()) {
      try { await this.send?.(payload); } catch (err: any) { console.error('[notification-bus] NOTIFY failed:', err?.message ?? err); }
    }
    this.sending = null;
  }
  /** When everything published so far has been sent or given up on. */
  async sent(): Promise<void> { while (this.sending) await this.sending; }

  private emitTo(userIds: number[], event: Omit<NotificationEvent, 'userId'>): void {
    for (const userId of userIds) if (this.listenerCount(`user:${userId}`)) this.emit(`user:${userId}`, { ...event, userId });
  }

  /** The account was banned or erased: what it has open closes now, not when the browser is. */
  signOut(userId: number): void {
    this.publish({ userId, type: SIGNED_OUT, title: '', message: null, proposalId: null, sortitionBodyId: null, communityId: null, actionUrl: null, createdAt: new Date().toISOString() });
  }

  subscribe(userId: number, handler: (event: NotificationEvent) => void): () => void {
    const key = `user:${userId}`;
    this.on(key, handler);
    return () => this.off(key, handler);
  }

  /** An event another instance published. */
  receive(payload: string | undefined): void {
    const decoded = decodeFromNotify(payload);
    if (!decoded || decoded.origin === this.instanceId) return;
    this.emitTo(decoded.userIds ?? [decoded.event.userId], decoded.event);
  }

  /**
   * Connect this instance to the others. `send` runs NOTIFY on the shared
   * pool; `makeClient` opens the one dedicated connection that LISTENs.
   * Returns a function that stops the bridge.
   */
  bridge(send: (payload: string) => Promise<unknown>, makeClient: () => ListenClient, retryMs = 5000): () => void {
    this.send = send;
    let stopped = false;
    let current: ListenClient | null = null;
    let timer: NodeJS.Timeout | null = null;

    const connect = () => {
      if (stopped) return;
      const client = makeClient();
      current = client;
      let failed = false;
      const retry = (err?: Error) => {
        if (failed || stopped) return;
        failed = true;
        if (err) console.error('[notification-bus] listener lost:', err.message);
        client.end().catch(() => {});
        timer = setTimeout(connect, retryMs);
      };
      client.on('notification', (msg) => { if (msg.channel === NOTIFY_CHANNEL) this.receive(msg.payload); });
      client.on('error', retry);
      client.on('end', () => retry());
      client.connect().then(() => client.query(`LISTEN ${NOTIFY_CHANNEL}`)).catch(retry);
    };
    connect();

    return () => {
      stopped = true;
      this.send = null;
      if (timer) clearTimeout(timer);
      current?.end().catch(() => {});
    };
  }
}

export const notificationBus = new NotificationBus();
