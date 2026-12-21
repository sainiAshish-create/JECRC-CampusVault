import {
  PROBLEM_CATEGORY_LABELS,
  SEED_BOOKINGS,
  SEED_DEMAND_LOGS,
  SEED_LISTINGS,
  SEED_NOTIFICATIONS,
  SEED_RTU_VIDEOS,
  SEED_USERS,
} from '../data/seedData';
import type {
  AppNotification,
  BookingRecord,
  BookingStatus,
  BranchCode,
  CampusInsightsData,
  CartItem,
  ChatMessage,
  ObservabilityLog,
  PaymentMethod,
  PaymentStatus,
  RefundStatus,
  RentalListing,
  RtuVideo,
  SearchCategory,
  SearchDemandLog,
  SnowflakeMode,
  SnowflakeStatusInfo,
  SqlBinding,
  SyncSource,
  UserRecord,
} from '../types';
import {
  assertValidTransition,
  calculateDurationPrice,
  calculateUpdatedTrustScore,
  CANCEL_WINDOW_MS,
  generateFourDigitOtp,
} from '../utils/stateMachine';
import { normalizeRollNumber } from '../utils/ocrParser';

const STORAGE_KEY = 'jecrc_campusvault_db_v3';

interface MockDatabase {
  users: UserRecord[];
  listings: RentalListing[];
  bookings: BookingRecord[];
  notifications: AppNotification[];
  demandLogs: SearchDemandLog[];
  rtuVideos: RtuVideo[];
  upvotedVideoIds: string[];
}

export interface SyncStateSnapshot {
  users: UserRecord[];
  listings: RentalListing[];
  bookings: BookingRecord[];
  notifications: AppNotification[];
  demandLogs: SearchDemandLog[];
  rtuVideos: RtuVideo[];
  upvotedVideoIds: string[];
  source: SyncSource;
  syncedAt: string;
}

type LogListener = (logs: ObservabilityLog[]) => void;

function createSeedDb(): MockDatabase {
  return {
    users: structuredClone(SEED_USERS),
    listings: structuredClone(SEED_LISTINGS),
    bookings: structuredClone(SEED_BOOKINGS),
    notifications: structuredClone(SEED_NOTIFICATIONS),
    demandLogs: structuredClone(SEED_DEMAND_LOGS),
    rtuVideos: structuredClone(SEED_RTU_VIDEOS),
    upvotedVideoIds: [],
  };
}

function sortBookingsNewestFirst(bookings: BookingRecord[]): BookingRecord[] {
  return [...bookings].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
}

function normalizeBookingRecord(b: BookingRecord): BookingRecord {
  const isCod = b.payment_method === 'Cash at Pickup' || b.payment_status === 'COD_PENDING';
  const fallbackSuffix = b.id.replace(/\D/g, '').slice(-6).padStart(6, '0');
  const refundStatus: RefundStatus | undefined =
    b.status === 'CANCELLED'
      ? b.refund_status && b.refund_status !== 'NONE'
        ? b.refund_status
        : isCod
          ? 'VOID'
          : 'REFUND_INITIATED'
      : b.refund_status;
  return {
    ...b,
    borrower_roll_no: normalizeRollNumber(b.borrower_roll_no),
    handover_otp: b.status === 'CANCELLED' ? '' : b.handover_otp,
    payment_status: b.payment_status ?? (isCod ? 'COD_PENDING' : 'PAID'),
    refund_status: refundStatus,
    transaction_id:
      b.transaction_id ?? (isCod ? `CV-COD-${fallbackSuffix}` : `CV-UPI-${fallbackSuffix}`),
    paid_at: b.paid_at ?? b.created_at,
  };
}

function ensureLocalSeedDefaults(db: MockDatabase): { db: MockDatabase; healed: boolean } {
  let healed = false;

  const users = Array.isArray(db.users)
    ? db.users.map((u) => ({ ...u, roll_no: normalizeRollNumber(u.roll_no) }))
    : [];
  const existingRolls = new Set(users.map((u) => u.roll_no));
  for (const seedUser of SEED_USERS) {
    const roll = normalizeRollNumber(seedUser.roll_no);
    if (!existingRolls.has(roll)) {
      users.push({ ...structuredClone(seedUser), roll_no: roll });
      existingRolls.add(roll);
      healed = true;
    }
  }

  let listings = Array.isArray(db.listings)
    ? db.listings.map((l) => ({
        ...l,
        owner_roll_no: normalizeRollNumber(l.owner_roll_no),
      }))
    : [];
  const wasListingsEmpty = listings.length === 0;
  if (wasListingsEmpty) {
    listings = structuredClone(SEED_LISTINGS).map((l) => ({
      ...l,
      owner_roll_no: normalizeRollNumber(l.owner_roll_no),
    }));
    healed = true;
  }

  let bookings = Array.isArray(db.bookings)
    ? db.bookings.map(normalizeBookingRecord)
    : [];
  if (!Array.isArray(db.bookings) || (wasListingsEmpty && bookings.length === 0)) {
    bookings = structuredClone(SEED_BOOKINGS).map(normalizeBookingRecord);
    healed = true;
  }

  const rtuVideos =
    Array.isArray(db.rtuVideos) && db.rtuVideos.length > 0
      ? db.rtuVideos
      : (() => {
          healed = true;
          return structuredClone(SEED_RTU_VIDEOS);
        })();

  return {
    db: {
      users,
      listings,
      bookings: sortBookingsNewestFirst(bookings),
      notifications: Array.isArray(db.notifications)
        ? db.notifications.map((n) => ({
            ...n,
            recipient_roll_no: normalizeRollNumber(n.recipient_roll_no),
          }))
        : structuredClone(SEED_NOTIFICATIONS),
      demandLogs: Array.isArray(db.demandLogs)
        ? db.demandLogs
        : structuredClone(SEED_DEMAND_LOGS),
      rtuVideos,
      upvotedVideoIds: Array.isArray(db.upvotedVideoIds) ? db.upvotedVideoIds : [],
    },
    healed,
  };
}

function loadDb(): MockDatabase {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw || !raw.trim()) {
      const seed = createSeedDb();
      saveDb(seed);
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<MockDatabase>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !Array.isArray(parsed.users) ||
      !Array.isArray(parsed.listings) ||
      !Array.isArray(parsed.bookings)
    ) {
      const seed = createSeedDb();
      saveDb(seed);
      return seed;
    }
    const { db, healed } = ensureLocalSeedDefaults(parsed as MockDatabase);
    if (healed) {
      saveDb(db);
    }
    return db;
  } catch {
    const seed = createSeedDb();
    saveDb(seed);
    return seed;
  }
}

function saveDb(db: MockDatabase): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const ts = Date.now().toString(36).slice(-4).toUpperCase();
  return `${prefix}-${ts}${rand}`;
}

class OfflineFallbackError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OfflineFallbackError';
  }
}

class SnowflakeService {
  private db: MockDatabase = loadDb();
  // Default to 'live' so every device shares the authoritative backend / Snowflake state
  private mode: SnowflakeMode = 'live';
  private activeViewerRoll = '';
  private lastSyncSource: SyncSource = 'shared-backend';
  private lastSyncedAt: string | null = null;
  private serverStatus: SnowflakeStatusInfo = {
    configured: false,
    mode: 'live',
    database: 'JECRC_CAMPUSVAULT',
    schema: 'PUBLIC',
    warehouse: 'COMPUTE_WH',
    accountHost: null,
    sharedSyncEnabled: true,
  };
  private logs: ObservabilityLog[] = [];
  private listeners = new Set<LogListener>();

  private syncFromStorage(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      this.db = loadDb();
    } catch {
      // Ignore storage access errors gracefully
    }
  }

  private setSyncMeta(source: SyncSource): void {
    this.lastSyncSource = source;
    this.lastSyncedAt = new Date().toISOString();
  }

  setViewerRollNo(rollNo: string | null): void {
    this.activeViewerRoll = rollNo ? normalizeRollNumber(rollNo) : '';
  }

  getSyncMeta(): { source: SyncSource; syncedAt: string | null } {
    return { source: this.lastSyncSource, syncedAt: this.lastSyncedAt };
  }

  subscribeLogs(listener: LogListener): () => void {
    this.listeners.add(listener);
    listener([...this.logs]);
    return () => this.listeners.delete(listener);
  }

  private emitLogs(): void {
    const snapshot = [...this.logs];
    this.listeners.forEach((fn) => fn(snapshot));
  }

  private recordLog(entry: Omit<ObservabilityLog, 'id' | 'timestamp' | 'mode'>): void {
    const log: ObservabilityLog = {
      id: generateId('SQL'),
      timestamp: new Date().toISOString(),
      mode: this.mode,
      ...entry,
    };
    this.logs = [log, ...this.logs].slice(0, 80);
    this.emitLogs();
  }

  private pushNotification(params: {
    recipient_roll_no: string;
    booking_id?: string;
    title: string;
    message: string;
    tone: 'info' | 'success' | 'warning';
  }): AppNotification {
    const note: AppNotification = {
      id: generateId('NTF'),
      recipient_roll_no: normalizeRollNumber(params.recipient_roll_no),
      booking_id: params.booking_id,
      title: params.title,
      message: params.message,
      read: false,
      tone: params.tone,
      created_at: new Date().toISOString(),
    };
    this.db.notifications = [note, ...this.db.notifications].slice(0, 80);
    return note;
  }

  clearLogs(): void {
    this.logs = [];
    this.emitLogs();
  }

  getMode(): SnowflakeMode {
    return this.mode;
  }

  getServerStatus(): SnowflakeStatusInfo {
    return this.serverStatus;
  }

  setMode(nextMode: SnowflakeMode): void {
    this.mode = nextMode;
    this.lastSyncSource =
      nextMode === 'demo'
        ? 'demo-local'
        : this.serverStatus.configured
          ? 'snowflake'
          : 'shared-backend';
    this.recordLog({
      action: 'SWITCH_MODE',
      statement: 'SELECT CURRENT_WAREHOUSE(), CURRENT_DATABASE(), CURRENT_SCHEMA();',
      bindings: {},
      latencyMs: 6,
      status: '200 OK',
      rowCount: 1,
      note:
        nextMode === 'live'
          ? this.serverStatus.configured
            ? 'Live Snowflake SQL (/api/v2/statements) + shared cross-device sync enabled.'
            : 'Live Shared Backend cross-device sync enabled (Snowflake proxy unconfigured).'
          : 'DEMO MOCK MODE (local-only browser storage; isolated from other devices).',
    });
  }

  async checkServerStatus(): Promise<SnowflakeStatusInfo> {
    try {
      const res = await fetch('/api/snowflake/status', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as SnowflakeStatusInfo;
        this.serverStatus = { ...data, sharedSyncEnabled: data.sharedSyncEnabled !== false };
        if (this.mode === 'live') {
          this.lastSyncSource = data.configured ? 'snowflake' : 'shared-backend';
        }
      }
    } catch {
      this.setSyncMeta(this.mode === 'demo' ? 'demo-local' : 'offline-cache');
    }
    return this.serverStatus;
  }

  private async requestSyncJson<T>(url: string, init?: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await fetch(url, {
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...(init?.headers ?? {}),
        },
        ...init,
      });
    } catch {
      throw new OfflineFallbackError('Shared backend unreachable — using offline cache.');
    }

    const body = (await response.json().catch(() => null)) as
      | (Record<string, unknown> & { error?: string })
      | null;

    if (!response.ok) {
      // Domain/validation/auth errors (4xx) must NOT fall back to local mock state
      if (response.status >= 400 && response.status < 500) {
        throw new Error(body?.error || `Request rejected (HTTP ${response.status}).`);
      }
      throw new OfflineFallbackError(body?.error || `Server error (HTTP ${response.status}).`);
    }

    return body as T;
  }

  private async executeWithLiveSync<T>(params: {
    action: string;
    statement: string;
    bindings: Record<string, SqlBinding>;
    liveExecutor: () => Promise<{ data: T; source: SyncSource }>;
    demoExecutor: () => T;
    rowCountOf: (result: T) => number;
  }): Promise<T> {
    const started = performance.now();

    if (this.mode === 'live') {
      try {
        const { data, source } = await params.liveExecutor();
        const latencyMs = Math.max(1, Math.round(performance.now() - started));
        this.setSyncMeta(source);
        this.recordLog({
          action: params.action,
          statement: params.statement,
          bindings: params.bindings,
          latencyMs,
          status: '200 OK',
          rowCount: params.rowCountOf(data),
          note:
            source === 'snowflake'
              ? 'Executed via Snowflake SQL REST API (/api/v2/statements).'
              : 'Synced via shared backend store (cross-device live).',
        });
        return data;
      } catch (err) {
        const latencyMs = Math.max(1, Math.round(performance.now() - started));
        // Re-throw real business validation/permission/OTP errors immediately
        if (!(err instanceof OfflineFallbackError)) {
          this.recordLog({
            action: params.action,
            statement: params.statement,
            bindings: params.bindings,
            latencyMs,
            status: '400 INVALID',
            rowCount: 0,
            note: err instanceof Error ? err.message : 'Request rejected by backend.',
          });
          throw err;
        }
        // Offline / unreachable server -> clearly flagged offline cache fallback
        this.syncFromStorage();
        const fallbackResult = params.demoExecutor();
        this.setSyncMeta('offline-cache');
        this.recordLog({
          action: params.action,
          statement: params.statement,
          bindings: params.bindings,
          latencyMs,
          status: 'FALLBACK',
          rowCount: params.rowCountOf(fallbackResult),
          note: `${err.message} (Offline Cache — not live-synced)`,
        });
        return fallbackResult;
      }
    }

    await sleep(40 + Math.floor(Math.random() * 60));
    this.syncFromStorage();
    const result = params.demoExecutor();
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    this.setSyncMeta('demo-local');
    this.recordLog({
      action: params.action,
      statement: params.statement,
      bindings: params.bindings,
      latencyMs,
      status: '200 OK',
      rowCount: params.rowCountOf(result),
      note: 'DEMO MOCK MODE (localStorage only — not synced across devices).',
    });
    return result;
  }

  // --- FULL CROSS-DEVICE SNAPSHOT SYNC ---
  async fetchSyncState(viewerRollNo?: string): Promise<SyncStateSnapshot> {
    const viewer = normalizeRollNumber(viewerRollNo ?? this.activeViewerRoll);
    if (viewer) this.activeViewerRoll = viewer;

    return this.executeWithLiveSync<SyncStateSnapshot>({
      action: 'SYNC_STATE',
      statement:
        'SELECT id, listing_id, borrower_roll_no, pickup_slot, payment_status, transaction_id, status, created_at FROM BOOKINGS ORDER BY created_at DESC;',
      bindings: viewer ? { '1': { type: 'TEXT', value: viewer } } : {},
      liveExecutor: async () => {
        const qs = viewer ? `?viewer=${encodeURIComponent(viewer)}` : '';
        const res = await this.requestSyncJson<SyncStateSnapshot>(`/api/sync/state${qs}`);
        const normalized: SyncStateSnapshot = {
          users: (res.users ?? []).map((u) => ({ ...u, roll_no: normalizeRollNumber(u.roll_no) })),
          listings: (res.listings ?? []).map((l) => ({
            ...l,
            owner_roll_no: normalizeRollNumber(l.owner_roll_no),
          })),
          bookings: sortBookingsNewestFirst((res.bookings ?? []).map(normalizeBookingRecord)),
          notifications: (res.notifications ?? []).map((n) => ({
            ...n,
            recipient_roll_no: normalizeRollNumber(n.recipient_roll_no),
          })),
          demandLogs: res.demandLogs ?? [],
          rtuVideos: res.rtuVideos ?? [],
          upvotedVideoIds: res.upvotedVideoIds ?? [],
          source: res.source === 'snowflake' ? 'snowflake' : 'shared-backend',
          syncedAt: res.syncedAt || new Date().toISOString(),
        };
        const { db: safeDb } = ensureLocalSeedDefaults({
          users: normalized.users,
          listings: normalized.listings,
          bookings: normalized.bookings,
          notifications: normalized.notifications,
          demandLogs: normalized.demandLogs,
          rtuVideos: normalized.rtuVideos,
          upvotedVideoIds: normalized.upvotedVideoIds,
        });
        // Persist server snapshot as offline/fallback cache ONLY
        this.db = safeDb;
        saveDb(this.db);
        return {
          data: {
            ...normalized,
            users: safeDb.users,
            listings: safeDb.listings,
            bookings: safeDb.bookings,
            rtuVideos: safeDb.rtuVideos,
          },
          source: normalized.source,
        };
      },
      demoExecutor: () => ({
        users: [...this.db.users],
        listings: [...this.db.listings],
        bookings: sortBookingsNewestFirst(this.db.bookings),
        notifications: [...this.db.notifications],
        demandLogs: [...this.db.demandLogs],
        rtuVideos: [...this.db.rtuVideos],
        upvotedVideoIds: [...this.db.upvotedVideoIds],
        source: this.mode === 'demo' ? 'demo-local' : 'offline-cache',
        syncedAt: new Date().toISOString(),
      }),
      rowCountOf: (s) => s.bookings.length,
    });
  }

  async resetDemoData(confirmed = false): Promise<void> {
    if (!confirmed) {
      throw new Error('Reset cancelled: explicit confirmation is required.');
    }
    if (this.mode === 'live') {
      try {
        await this.requestSyncJson('/api/sync/reset', {
          method: 'POST',
          headers: { 'x-confirm-reset': 'true' },
          body: JSON.stringify({ confirmed: true }),
        });
        await this.fetchSyncState(this.activeViewerRoll);
        return;
      } catch (err) {
        if (!(err instanceof OfflineFallbackError)) {
          throw err;
        }
        // Fall through to local reset only if offline
      }
    }
    this.db = createSeedDb();
    saveDb(this.db);
    this.recordLog({
      action: 'RESET_SEED_DATA',
      statement: 'SELECT COUNT(*) FROM RENTAL_LISTINGS;',
      bindings: {},
      latencyMs: 12,
      status: '200 OK',
      rowCount: this.db.listings.length,
      note: 'Restored realistic JECRC CampusVault seed dataset.',
    });
  }

  // --- USERS ---
  async checkUserByRollNo(rollNo: string): Promise<UserRecord | null> {
    const normalized = normalizeRollNumber(rollNo);
    return this.executeWithLiveSync({
      action: 'CHECK_USER_ROLL',
      statement:
        'SELECT roll_no, name, branch, sem, trust_score, verified_status, created_at FROM USERS WHERE UPPER(roll_no) = :1 LIMIT 1;',
      bindings: { '1': { type: 'TEXT', value: normalized } },
      liveExecutor: async () => {
        const res = await this.requestSyncJson<{ user: UserRecord | null; source: SyncSource }>(
          `/api/sync/users/${encodeURIComponent(normalized)}`
        );
        if (res.user) {
          const exists = this.db.users.some((u) => normalizeRollNumber(u.roll_no) === normalized);
          this.db.users = exists
            ? this.db.users.map((u) =>
                normalizeRollNumber(u.roll_no) === normalized ? res.user! : u
              )
            : [res.user, ...this.db.users];
          saveDb(this.db);
        }
        return { data: res.user, source: res.source || 'shared-backend' };
      },
      demoExecutor: () =>
        this.db.users.find((u) => normalizeRollNumber(u.roll_no) === normalized) ?? null,
      rowCountOf: (res) => (res ? 1 : 0),
    });
  }

  async registerVerifiedUser(payload: {
    roll_no: string;
    name: string;
    branch: BranchCode;
    sem: number;
  }): Promise<UserRecord> {
    const roll = normalizeRollNumber(payload.roll_no);
    const createdLocal: UserRecord = {
      roll_no: roll,
      name: payload.name.trim(),
      branch: payload.branch,
      sem: payload.sem,
      trust_score: 4.5,
      verified_status: 'VERIFIED',
      created_at: new Date().toISOString(),
    };

    return this.executeWithLiveSync({
      action: 'REGISTER_USER',
      statement:
        'INSERT INTO USERS (roll_no, name, branch, sem, trust_score, verified_status, created_at) VALUES (:1, :2, :3, :4, :5, :6, CURRENT_TIMESTAMP());',
      bindings: {
        '1': { type: 'TEXT', value: createdLocal.roll_no },
        '2': { type: 'TEXT', value: createdLocal.name },
        '3': { type: 'TEXT', value: createdLocal.branch },
        '4': { type: 'FIXED', value: String(createdLocal.sem) },
        '5': { type: 'REAL', value: String(createdLocal.trust_score) },
        '6': { type: 'TEXT', value: createdLocal.verified_status },
      },
      liveExecutor: async () => {
        const res = await this.requestSyncJson<{ user: UserRecord; source: SyncSource }>(
          '/api/sync/users',
          {
            method: 'POST',
            body: JSON.stringify({
              roll_no: roll,
              name: payload.name.trim(),
              branch: payload.branch,
              sem: payload.sem,
            }),
          }
        );
        this.db.users = [
          res.user,
          ...this.db.users.filter((u) => normalizeRollNumber(u.roll_no) !== roll),
        ];
        saveDb(this.db);
        return { data: res.user, source: res.source || 'shared-backend' };
      },
      demoExecutor: () => {
        const existing = this.db.users.find((u) => normalizeRollNumber(u.roll_no) === roll);
        if (existing) {
          throw new Error(`DUPLICATE_ROLL::${roll}`);
        }
        this.db.users = [createdLocal, ...this.db.users];
        saveDb(this.db);
        return createdLocal;
      },
      rowCountOf: () => 1,
    });
  }

  async getAllUsers(): Promise<UserRecord[]> {
    return this.executeWithLiveSync({
      action: 'FETCH_USERS',
      statement:
        'SELECT roll_no, name, branch, sem, trust_score, verified_status, created_at FROM USERS ORDER BY trust_score DESC;',
      bindings: {},
      liveExecutor: async () => {
        const res = await this.requestSyncJson<SyncStateSnapshot>(
          this.activeViewerRoll
            ? `/api/sync/state?viewer=${encodeURIComponent(this.activeViewerRoll)}`
            : '/api/sync/state'
        );
        this.db.users = res.users;
        saveDb(this.db);
        return { data: res.users, source: res.source };
      },
      demoExecutor: () => [...this.db.users],
      rowCountOf: (rows) => rows.length,
    });
  }

  // --- LISTINGS ---
  async fetchListings(): Promise<RentalListing[]> {
    return this.executeWithLiveSync({
      action: 'LIST_RENTALS',
      statement:
        'SELECT l.id, l.owner_roll_no, u.name AS owner_name, l.title, l.problem_category, l.duration_type, l.price, l.deposit, l.hostel_block, l.size, l.condition, l.status FROM RENTAL_LISTINGS l JOIN USERS u ON l.owner_roll_no = u.roll_no ORDER BY l.id DESC;',
      bindings: {},
      liveExecutor: async () => {
        const res = await this.requestSyncJson<SyncStateSnapshot>(
          this.activeViewerRoll
            ? `/api/sync/state?viewer=${encodeURIComponent(this.activeViewerRoll)}`
            : '/api/sync/state'
        );
        this.db.listings = res.listings;
        saveDb(this.db);
        return { data: res.listings, source: res.source };
      },
      demoExecutor: () => [...this.db.listings],
      rowCountOf: (rows) => rows.length,
    });
  }

  async createListing(
    input: Omit<RentalListing, 'id' | 'status' | 'created_at'>
  ): Promise<RentalListing> {
    const normalizedOwnerRoll = normalizeRollNumber(input.owner_roll_no);
    const localListing: RentalListing = {
      ...input,
      owner_roll_no: normalizedOwnerRoll,
      id: generateId('LST'),
      status: 'AVAILABLE',
      created_at: new Date().toISOString(),
    };

    return this.executeWithLiveSync({
      action: 'INSERT_LISTING',
      statement:
        'INSERT INTO RENTAL_LISTINGS (id, owner_roll_no, title, problem_category, duration_type, price, deposit, hostel_block, size, condition, status) VALUES (:1, :2, :3, :4, :5, :6, :7, :8, :9, :10, :11);',
      bindings: {
        '1': { type: 'TEXT', value: localListing.id },
        '2': { type: 'TEXT', value: normalizedOwnerRoll },
        '3': { type: 'TEXT', value: localListing.title },
        '4': { type: 'TEXT', value: localListing.problem_category },
        '5': { type: 'TEXT', value: localListing.duration_type },
        '6': { type: 'REAL', value: String(localListing.price) },
        '7': { type: 'REAL', value: String(localListing.deposit) },
        '8': { type: 'TEXT', value: localListing.hostel_block },
        '9': { type: 'TEXT', value: localListing.size },
        '10': { type: 'TEXT', value: localListing.condition },
        '11': { type: 'TEXT', value: localListing.status },
      },
      liveExecutor: async () => {
        const res = await this.requestSyncJson<{ listing: RentalListing; source: SyncSource }>(
          '/api/sync/listings',
          {
            method: 'POST',
            body: JSON.stringify({ ...input, owner_roll_no: normalizedOwnerRoll }),
          }
        );
        this.db.listings = [
          res.listing,
          ...this.db.listings.filter((l) => l.id !== res.listing.id),
        ];
        saveDb(this.db);
        return { data: res.listing, source: res.source || 'shared-backend' };
      },
      demoExecutor: () => {
        this.db.listings = [localListing, ...this.db.listings];
        saveDb(this.db);
        return localListing;
      },
      rowCountOf: () => 1,
    });
  }

  // --- SEARCH DEMAND LOGS ---
  async logSearchDemand(params: {
    query_text: string;
    category: SearchCategory;
    found_match: boolean;
    priority_notify?: boolean;
  }): Promise<SearchDemandLog> {
    const trimmed = params.query_text.trim().slice(0, 200);
    const logEntry: SearchDemandLog = {
      id: generateId('DEM'),
      query_text: trimmed,
      category: params.category,
      found_match: params.found_match,
      priority_notify: Boolean(params.priority_notify),
      created_at: new Date().toISOString(),
    };

    return this.executeWithLiveSync({
      action: params.priority_notify ? 'LOG_PRIORITY_NOTIFY' : 'LOG_SEARCH_DEMAND',
      statement:
        'INSERT INTO SEARCH_DEMAND_LOGS (id, query_text, category, found_match, created_at) VALUES (:1, :2, :3, :4, CURRENT_TIMESTAMP());',
      bindings: {
        '1': { type: 'TEXT', value: logEntry.id },
        '2': { type: 'TEXT', value: logEntry.query_text },
        '3': { type: 'TEXT', value: logEntry.category },
        '4': { type: 'BOOLEAN', value: String(logEntry.found_match) },
      },
      liveExecutor: async () => {
        const res = await this.requestSyncJson<{ entry: SearchDemandLog; source: SyncSource }>(
          '/api/sync/demand',
          { method: 'POST', body: JSON.stringify(params) }
        );
        this.db.demandLogs = [res.entry, ...this.db.demandLogs].slice(0, 200);
        saveDb(this.db);
        return { data: res.entry, source: res.source || 'shared-backend' };
      },
      demoExecutor: () => {
        this.db.demandLogs = [logEntry, ...this.db.demandLogs];
        saveDb(this.db);
        return logEntry;
      },
      rowCountOf: () => 1,
    });
  }

  // --- NOTIFICATIONS ---
  async fetchNotifications(): Promise<AppNotification[]> {
    return [...this.db.notifications];
  }

  markNotificationsReadForUser(rollNo: string): AppNotification[] {
    const norm = normalizeRollNumber(rollNo);
    this.db.notifications = this.db.notifications.map((n) =>
      normalizeRollNumber(n.recipient_roll_no) === norm ? { ...n, read: true } : n
    );
    saveDb(this.db);
    if (this.mode === 'live') {
      void fetch('/api/sync/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roll_no: norm }),
      }).catch(() => {});
    }
    return [...this.db.notifications];
  }

  // --- BOOKINGS & CHECKOUT ---
  async fetchBookings(viewerRollNo?: string): Promise<BookingRecord[]> {
    const viewer = normalizeRollNumber(viewerRollNo ?? this.activeViewerRoll);
    return this.executeWithLiveSync({
      action: 'LIST_BOOKINGS',
      statement:
        'SELECT id, listing_id, borrower_roll_no, pickup_slot, payment_status, transaction_id, handover_otp, status, rating, created_at FROM BOOKINGS ORDER BY created_at DESC;',
      bindings: {},
      liveExecutor: async () => {
        const qs = viewer ? `?viewer=${encodeURIComponent(viewer)}` : '';
        const res = await this.requestSyncJson<SyncStateSnapshot>(`/api/sync/state${qs}`);
        const sorted = sortBookingsNewestFirst((res.bookings ?? []).map(normalizeBookingRecord));
        this.db.bookings = sorted;
        this.db.listings = res.listings ?? this.db.listings;
        saveDb(this.db);
        return { data: sorted, source: res.source };
      },
      demoExecutor: () => sortBookingsNewestFirst(this.db.bookings),
      rowCountOf: (rows) => rows.length,
    });
  }

  async checkoutCart(params: {
    items: CartItem[];
    borrower_roll_no: string;
    borrower_name: string;
    pickup_location: string;
    pickup_slot: string;
    payment_method: PaymentMethod;
    payment_status: PaymentStatus;
    transaction_id: string;
    paid_at?: string;
  }): Promise<{ bookings: BookingRecord[]; notifications: AppNotification[] }> {
    if (params.items.length === 0) throw new Error('Your cart is empty.');
    const safeTxnId = params.transaction_id.trim();
    if (!safeTxnId) {
      throw new Error('Payment confirmation is required before creating an order.');
    }
    const paymentTimestamp = params.paid_at || new Date().toISOString();
    const normalizedBorrowerRoll = normalizeRollNumber(params.borrower_roll_no);

    return this.executeWithLiveSync({
      action: 'CHECKOUT_CREATE_BOOKINGS',
      statement:
        'INSERT INTO BOOKINGS (id, listing_id, borrower_roll_no, pickup_slot, payment_method, payment_status, transaction_id, handover_otp, status, rating, created_at) VALUES (:1, :2, :3, :4, :5, :6, :7, :8, :9, NULL, CURRENT_TIMESTAMP());',
      bindings: {
        '1': { type: 'TEXT', value: `${params.items.length}_ITEMS` },
        '2': { type: 'TEXT', value: params.items[0].listing.id },
        '3': { type: 'TEXT', value: normalizedBorrowerRoll },
        '4': { type: 'TEXT', value: `${params.pickup_slot} @ ${params.pickup_location}` },
        '5': { type: 'TEXT', value: params.payment_method },
        '6': { type: 'TEXT', value: params.payment_status },
        '7': { type: 'TEXT', value: safeTxnId },
        '8': { type: 'TEXT', value: '' },
        '9': { type: 'TEXT', value: 'REQUESTED' },
      },
      liveExecutor: async () => {
        const res = await this.requestSyncJson<{
          bookings: BookingRecord[];
          listings: RentalListing[];
          notifications: AppNotification[];
          source: SyncSource;
        }>('/api/sync/bookings/checkout', {
          method: 'POST',
          body: JSON.stringify({
            ...params,
            borrower_roll_no: normalizedBorrowerRoll,
            transaction_id: safeTxnId,
            paid_at: paymentTimestamp,
          }),
        });
        const normalizedBookings = res.bookings.map(normalizeBookingRecord);
        const byId = new Map(this.db.bookings.map((b) => [b.id, b]));
        for (const b of normalizedBookings) byId.set(b.id, b);
        this.db.bookings = sortBookingsNewestFirst(Array.from(byId.values()));
        this.db.listings = res.listings ?? this.db.listings;
        this.db.notifications = res.notifications ?? this.db.notifications;
        saveDb(this.db);
        return {
          data: { bookings: normalizedBookings, notifications: res.notifications },
          source: res.source || 'shared-backend',
        };
      },
      demoExecutor: () => {
        const createdBookings: BookingRecord[] = [];
        for (const item of params.items) {
          const liveListing = this.db.listings.find((l) => l.id === item.listing.id);
          if (!liveListing || liveListing.status !== 'AVAILABLE') continue;
          const rent = calculateDurationPrice(liveListing.price, item.duration);
          const trimmedBorrowerName = (params.borrower_name || '').trim();
          const booking: BookingRecord = {
            id: generateId('ORD'),
            listing_id: liveListing.id,
            borrower_roll_no: normalizedBorrowerRoll,
            borrower_name:
              trimmedBorrowerName &&
              normalizeRollNumber(trimmedBorrowerName) !== normalizedBorrowerRoll
                ? trimmedBorrowerName
                : undefined,
            pickup_slot: params.pickup_slot,
            pickup_location: params.pickup_location,
            duration_label: item.duration,
            total_rent: rent,
            deposit_amount: liveListing.deposit,
            payment_method: params.payment_method,
            payment_status: params.payment_status,
            transaction_id: safeTxnId,
            paid_at: paymentTimestamp,
            handover_otp: '',
            status: 'REQUESTED',
            rating: null,
            return_on_time: true,
            messages: [
              {
                id: generateId('MSG'),
                sender_roll_no: normalizedBorrowerRoll,
                sender_name: params.borrower_name,
                text: `Ordered for ${item.duration} (${
                  params.payment_status === 'PAID'
                    ? `PAID via ${params.payment_method} • ${safeTxnId}`
                    : `CASH AT PICKUP • ₹${rent + liveListing.deposit}`
                }). Pickup at ${params.pickup_location}, ${params.pickup_slot}.`,
                sent_at: new Date().toISOString(),
              },
            ],
            created_at: new Date().toISOString(),
          };
          createdBookings.push(booking);

          this.pushNotification({
            recipient_roll_no: liveListing.owner_roll_no,
            booking_id: booking.id,
            title: 'New Rental Request',
            message: `${params.borrower_name} requested ${liveListing.title} (${
              params.payment_status === 'PAID' ? `Paid via ${params.payment_method}` : 'Cash at Pickup'
            }).`,
            tone: 'warning',
          });

          this.db.listings = this.db.listings.map((l) =>
            l.id === liveListing.id ? { ...l, status: 'RESERVED' } : l
          );
        }

        if (createdBookings.length === 0) {
          throw new Error('Selected items are no longer available.');
        }

        this.db.bookings = sortBookingsNewestFirst([...createdBookings, ...this.db.bookings]);
        saveDb(this.db);
        return { bookings: createdBookings, notifications: [...this.db.notifications] };
      },
      rowCountOf: (res) => res.bookings.length,
    });
  }

  async transitionBookingStatus(params: {
    booking_id: string;
    actor_roll_no: string;
    next_status: BookingStatus;
    otp_input?: string;
    rating?: number;
    return_condition?: 'Excellent' | 'Good' | 'Minor Wear' | 'Damaged';
    return_on_time?: boolean;
  }): Promise<{
    booking: BookingRecord;
    updatedUser?: UserRecord;
    emittedNotification?: AppNotification;
    allNotifications: AppNotification[];
  }> {
    const actor = normalizeRollNumber(params.actor_roll_no);

    return this.executeWithLiveSync({
      action: `ORDER_${params.next_status}`,
      statement:
        params.next_status === 'APPROVED' || params.next_status === 'CANCELLED'
          ? 'UPDATE BOOKINGS SET status = :1, handover_otp = :2 WHERE id = :3;'
          : params.next_status === 'COMPLETED'
            ? 'UPDATE BOOKINGS SET status = :1, rating = :2 WHERE id = :3;'
            : 'UPDATE BOOKINGS SET status = :1 WHERE id = :2;',
      bindings:
        params.next_status === 'COMPLETED'
          ? {
              '1': { type: 'TEXT', value: params.next_status },
              '2': { type: 'FIXED', value: String(params.rating ?? 5) },
              '3': { type: 'TEXT', value: params.booking_id },
            }
          : params.next_status === 'CANCELLED'
            ? {
                '1': { type: 'TEXT', value: params.next_status },
                '2': { type: 'TEXT', value: '' },
                '3': { type: 'TEXT', value: params.booking_id },
              }
            : {
                '1': { type: 'TEXT', value: params.next_status },
                '2': { type: 'TEXT', value: params.booking_id },
              },
      liveExecutor: async () => {
        const res = await this.requestSyncJson<{
          booking: BookingRecord;
          updatedUser?: UserRecord;
          listing?: RentalListing;
          emittedNotification?: AppNotification;
          allNotifications: AppNotification[];
          source: SyncSource;
        }>(`/api/sync/bookings/${encodeURIComponent(params.booking_id)}/transition`, {
          method: 'POST',
          body: JSON.stringify({ ...params, actor_roll_no: actor }),
        });
        const normalizedBooking = normalizeBookingRecord(res.booking);
        this.db.bookings = this.db.bookings.map((b) =>
          b.id === normalizedBooking.id ? normalizedBooking : b
        );
        if (res.listing) {
          this.db.listings = this.db.listings.map((l) =>
            l.id === res.listing!.id ? res.listing! : l
          );
        }
        if (res.updatedUser) {
          this.db.users = this.db.users.map((u) =>
            normalizeRollNumber(u.roll_no) === normalizeRollNumber(res.updatedUser!.roll_no)
              ? res.updatedUser!
              : u
          );
        }
        this.db.notifications = res.allNotifications ?? this.db.notifications;
        saveDb(this.db);
        return {
          data: {
            booking: normalizedBooking,
            updatedUser: res.updatedUser,
            emittedNotification: res.emittedNotification,
            allNotifications: res.allNotifications,
          },
          source: res.source || 'shared-backend',
        };
      },
      demoExecutor: () => {
        const existing = this.db.bookings.find((b) => b.id === params.booking_id);
        if (!existing) throw new Error('Order record not found.');
        const listing = this.db.listings.find((l) => l.id === existing.listing_id);
        if (!listing) throw new Error('Associated listing not found.');

        const isOwner = normalizeRollNumber(listing.owner_roll_no) === actor;
        const isBorrower = normalizeRollNumber(existing.borrower_roll_no) === actor;

        if (
          (params.next_status === 'APPROVED' ||
            params.next_status === 'READY_FOR_PICKUP' ||
            params.next_status === 'ACTIVE_BORROW' ||
            params.next_status === 'COMPLETED') &&
          !isOwner
        ) {
          throw new Error('Only the item Owner can perform this action.');
        }

        if (params.next_status === 'RETURN_PENDING' && !isBorrower) {
          throw new Error('Only the Borrower can initiate return.');
        }

        if (params.next_status === 'CANCELLED') {
          if (!isBorrower) {
            throw new Error('Only the Borrower can cancel this order.');
          }
          if (existing.status !== 'REQUESTED' && existing.status !== 'APPROVED') {
            throw new Error(
              'Orders can only be cancelled before pickup is ready or OTP handover.'
            );
          }
          const elapsedMs = Date.now() - new Date(existing.created_at).getTime();
          if (!Number.isFinite(elapsedMs) || elapsedMs > CANCEL_WINDOW_MS) {
            throw new Error('The 5-minute cancellation window has expired for this order.');
          }
        }

        assertValidTransition(existing.status, params.next_status);

        const generatedOtp =
          params.next_status === 'APPROVED'
            ? generateFourDigitOtp()
            : params.next_status === 'CANCELLED'
              ? ''
              : existing.handover_otp;

        if (params.next_status === 'ACTIVE_BORROW') {
          if (!existing.handover_otp || (params.otp_input || '').trim() !== existing.handover_otp) {
            throw new Error(
              'Incorrect 4-digit OTP. Ask the Borrower for the OTP on their I am Borrowing tab.'
            );
          }
        }

        const isCodPayment =
          existing.payment_status === 'COD_PENDING' ||
          existing.payment_method === 'Cash at Pickup';
        const nextRefundStatus: RefundStatus | undefined =
          params.next_status === 'CANCELLED'
            ? isCodPayment
              ? 'VOID'
              : 'REFUND_INITIATED'
            : existing.refund_status;

        const updatedBooking: BookingRecord = {
          ...existing,
          borrower_roll_no: normalizeRollNumber(existing.borrower_roll_no),
          handover_otp: generatedOtp,
          status: params.next_status,
          refund_status: nextRefundStatus,
          cancelled_at:
            params.next_status === 'CANCELLED'
              ? new Date().toISOString()
              : existing.cancelled_at,
          rating: params.next_status === 'COMPLETED' ? (params.rating ?? 5) : existing.rating,
          return_condition: params.return_condition ?? existing.return_condition,
          return_on_time: params.return_on_time ?? existing.return_on_time ?? true,
        };

        this.db.bookings = this.db.bookings.map((b) =>
          b.id === existing.id ? updatedBooking : b
        );

        let updatedUser: UserRecord | undefined;
        let emittedNotification: AppNotification | undefined;

        if (params.next_status === 'APPROVED') {
          emittedNotification = this.pushNotification({
            recipient_roll_no: existing.borrower_roll_no,
            booking_id: existing.id,
            title: 'Owner Accepted Order',
            message: `${listing.owner_name} accepted ${listing.title}. Your 4-digit OTP is ready.`,
            tone: 'info',
          });
        } else if (params.next_status === 'READY_FOR_PICKUP') {
          emittedNotification = this.pushNotification({
            recipient_roll_no: existing.borrower_roll_no,
            booking_id: existing.id,
            title: 'Ready for Pickup',
            message: `Your ${listing.title} is Ready for Pickup at ${existing.pickup_location}!`,
            tone: 'success',
          });
        } else if (params.next_status === 'ACTIVE_BORROW') {
          this.db.listings = this.db.listings.map((l) =>
            l.id === existing.listing_id ? { ...l, status: 'RENTED' } : l
          );
          emittedNotification = this.pushNotification({
            recipient_roll_no: existing.borrower_roll_no,
            booking_id: existing.id,
            title: 'Picked Up (OTP Verified)',
            message: `Handover confirmed for ${listing.title}. Have a great session!`,
            tone: 'success',
          });
        } else if (params.next_status === 'RETURN_PENDING') {
          emittedNotification = this.pushNotification({
            recipient_roll_no: listing.owner_roll_no,
            booking_id: existing.id,
            title: 'Return Requested',
            message: `Borrower initiated return for ${listing.title}. Inspect & confirm.`,
            tone: 'warning',
          });
        } else if (params.next_status === 'CANCELLED') {
          this.db.listings = this.db.listings.map((l) =>
            l.id === existing.listing_id ? { ...l, status: 'AVAILABLE' } : l
          );
          emittedNotification = this.pushNotification({
            recipient_roll_no: listing.owner_roll_no,
            booking_id: existing.id,
            title: 'Order Cancelled',
            message: `Borrower cancelled ${listing.title} within 5 minutes (${
              nextRefundStatus === 'VOID' ? 'COD VOID' : 'REFUND_INITIATED'
            }). Listing is available again.`,
            tone: 'warning',
          });
        } else if (params.next_status === 'COMPLETED') {
          this.db.listings = this.db.listings.map((l) =>
            l.id === existing.listing_id ? { ...l, status: 'AVAILABLE' } : l
          );
          const borrower = this.db.users.find(
            (u) => normalizeRollNumber(u.roll_no) === normalizeRollNumber(existing.borrower_roll_no)
          );
          if (borrower) {
            const newScore = calculateUpdatedTrustScore(
              borrower.trust_score,
              params.rating ?? 5,
              params.return_on_time ?? true
            );
            updatedUser = { ...borrower, trust_score: newScore };
            this.db.users = this.db.users.map((u) =>
              normalizeRollNumber(u.roll_no) === normalizeRollNumber(borrower.roll_no)
                ? updatedUser!
                : u
            );
          }
          emittedNotification = this.pushNotification({
            recipient_roll_no: existing.borrower_roll_no,
            booking_id: existing.id,
            title: 'Returned & Rated',
            message: `${listing.title} marked returned (${params.rating ?? 5}/5 stars). Trust score updated!`,
            tone: 'success',
          });
        }

        saveDb(this.db);
        return {
          booking: updatedBooking,
          updatedUser,
          emittedNotification,
          allNotifications: [...this.db.notifications],
        };
      },
      rowCountOf: () => 1,
    });
  }

  async addBookingMessage(params: {
    booking_id: string;
    sender_roll_no: string;
    sender_name: string;
    text: string;
  }): Promise<BookingRecord> {
    const trimmed = params.text.trim();
    if (!trimmed) throw new Error('Message cannot be empty.');
    const senderRoll = normalizeRollNumber(params.sender_roll_no);

    return this.executeWithLiveSync({
      action: 'APPEND_BOOKING_CHAT',
      statement: 'UPDATE BOOKINGS SET status = status WHERE id = :1;',
      bindings: { '1': { type: 'TEXT', value: params.booking_id } },
      liveExecutor: async () => {
        const res = await this.requestSyncJson<{ booking: BookingRecord; source: SyncSource }>(
          `/api/sync/bookings/${encodeURIComponent(params.booking_id)}/messages`,
          {
            method: 'POST',
            body: JSON.stringify({
              sender_roll_no: senderRoll,
              sender_name: params.sender_name,
              text: trimmed,
            }),
          }
        );
        const normalized = normalizeBookingRecord(res.booking);
        this.db.bookings = this.db.bookings.map((b) => (b.id === normalized.id ? normalized : b));
        saveDb(this.db);
        return { data: normalized, source: res.source || 'shared-backend' };
      },
      demoExecutor: () => {
        const existing = this.db.bookings.find((b) => b.id === params.booking_id);
        if (!existing) throw new Error('Booking not found.');
        const msg: ChatMessage = {
          id: generateId('MSG'),
          sender_roll_no: senderRoll,
          sender_name: params.sender_name,
          text: trimmed,
          sent_at: new Date().toISOString(),
        };
        const updated: BookingRecord = {
          ...existing,
          messages: [...existing.messages, msg],
        };
        this.db.bookings = this.db.bookings.map((b) => (b.id === existing.id ? updated : b));
        saveDb(this.db);
        return updated;
      },
      rowCountOf: () => 1,
    });
  }

  // --- RTU VIDEOS ---
  async fetchRtuVideos(): Promise<{ videos: RtuVideo[]; upvotedIds: string[] }> {
    return this.executeWithLiveSync({
      action: 'FETCH_RTU_VIDEOS',
      statement:
        'SELECT id, branch, sem, subject, unit, mode, title, youtube_url, timestamps_json, helpful_votes FROM RTU_VIDEOS ORDER BY helpful_votes DESC;',
      bindings: {},
      liveExecutor: async () => {
        const qs = this.activeViewerRoll
          ? `?viewer=${encodeURIComponent(this.activeViewerRoll)}`
          : '';
        const res = await this.requestSyncJson<SyncStateSnapshot>(`/api/sync/state${qs}`);
        this.db.rtuVideos = res.rtuVideos;
        this.db.upvotedVideoIds = res.upvotedVideoIds;
        saveDb(this.db);
        return {
          data: { videos: res.rtuVideos, upvotedIds: res.upvotedVideoIds },
          source: res.source,
        };
      },
      demoExecutor: () => ({
        videos: [...this.db.rtuVideos],
        upvotedIds: [...this.db.upvotedVideoIds],
      }),
      rowCountOf: (res) => res.videos.length,
    });
  }

  async upvoteRtuVideo(videoId: string): Promise<{ video: RtuVideo; upvoted: boolean }> {
    return this.executeWithLiveSync({
      action: 'UPVOTE_RTU_VIDEO',
      statement: 'UPDATE RTU_VIDEOS SET helpful_votes = helpful_votes + :1 WHERE id = :2;',
      bindings: {
        '1': { type: 'FIXED', value: '1' },
        '2': { type: 'TEXT', value: videoId },
      },
      liveExecutor: async () => {
        const res = await this.requestSyncJson<{ video: RtuVideo; upvoted: boolean }>(
          `/api/sync/rtu/${encodeURIComponent(videoId)}/upvote`,
          {
            method: 'POST',
            body: JSON.stringify({ roll_no: this.activeViewerRoll }),
          }
        );
        this.db.rtuVideos = this.db.rtuVideos.map((v) =>
          v.id === videoId ? res.video : v
        );
        this.db.upvotedVideoIds = res.upvoted
          ? [...new Set([...this.db.upvotedVideoIds, videoId])]
          : this.db.upvotedVideoIds.filter((id) => id !== videoId);
        saveDb(this.db);
        return { data: res, source: 'shared-backend' };
      },
      demoExecutor: () => {
        const existing = this.db.rtuVideos.find((v) => v.id === videoId);
        if (!existing) throw new Error('Video not found.');
        const alreadyUpvoted = this.db.upvotedVideoIds.includes(videoId);
        const delta = alreadyUpvoted ? -1 : 1;
        const updatedVideo: RtuVideo = {
          ...existing,
          helpful_votes: Math.max(0, existing.helpful_votes + delta),
        };
        this.db.rtuVideos = this.db.rtuVideos.map((v) =>
          v.id === videoId ? updatedVideo : v
        );
        this.db.upvotedVideoIds = alreadyUpvoted
          ? this.db.upvotedVideoIds.filter((id) => id !== videoId)
          : [...this.db.upvotedVideoIds, videoId];
        saveDb(this.db);
        return { video: updatedVideo, upvoted: !alreadyUpvoted };
      },
      rowCountOf: () => 1,
    });
  }

  // --- ANALYTICS ---
  async fetchCampusInsights(): Promise<CampusInsightsData> {
    return this.executeWithLiveSync({
      action: 'ANALYTICS_AGGREGATE',
      statement:
        'SELECT problem_category, COUNT(*) AS listing_count, SUM(price) AS active_value FROM RENTAL_LISTINGS GROUP BY problem_category;',
      bindings: {},
      liveExecutor: async () => {
        const qs = this.activeViewerRoll
          ? `?viewer=${encodeURIComponent(this.activeViewerRoll)}`
          : '';
        const res = await this.requestSyncJson<SyncStateSnapshot>(`/api/sync/state${qs}`);
        this.db.users = res.users;
        this.db.listings = res.listings;
        this.db.bookings = res.bookings;
        this.db.demandLogs = res.demandLogs;
        this.db.rtuVideos = res.rtuVideos;
        return { data: this.computeInsightsFromDb(), source: res.source };
      },
      demoExecutor: () => this.computeInsightsFromDb(),
      rowCountOf: (res) =>
        res.mostRequestedUnavailable.length + res.categoryMetrics.length + res.topRtuSubjects.length,
    });
  }

  private computeInsightsFromDb(): CampusInsightsData {
    const demandMap = new Map<
      string,
      { query: string; category: string; requests: number; notifyCount: number }
    >();
    let zeroMatches = 0;

    for (const row of this.db.demandLogs) {
      if (!row.found_match) {
        zeroMatches += 1;
        const key = row.query_text.trim().toLowerCase();
        const current = demandMap.get(key) ?? {
          query: row.query_text.trim(),
          category:
            row.category === 'RTU_EXAM_RESCUE'
              ? 'RTU Rescue'
              : row.category === 'ALL'
                ? 'General'
                : PROBLEM_CATEGORY_LABELS[row.category],
          requests: 0,
          notifyCount: 0,
        };
        current.requests += 1;
        if (row.priority_notify) current.notifyCount += 1;
        demandMap.set(key, current);
      }
    }

    const mostRequestedUnavailable = Array.from(demandMap.values())
      .sort((a, b) => b.requests - a.requests || b.notifyCount - a.notifyCount)
      .slice(0, 6);

    const categories = Object.keys(
      PROBLEM_CATEGORY_LABELS
    ) as (keyof typeof PROBLEM_CATEGORY_LABELS)[];
    const categoryMetrics = categories.map((cat) => {
      const catListings = this.db.listings.filter((l) => l.problem_category === cat);
      const catListingIds = new Set(catListings.map((l) => l.id));
      const catBookings = this.db.bookings.filter((b) => catListingIds.has(b.listing_id));
      const revenue = catBookings.reduce((sum, b) => sum + (b.total_rent || 0), 0);
      const savings = Math.round(revenue * 2.4 + catListings.length * 180);
      return {
        category: cat,
        label: PROBLEM_CATEGORY_LABELS[cat],
        listings: catListings.length,
        activeBookings: catBookings.length,
        revenue,
        savings,
      };
    });

    const subjectMap = new Map<
      string,
      { subject: string; unit: string; branch: string; votes: number }
    >();
    for (const vid of this.db.rtuVideos) {
      const key = `${vid.subject}__${vid.unit}`;
      const prev = subjectMap.get(key) ?? {
        subject: vid.subject,
        unit: `Unit ${vid.unit}`,
        branch: vid.branch,
        votes: 0,
      };
      prev.votes += vid.helpful_votes;
      subjectMap.set(key, prev);
    }

    const topRtuSubjects = Array.from(subjectMap.values())
      .sort((a, b) => b.votes - a.votes)
      .slice(0, 6);

    const completedBookings = this.db.bookings.filter((b) => b.status === 'COMPLETED');
    const onTimeCount = completedBookings.filter((b) => b.return_on_time !== false).length;
    const onTimeReturnRate =
      completedBookings.length > 0
        ? Math.round((onTimeCount / completedBookings.length) * 100)
        : 100;

    const totalSavings = categoryMetrics.reduce((acc, c) => acc + c.savings, 0);
    const totalDemandQueries = this.db.demandLogs.length;
    const zeroMatchRate =
      totalDemandQueries > 0 ? Math.round((zeroMatches / totalDemandQueries) * 100) : 0;

    return {
      mostRequestedUnavailable,
      categoryMetrics,
      topRtuSubjects,
      totalVerifiedUsers: this.db.users.filter((u) => u.verified_status === 'VERIFIED').length,
      onTimeReturnRate,
      totalActiveListings: this.db.listings.filter((l) => l.status === 'AVAILABLE').length,
      totalSavings,
      totalDemandQueries,
      zeroMatchRate,
    };
  }
}

export const snowflakeService = new SnowflakeService();
