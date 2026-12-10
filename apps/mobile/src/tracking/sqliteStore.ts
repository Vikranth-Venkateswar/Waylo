import * as SQLite from 'expo-sqlite';
import { initialSyncState, type LocalActivity, type PendingOp, type RawSample, type SyncState, type TrackingStore } from './types';

/**
 * Durable buffer for recordings: activities, raw samples, the upload cursor and
 * the queue of pending server calls. Everything the engine needs to carry on
 * after the app is killed, the phone restarts or the network disappears.
 *
 * Location history is sensitive: this database lives in the app's private
 * sandbox, rows are deleted as soon as the server has confirmed the finished
 * activity, and nothing here is ever logged.
 */
const DB_NAME = 'waylo-tracking.db';

const SCHEMA = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS activities (
  client_id TEXT PRIMARY KEY NOT NULL,
  created_at INTEGER NOT NULL,
  data TEXT NOT NULL,
  sync TEXT
);
CREATE TABLE IF NOT EXISTS samples (
  client_id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  t INTEGER NOT NULL,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  alt REAL,
  speed REAL,
  heading REAL,
  acc REAL,
  alt_acc REAL,
  paused INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (client_id, seq)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS ops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  client_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  at INTEGER NOT NULL,
  payload TEXT
);
CREATE INDEX IF NOT EXISTS ops_by_activity ON ops (client_id, id);
`;

interface SampleRow {
  seq: number;
  t: number;
  lat: number;
  lng: number;
  alt: number | null;
  speed: number | null;
  heading: number | null;
  acc: number | null;
  alt_acc: number | null;
  paused: number;
}

const toSample = (r: SampleRow): RawSample => {
  const s: RawSample = { seq: r.seq, t: r.t, lat: r.lat, lng: r.lng };
  if (r.alt !== null) s.alt = r.alt;
  if (r.speed !== null) s.speed = r.speed;
  if (r.heading !== null) s.heading = r.heading;
  if (r.acc !== null) s.acc = r.acc;
  if (r.alt_acc !== null) s.altAcc = r.alt_acc;
  if (r.paused) s.paused = true;
  return s;
};

/** SQLite allows 32766 bound parameters; 11 per row keeps well below it. */
const INSERT_CHUNK = 400;

export class SqliteTrackingStore implements TrackingStore {
  private constructor(private db: SQLite.SQLiteDatabase) {}

  static async open(): Promise<SqliteTrackingStore> {
    const db = await SQLite.openDatabaseAsync(DB_NAME);
    await db.execAsync(SCHEMA);
    return new SqliteTrackingStore(db);
  }

  async saveActivity(a: LocalActivity) {
    await this.db.runAsync(
      `INSERT INTO activities (client_id, created_at, data) VALUES (?, ?, ?)
       ON CONFLICT(client_id) DO UPDATE SET data = excluded.data`,
      [a.clientId, a.createdAt, JSON.stringify(a)],
    );
  }

  async getActivity(clientId: string) {
    const row = await this.db.getFirstAsync<{ data: string }>('SELECT data FROM activities WHERE client_id = ?', [clientId]);
    return row ? (JSON.parse(row.data) as LocalActivity) : null;
  }

  async listActivities() {
    const rows = await this.db.getAllAsync<{ data: string }>('SELECT data FROM activities ORDER BY created_at ASC');
    return rows.map((r) => JSON.parse(r.data) as LocalActivity);
  }

  async deleteActivity(clientId: string) {
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync('DELETE FROM samples WHERE client_id = ?', [clientId]);
      await this.db.runAsync('DELETE FROM ops WHERE client_id = ?', [clientId]);
      await this.db.runAsync('DELETE FROM activities WHERE client_id = ?', [clientId]);
    });
  }

  async getSync(clientId: string) {
    const row = await this.db.getFirstAsync<{ sync: string | null }>('SELECT sync FROM activities WHERE client_id = ?', [clientId]);
    return row?.sync ? ({ ...initialSyncState(), ...(JSON.parse(row.sync) as SyncState) } as SyncState) : initialSyncState();
  }

  async setSync(clientId: string, state: SyncState) {
    await this.db.runAsync('UPDATE activities SET sync = ? WHERE client_id = ?', [JSON.stringify(state), clientId]);
  }

  async appendSamples(clientId: string, samples: RawSample[]) {
    for (let i = 0; i < samples.length; i += INSERT_CHUNK) {
      const chunk = samples.slice(i, i + INSERT_CHUNK);
      const params: (string | number | null)[] = [];
      for (const s of chunk) {
        params.push(clientId, s.seq, Math.round(s.t), s.lat, s.lng, s.alt ?? null, s.speed ?? null, s.heading ?? null, s.acc ?? null, s.altAcc ?? null, s.paused ? 1 : 0);
      }
      await this.db.runAsync(
        `INSERT OR IGNORE INTO samples (client_id, seq, t, lat, lng, alt, speed, heading, acc, alt_acc, paused) VALUES ${chunk.map(() => '(?,?,?,?,?,?,?,?,?,?,?)').join(',')}`,
        params,
      );
    }
  }

  async readSamples(clientId: string, afterSeq: number, limit: number) {
    const rows = await this.db.getAllAsync<SampleRow>(
      'SELECT seq, t, lat, lng, alt, speed, heading, acc, alt_acc, paused FROM samples WHERE client_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?',
      [clientId, afterSeq, limit],
    );
    return rows.map(toSample);
  }

  async maxSeq(clientId: string) {
    const row = await this.db.getFirstAsync<{ m: number | null }>('SELECT MAX(seq) AS m FROM samples WHERE client_id = ?', [clientId]);
    return row?.m ?? -1;
  }

  async deleteSamples(clientId: string) {
    await this.db.runAsync('DELETE FROM samples WHERE client_id = ?', [clientId]);
  }

  async enqueueOp(op: Omit<PendingOp, 'id'>) {
    const res = await this.db.runAsync('INSERT INTO ops (client_id, kind, at, payload) VALUES (?, ?, ?, ?)', [
      op.clientId,
      op.kind,
      Math.round(op.at),
      op.payload ? JSON.stringify(op.payload) : null,
    ]);
    return { ...op, id: res.lastInsertRowId };
  }

  async listOps(clientId: string) {
    const rows = await this.db.getAllAsync<{ id: number; client_id: string; kind: string; at: number; payload: string | null }>(
      'SELECT id, client_id, kind, at, payload FROM ops WHERE client_id = ? ORDER BY id ASC',
      [clientId],
    );
    return rows.map((r) => ({ id: r.id, clientId: r.client_id, kind: r.kind as PendingOp['kind'], at: r.at, payload: r.payload ? (JSON.parse(r.payload) as Record<string, unknown>) : undefined }));
  }

  async removeOp(id: number) {
    await this.db.runAsync('DELETE FROM ops WHERE id = ?', [id]);
  }
}
