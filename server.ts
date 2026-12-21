import express from 'express';
import type { Request, Response } from 'express';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  SEED_BOOKINGS,
  SEED_DEMAND_LOGS,
  SEED_LISTINGS,
  SEED_NOTIFICATIONS,
  SEED_RTU_VIDEOS,
  SEED_USERS,
} from './src/data/seedData.ts';
import type {
  AppNotification,
  BookingRecord,
  BookingStatus,
  BranchCode,
  CartItem,
  ChatMessage,
  PaymentMethod,
  PaymentStatus,
  RefundStatus,
  RentalListing,
  RtuVideo,
  SearchCategory,
  SearchDemandLog,
  SqlBinding,
  SyncSource,
  UserRecord,
} from './src/types/index.ts';
import {
  assertValidTransition,
  calculateDurationPrice,
  calculateUpdatedTrustScore,
  CANCEL_WINDOW_MS,
  generateFourDigitOtp,
} from './src/utils/stateMachine.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const isProduction = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 3000;
const STATE_DIR = path.resolve(__dirname, 'data');
const STATE_FILE = path.join(STATE_DIR, 'campusvault_state.json');

interface SnowflakeConfig {
  accountUrl: string;
  token: string;
  warehouse: string;
  database: string;
  schema: string;
}

interface SnowflakeProxyBody {
  statement?: unknown;
  bindings?: unknown;
  timeout?: unknown;
}

interface SharedDatabase {
  users: UserRecord[];
  listings: RentalListing[];
  bookings: BookingRecord[];
  notifications: AppNotification[];
  demandLogs: SearchDemandLog[];
  rtuVideos: RtuVideo[];
  upvotedByUser: Record<string, string[]>;
  updatedAt: string;
}

function normRoll(raw: unknown): string {
  return String(raw ?? '').trim().replace(/\s+/g, '').toUpperCase();
}

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  const ts = Date.now().toString(36).slice(-4).toUpperCase();
  return `${prefix}-${ts}${rand}`;
}

function createInitialSharedDb(): SharedDatabase {
  return {
    users: structuredClone(SEED_USERS).map((u) => ({ ...u, roll_no: normRoll(u.roll_no) })),
    listings: structuredClone(SEED_LISTINGS).map((l) => ({
      ...l,
      owner_roll_no: normRoll(l.owner_roll_no),
    })),
    bookings: structuredClone(SEED_BOOKINGS).map((b) => ({
      ...b,
      borrower_roll_no: normRoll(b.borrower_roll_no),
    })),
    notifications: structuredClone(SEED_NOTIFICATIONS).map((n) => ({
      ...n,
      recipient_roll_no: normRoll(n.recipient_roll_no),
    })),
    demandLogs: structuredClone(SEED_DEMAND_LOGS),
    rtuVideos: structuredClone(SEED_RTU_VIDEOS),
    upvotedByUser: {},
    updatedAt: new Date().toISOString(),
  };
}

function ensureSeedDefaults(db: SharedDatabase): { db: SharedDatabase; healed: boolean } {
  let healed = false;

  const users = Array.isArray(db.users)
    ? db.users.map((u) => ({ ...u, roll_no: normRoll(u.roll_no) }))
    : [];
  const existingRolls = new Set(users.map((u) => u.roll_no));
  for (const seedUser of SEED_USERS) {
    const roll = normRoll(seedUser.roll_no);
    if (!existingRolls.has(roll)) {
      users.push({ ...structuredClone(seedUser), roll_no: roll });
      existingRolls.add(roll);
      healed = true;
    }
  }

  let listings = Array.isArray(db.listings)
    ? db.listings.map((l) => ({ ...l, owner_roll_no: normRoll(l.owner_roll_no) }))
    : [];
  const wasListingsEmpty = listings.length === 0;
  if (wasListingsEmpty) {
    listings = structuredClone(SEED_LISTINGS).map((l) => ({
      ...l,
      owner_roll_no: normRoll(l.owner_roll_no),
    }));
    healed = true;
  }

  let bookings = Array.isArray(db.bookings)
    ? db.bookings.map((b) => ({ ...b, borrower_roll_no: normRoll(b.borrower_roll_no) }))
    : [];
  if (!Array.isArray(db.bookings) || (wasListingsEmpty && bookings.length === 0)) {
    bookings = structuredClone(SEED_BOOKINGS).map((b) => ({
      ...b,
      borrower_roll_no: normRoll(b.borrower_roll_no),
    }));
    healed = true;
  }
  bookings = bookings.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );

  const notifications = Array.isArray(db.notifications)
    ? db.notifications.map((n) => ({
        ...n,
        recipient_roll_no: normRoll(n.recipient_roll_no),
      }))
    : (() => {
        healed = true;
        return structuredClone(SEED_NOTIFICATIONS).map((n) => ({
          ...n,
          recipient_roll_no: normRoll(n.recipient_roll_no),
        }));
      })();

  const demandLogs = Array.isArray(db.demandLogs)
    ? db.demandLogs
    : (() => {
        healed = true;
        return structuredClone(SEED_DEMAND_LOGS);
      })();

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
      bookings,
      notifications,
      demandLogs,
      rtuVideos,
      upvotedByUser:
        db.upvotedByUser && typeof db.upvotedByUser === 'object' ? db.upvotedByUser : {},
      updatedAt:
        typeof db.updatedAt === 'string' ? db.updatedAt : new Date().toISOString(),
    },
    healed,
  };
}

function readSharedDb(): SharedDatabase {
  try {
    if (!fs.existsSync(STATE_FILE)) {
      const seed = createInitialSharedDb();
      writeSharedDb(seed);
      return seed;
    }
    const raw = fs.readFileSync(STATE_FILE, 'utf-8');
    if (!raw.trim()) {
      const seed = createInitialSharedDb();
      writeSharedDb(seed);
      return seed;
    }
    const parsed = JSON.parse(raw) as Partial<SharedDatabase>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !Array.isArray(parsed.users) ||
      !Array.isArray(parsed.listings) ||
      !Array.isArray(parsed.bookings)
    ) {
      const seed = createInitialSharedDb();
      writeSharedDb(seed);
      return seed;
    }
    const { db, healed } = ensureSeedDefaults(parsed as SharedDatabase);
    if (healed) {
      writeSharedDb(db);
    }
    return db;
  } catch {
    const seed = createInitialSharedDb();
    writeSharedDb(seed);
    return seed;
  }
}

function writeSharedDb(db: SharedDatabase): void {
  try {
    fs.mkdirSync(STATE_DIR, { recursive: true });
    db.updatedAt = new Date().toISOString();
    const tmpFile = `${STATE_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(db, null, 2), 'utf-8');
    fs.renameSync(tmpFile, STATE_FILE);
  } catch (err) {
    console.error('Failed to persist shared CampusVault state:', err);
  }
}

let sharedDb: SharedDatabase = readSharedDb();

function resolveBorrowerNameForBooking(
  booking: BookingRecord,
  users: UserRecord[]
): string | undefined {
  const roll = normRoll(booking.borrower_roll_no);
  const direct = typeof booking.borrower_name === 'string' ? booking.borrower_name.trim() : '';
  if (direct && normRoll(direct) !== roll) return direct;

  const user = users.find((u) => normRoll(u.roll_no) === roll);
  if (user?.name && user.name.trim() && normRoll(user.name) !== roll) {
    return user.name.trim();
  }

  const msgMatch = Array.isArray(booking.messages)
    ? booking.messages.find(
        (m) =>
          normRoll(m.sender_roll_no) === roll &&
          typeof m.sender_name === 'string' &&
          m.sender_name.trim() &&
          normRoll(m.sender_name) !== roll
      )
    : undefined;
  return msgMatch?.sender_name?.trim();
}

function maskBookingsForViewer(bookings: BookingRecord[], viewerRoll: string): BookingRecord[] {
  const viewer = normRoll(viewerRoll);
  return bookings.map((b) => {
    const resolvedName = resolveBorrowerNameForBooking(b, sharedDb.users);
    return {
      ...b,
      borrower_roll_no: normRoll(b.borrower_roll_no),
      ...(resolvedName ? { borrower_name: resolvedName } : {}),
      // Handover OTP is only visible to the booking's borrower and NEVER when cancelled
      handover_otp:
        b.status !== 'CANCELLED' && viewer && normRoll(b.borrower_roll_no) === viewer
          ? b.handover_otp
          : '',
    };
  });
}

function pushSharedNotification(
  db: SharedDatabase,
  params: {
    recipient_roll_no: string;
    booking_id?: string;
    title: string;
    message: string;
    tone: 'info' | 'success' | 'warning';
  }
): AppNotification {
  const note: AppNotification = {
    id: generateId('NTF'),
    recipient_roll_no: normRoll(params.recipient_roll_no),
    booking_id: params.booking_id,
    title: params.title,
    message: params.message,
    read: false,
    tone: params.tone,
    created_at: new Date().toISOString(),
  };
  db.notifications = [note, ...db.notifications].slice(0, 80);
  return note;
}

function getSnowflakeConfig(): SnowflakeConfig | null {
  const accountUrl = (process.env.SNOWFLAKE_ACCOUNT_URL || '').trim().replace(/\/+$/, '');
  const token = (process.env.SNOWFLAKE_TOKEN || '').trim();
  const warehouse = (process.env.SNOWFLAKE_WAREHOUSE || 'COMPUTE_WH').trim();
  const database = (process.env.SNOWFLAKE_DATABASE || 'JECRC_CAMPUSVAULT').trim();
  const schema = (process.env.SNOWFLAKE_SCHEMA || 'PUBLIC').trim();

  if (!accountUrl || !token || token === 'MY_SNOWFLAKE_TOKEN') {
    return null;
  }

  return { accountUrl, token, warehouse, database, schema };
}

function isAllowedSnowflakeHost(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    // Only allow official Snowflake account hostnames to prevent SSRF
    if (!host.endsWith('.snowflakecomputing.com')) return null;
    if (
      host === 'localhost' ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host === '169.254.169.254'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function isSafeSingleStatement(sql: string): boolean {
  const trimmed = sql.trim();
  if (!trimmed || trimmed.length > 8000) return false;
  // Strip single trailing semicolon and disallow multi-statement chaining
  const withoutTrailing = trimmed.endsWith(';') ? trimmed.slice(0, -1).trim() : trimmed;
  if (withoutTrailing.includes(';')) return false;
  if (/^\s*(SELECT|INSERT|UPDATE)\b/i.test(withoutTrailing)) {
    return true;
  }
  return false;
}

function isValidBindings(bindings: unknown): bindings is Record<string, { type: string; value: string }> {
  if (bindings === undefined) return true;
  if (!bindings || typeof bindings !== 'object' || Array.isArray(bindings)) return false;
  for (const [key, entry] of Object.entries(bindings)) {
    if (!/^[a-zA-Z0-9_]+$/.test(key)) return false;
    if (!entry || typeof entry !== 'object') return false;
    const rec = entry as Record<string, unknown>;
    if (typeof rec.type !== 'string' || typeof rec.value !== 'string') return false;
  }
  return true;
}

async function executeSnowflakeStatement(
  statement: string,
  bindings: Record<string, SqlBinding> = {},
  timeoutSeconds = 20
): Promise<{ ok: boolean; status: number; payload: Record<string, unknown> | null; latencyMs: number; error?: string }> {
  const started = Date.now();
  const config = getSnowflakeConfig();
  if (!config) {
    return { ok: false, status: 503, payload: null, latencyMs: 0, error: 'Snowflake not configured.' };
  }
  const allowedUrl = isAllowedSnowflakeHost(config.accountUrl);
  if (!allowedUrl) {
    return { ok: false, status: 400, payload: null, latencyMs: 0, error: 'Invalid Snowflake URL.' };
  }

  try {
    const endpoint = new URL('/api/v2/statements', allowedUrl).toString();
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'JECRC-CampusVault/1.0',
      },
      body: JSON.stringify({
        statement,
        bindings,
        timeout: timeoutSeconds,
        warehouse: config.warehouse,
        database: config.database,
        schema: config.schema,
      }),
    });
    const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    return {
      ok: response.ok,
      status: response.status,
      payload,
      latencyMs: Date.now() - started,
      error: response.ok ? undefined : String(payload?.message ?? `HTTP ${response.status}`),
    };
  } catch {
    return {
      ok: false,
      status: 502,
      payload: null,
      latencyMs: Date.now() - started,
      error: 'Unable to reach Snowflake SQL REST API endpoint.',
    };
  }
}

function getActiveSource(snowflakeOk: boolean): SyncSource {
  return snowflakeOk ? 'snowflake' : 'shared-backend';
}

function rowsFromSnowflakePayload(payload: Record<string, unknown> | null): Record<string, string | null>[] {
  if (!payload) return [];
  const meta = payload.resultSetMetaData as { rowType?: { name: string }[] } | undefined;
  const data = payload.data as unknown;
  if (!meta?.rowType || !Array.isArray(data)) return [];
  const cols = meta.rowType.map((c) => c.name.toLowerCase());
  return data.map((row) => {
    const obj: Record<string, string | null> = {};
    if (Array.isArray(row)) {
      cols.forEach((col, idx) => {
        obj[col] = row[idx] === null || row[idx] === undefined ? null : String(row[idx]);
      });
    }
    return obj;
  });
}

async function hydrateUsersFromSnowflakeIfConfigured(): Promise<boolean> {
  if (!getSnowflakeConfig()) return false;
  const res = await executeSnowflakeStatement(
    'SELECT roll_no, name, branch, sem, trust_score, verified_status, created_at FROM USERS ORDER BY created_at DESC;',
    {}
  );
  if (!res.ok) return false;
  const rows = rowsFromSnowflakePayload(res.payload);
  if (rows.length === 0) return true;

  const byRoll = new Map<string, UserRecord>(
    sharedDb.users.map((u) => [normRoll(u.roll_no), { ...u, roll_no: normRoll(u.roll_no) }])
  );
  for (const r of rows) {
    const roll = normRoll(r.roll_no);
    if (!roll) continue;
    const local = byRoll.get(roll);
    byRoll.set(roll, {
      roll_no: roll,
      name: (r.name || local?.name || roll).trim(),
      branch: (r.branch as BranchCode) || local?.branch || 'CSE',
      sem: r.sem !== null && r.sem !== undefined ? Number(r.sem) : (local?.sem ?? 1),
      trust_score:
        r.trust_score !== null && r.trust_score !== undefined
          ? Number(r.trust_score)
          : (local?.trust_score ?? 4.5),
      verified_status:
        (r.verified_status as UserRecord['verified_status']) ||
        local?.verified_status ||
        'VERIFIED',
      created_at: r.created_at || local?.created_at || new Date().toISOString(),
    });
  }
  sharedDb.users = Array.from(byRoll.values());
  writeSharedDb(sharedDb);
  return true;
}

async function hydrateListingsFromSnowflakeIfConfigured(): Promise<boolean> {
  if (!getSnowflakeConfig()) return false;
  const res = await executeSnowflakeStatement(
    'SELECT id, owner_roll_no, title, problem_category, duration_type, price, deposit, hostel_block, size, condition, status FROM RENTAL_LISTINGS ORDER BY id DESC;',
    {}
  );
  if (!res.ok) return false;
  const rows = rowsFromSnowflakePayload(res.payload);
  if (rows.length === 0) return true;

  const byId = new Map<string, RentalListing>(
    sharedDb.listings.map((l) => [l.id, { ...l, owner_roll_no: normRoll(l.owner_roll_no) }])
  );
  for (const r of rows) {
    if (!r.id || !r.owner_roll_no || !r.title) continue;
    const ownerRoll = normRoll(r.owner_roll_no);
    const local = byId.get(r.id);
    const ownerUser = sharedDb.users.find((u) => normRoll(u.roll_no) === ownerRoll);
    byId.set(r.id, {
      id: r.id,
      owner_roll_no: ownerRoll,
      owner_name: local?.owner_name || ownerUser?.name || ownerRoll,
      title: r.title,
      description: local?.description || '',
      problem_category:
        (r.problem_category as RentalListing['problem_category']) ||
        local?.problem_category ||
        'URGENT_PRACTICAL',
      duration_type:
        (r.duration_type as RentalListing['duration_type']) ||
        local?.duration_type ||
        'DAILY',
      price: r.price !== null && r.price !== undefined ? Number(r.price) : (local?.price ?? 0),
      deposit:
        r.deposit !== null && r.deposit !== undefined ? Number(r.deposit) : (local?.deposit ?? 0),
      hostel_block: r.hostel_block || local?.hostel_block || 'Main Gate',
      size: r.size || local?.size || 'Free Size',
      condition:
        (r.condition as RentalListing['condition']) || local?.condition || 'Good',
      status: (r.status as RentalListing['status']) || local?.status || 'AVAILABLE',
      urgent_pickup: local?.urgent_pickup ?? false,
      image_url: local?.image_url,
      image_kind: local?.image_kind || 'lab_coat',
      branch_tag: local?.branch_tag,
      sem_tag: local?.sem_tag,
      created_at: local?.created_at || new Date().toISOString(),
    });
  }
  sharedDb.listings = Array.from(byId.values());
  writeSharedDb(sharedDb);
  return true;
}

async function hydrateBookingsFromSnowflakeIfConfigured(): Promise<boolean> {
  if (!getSnowflakeConfig()) return false;
  const res = await executeSnowflakeStatement(
    'SELECT id, listing_id, borrower_roll_no, pickup_slot, payment_method, payment_status, transaction_id, handover_otp, status, rating, created_at FROM BOOKINGS ORDER BY created_at DESC;',
    {}
  );
  if (!res.ok) return false;
  const rows = rowsFromSnowflakePayload(res.payload);
  if (rows.length === 0) return true;

  const existingById = new Map(sharedDb.bookings.map((b) => [b.id, b]));
  const merged: BookingRecord[] = rows
    .filter((r) => Boolean(r.id && r.listing_id && r.borrower_roll_no))
    .map((r) => {
      const id = r.id!;
      const local = existingById.get(id);
      const listing = sharedDb.listings.find((l) => l.id === r.listing_id);
      const rawStatus = (r.status || local?.status || 'REQUESTED').toUpperCase();
      const status = (rawStatus === 'PENDING' ? 'REQUESTED' : rawStatus) as BookingStatus;
      const paymentMethod = (r.payment_method as PaymentMethod) || local?.payment_method || 'UPI';
      const paymentStatus =
        (r.payment_status as PaymentStatus) ||
        local?.payment_status ||
        (paymentMethod === 'Cash at Pickup' ? 'COD_PENDING' : 'PAID');
      const isCod = paymentStatus === 'COD_PENDING' || paymentMethod === 'Cash at Pickup';
      const refundStatus: RefundStatus | undefined =
        status === 'CANCELLED'
          ? local?.refund_status && local.refund_status !== 'NONE'
            ? local.refund_status
            : isCod
              ? 'VOID'
              : 'REFUND_INITIATED'
          : local?.refund_status;
      return {
        id,
        listing_id: r.listing_id!,
        borrower_roll_no: normRoll(r.borrower_roll_no),
        borrower_name: resolveBorrowerNameForBooking(
          {
            ...(local ?? ({} as BookingRecord)),
            borrower_roll_no: normRoll(r.borrower_roll_no),
            borrower_name: local?.borrower_name,
            messages: local?.messages ?? [],
          },
          sharedDb.users
        ),
        pickup_slot: r.pickup_slot || local?.pickup_slot || 'Today, 6:00 PM',
        pickup_location: local?.pickup_location || listing?.hostel_block || 'Main Gate',
        duration_label: local?.duration_label || '1 Day',
        total_rent: local?.total_rent ?? listing?.price ?? 0,
        deposit_amount: local?.deposit_amount ?? listing?.deposit ?? 0,
        payment_method: paymentMethod,
        payment_status: paymentStatus,
        refund_status: refundStatus,
        cancelled_at: status === 'CANCELLED' ? local?.cancelled_at : undefined,
        transaction_id: r.transaction_id || local?.transaction_id,
        paid_at: local?.paid_at || r.created_at || new Date().toISOString(),
        handover_otp: status === 'CANCELLED' ? '' : (r.handover_otp ?? local?.handover_otp ?? ''),
        status,
        rating: r.rating !== null && r.rating !== undefined ? Number(r.rating) : (local?.rating ?? null),
        return_condition: local?.return_condition,
        return_on_time: local?.return_on_time ?? true,
        messages: local?.messages ?? [],
        created_at: r.created_at || local?.created_at || new Date().toISOString(),
      };
    });

  // Snowflake is source of truth when configured & reachable
  sharedDb.bookings = merged.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
  writeSharedDb(sharedDb);
  return true;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/snowflake/status', (_req: Request, res: Response) => {
    const config = getSnowflakeConfig();
    const parsedHost = config ? isAllowedSnowflakeHost(config.accountUrl)?.hostname ?? null : null;
    const configured = Boolean(config && parsedHost);

    res.json({
      configured,
      mode: configured ? 'live' : 'demo',
      database: process.env.SNOWFLAKE_DATABASE || 'JECRC_CAMPUSVAULT',
      schema: process.env.SNOWFLAKE_SCHEMA || 'PUBLIC',
      warehouse: process.env.SNOWFLAKE_WAREHOUSE || 'COMPUTE_WH',
      accountHost: parsedHost,
      sharedSyncEnabled: true,
    });
  });

  app.post('/api/snowflake/statements', async (req: Request, res: Response) => {
    const started = Date.now();
    const config = getSnowflakeConfig();

    if (!config) {
      res.status(503).json({
        fallback: true,
        error: 'Snowflake credentials are not configured on the server.',
        latencyMs: Date.now() - started,
      });
      return;
    }

    const allowedUrl = isAllowedSnowflakeHost(config.accountUrl);
    if (!allowedUrl) {
      res.status(400).json({
        fallback: true,
        error: 'SNOWFLAKE_ACCOUNT_URL must be a valid HTTPS *.snowflakecomputing.com endpoint.',
        latencyMs: Date.now() - started,
      });
      return;
    }

    const body = (req.body || {}) as SnowflakeProxyBody;
    if (typeof body.statement !== 'string' || !isSafeSingleStatement(body.statement)) {
      res.status(400).json({
        fallback: false,
        error: 'Only single parameterized SELECT, INSERT, or UPDATE statements are permitted.',
        latencyMs: Date.now() - started,
      });
      return;
    }

    if (!isValidBindings(body.bindings)) {
      res.status(400).json({
        fallback: false,
        error: 'Invalid SQL parameter bindings format.',
        latencyMs: Date.now() - started,
      });
      return;
    }

    const timeoutSeconds =
      typeof body.timeout === 'number' && Number.isFinite(body.timeout)
        ? Math.min(Math.max(Math.round(body.timeout), 5), 60)
        : 30;

    const result = await executeSnowflakeStatement(
      body.statement,
      (body.bindings ?? {}) as Record<string, SqlBinding>,
      timeoutSeconds
    );
    if (!result.payload && result.status === 502) {
      res.status(502).json({
        fallback: true,
        error: result.error || 'Unable to reach Snowflake SQL REST API endpoint.',
        latencyMs: result.latencyMs,
      });
      return;
    }
    res.status(result.status).json({
      ...(result.payload && typeof result.payload === 'object' ? result.payload : {}),
      latencyMs: result.latencyMs,
    });
  });

  // --- SHARED CROSS-DEVICE SYNC API (Snowflake-first, durable server store fallback) ---
  app.get('/api/sync/state', async (req: Request, res: Response) => {
    const viewerRoll = normRoll(req.query.viewer);
    const [sfUsersOk, sfListingsOk, sfBookingsOk] = await Promise.all([
      hydrateUsersFromSnowflakeIfConfigured(),
      hydrateListingsFromSnowflakeIfConfigured(),
      hydrateBookingsFromSnowflakeIfConfigured(),
    ]);
    const sortedBookings = [...sharedDb.bookings].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

    res.json({
      users: sharedDb.users.map((u) => ({ ...u, roll_no: normRoll(u.roll_no) })),
      listings: sharedDb.listings.map((l) => ({
        ...l,
        owner_roll_no: normRoll(l.owner_roll_no),
      })),
      bookings: maskBookingsForViewer(sortedBookings, viewerRoll),
      notifications: viewerRoll
        ? sharedDb.notifications.filter((n) => normRoll(n.recipient_roll_no) === viewerRoll)
        : sharedDb.notifications,
      demandLogs: sharedDb.demandLogs,
      rtuVideos: sharedDb.rtuVideos,
      upvotedVideoIds: viewerRoll ? (sharedDb.upvotedByUser[viewerRoll] ?? []) : [],
      source: getActiveSource(sfUsersOk || sfListingsOk || sfBookingsOk),
      syncedAt: new Date().toISOString(),
      updatedAt: sharedDb.updatedAt,
    });
  });

  app.get('/api/sync/users/:rollNo', async (req: Request, res: Response) => {
    const roll = normRoll(req.params.rollNo);
    const sfOk = await hydrateUsersFromSnowflakeIfConfigured();
    const user = sharedDb.users.find((u) => normRoll(u.roll_no) === roll) ?? null;
    res.json({
      user,
      source: getActiveSource(sfOk),
    });
  });

  app.post('/api/sync/users', async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      roll_no?: unknown;
      name?: unknown;
      branch?: unknown;
      sem?: unknown;
    };
    const roll = normRoll(body.roll_no);
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    const branch = (typeof body.branch === 'string' ? body.branch : 'CSE') as BranchCode;
    const sem = Number.isFinite(Number(body.sem)) ? Math.min(8, Math.max(1, Number(body.sem))) : 1;

    if (!/^\d{2}JE\d{4}$/i.test(roll)) {
      res.status(400).json({ error: 'Invalid JECRC Student ID format (YYJE####).' });
      return;
    }
    if (name.length < 2) {
      res.status(400).json({ error: 'Student name must be at least 2 characters.' });
      return;
    }

    const existing = sharedDb.users.find((u) => normRoll(u.roll_no) === roll);
    if (existing) {
      res.status(409).json({ error: `DUPLICATE_ROLL::${roll}`, user: existing });
      return;
    }

    const created: UserRecord = {
      roll_no: roll,
      name,
      branch,
      sem,
      trust_score: 4.5,
      verified_status: 'VERIFIED',
      created_at: new Date().toISOString(),
    };

    const sfRes = await executeSnowflakeStatement(
      'INSERT INTO USERS (roll_no, name, branch, sem, trust_score, verified_status, created_at) VALUES (:1, :2, :3, :4, :5, :6, CURRENT_TIMESTAMP());',
      {
        '1': { type: 'TEXT', value: created.roll_no },
        '2': { type: 'TEXT', value: created.name },
        '3': { type: 'TEXT', value: created.branch },
        '4': { type: 'FIXED', value: String(created.sem) },
        '5': { type: 'REAL', value: String(created.trust_score) },
        '6': { type: 'TEXT', value: created.verified_status },
      }
    );

    sharedDb.users = [created, ...sharedDb.users];
    writeSharedDb(sharedDb);
    res.status(201).json({ user: created, source: getActiveSource(sfRes.ok) });
  });

  app.post('/api/sync/listings', async (req: Request, res: Response) => {
    const body = (req.body || {}) as Partial<RentalListing>;
    const ownerRoll = normRoll(body.owner_roll_no);
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const price = Number(body.price);
    const deposit = Number(body.deposit);

    if (!ownerRoll || !title || !Number.isFinite(price) || price < 0 || !Number.isFinite(deposit) || deposit < 0) {
      res.status(400).json({ error: 'Invalid listing payload.' });
      return;
    }

    const owner = sharedDb.users.find((u) => normRoll(u.roll_no) === ownerRoll);
    const newListing: RentalListing = {
      id: generateId('LST'),
      owner_roll_no: ownerRoll,
      owner_name: (typeof body.owner_name === 'string' && body.owner_name.trim()) || owner?.name || ownerRoll,
      title,
      description: typeof body.description === 'string' ? body.description.trim() : '',
      problem_category: body.problem_category || 'URGENT_PRACTICAL',
      duration_type: body.duration_type || 'DAILY',
      price,
      deposit,
      hostel_block: typeof body.hostel_block === 'string' ? body.hostel_block.trim() : 'Main Gate',
      size: typeof body.size === 'string' ? body.size.trim() : 'Free Size',
      condition: body.condition || 'Good',
      status: 'AVAILABLE',
      urgent_pickup: Boolean(body.urgent_pickup),
      image_url: typeof body.image_url === 'string' ? body.image_url : undefined,
      image_kind: body.image_kind || 'lab_coat',
      branch_tag: body.branch_tag,
      sem_tag: body.sem_tag,
      created_at: new Date().toISOString(),
    };

    const sfRes = await executeSnowflakeStatement(
      'INSERT INTO RENTAL_LISTINGS (id, owner_roll_no, title, problem_category, duration_type, price, deposit, hostel_block, size, condition, status) VALUES (:1, :2, :3, :4, :5, :6, :7, :8, :9, :10, :11);',
      {
        '1': { type: 'TEXT', value: newListing.id },
        '2': { type: 'TEXT', value: newListing.owner_roll_no },
        '3': { type: 'TEXT', value: newListing.title },
        '4': { type: 'TEXT', value: newListing.problem_category },
        '5': { type: 'TEXT', value: newListing.duration_type },
        '6': { type: 'REAL', value: String(newListing.price) },
        '7': { type: 'REAL', value: String(newListing.deposit) },
        '8': { type: 'TEXT', value: newListing.hostel_block },
        '9': { type: 'TEXT', value: newListing.size },
        '10': { type: 'TEXT', value: newListing.condition },
        '11': { type: 'TEXT', value: newListing.status },
      }
    );

    sharedDb.listings = [newListing, ...sharedDb.listings];
    writeSharedDb(sharedDb);
    res.status(201).json({ listing: newListing, source: getActiveSource(sfRes.ok) });
  });

  app.post('/api/sync/bookings/checkout', async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      items?: CartItem[];
      borrower_roll_no?: string;
      borrower_name?: string;
      pickup_location?: string;
      pickup_slot?: string;
      payment_method?: PaymentMethod;
      payment_status?: PaymentStatus;
      transaction_id?: string;
      paid_at?: string;
    };

    const items = Array.isArray(body.items) ? body.items : [];
    const borrowerRoll = normRoll(body.borrower_roll_no);
    const txnId = typeof body.transaction_id === 'string' ? body.transaction_id.trim() : '';

    if (items.length === 0) {
      res.status(400).json({ error: 'Your cart is empty.' });
      return;
    }
    if (!borrowerRoll) {
      res.status(400).json({ error: 'Borrower roll number is required.' });
      return;
    }
    if (!txnId) {
      res.status(400).json({ error: 'Payment confirmation is required before creating an order.' });
      return;
    }

    const borrowerUser = sharedDb.users.find((u) => normRoll(u.roll_no) === borrowerRoll);
    const borrowerName =
      (typeof body.borrower_name === 'string' && body.borrower_name.trim()) ||
      borrowerUser?.name ||
      borrowerRoll;
    const pickupLocation =
      typeof body.pickup_location === 'string' && body.pickup_location.trim()
        ? body.pickup_location.trim()
        : 'Main Gate';
    const pickupSlot =
      typeof body.pickup_slot === 'string' && body.pickup_slot.trim()
        ? body.pickup_slot.trim()
        : 'Today, 6:00 PM';
    const paymentMethod: PaymentMethod = body.payment_method || 'UPI';
    const paymentStatus: PaymentStatus =
      body.payment_status === 'COD_PENDING' || paymentMethod === 'Cash at Pickup'
        ? 'COD_PENDING'
        : 'PAID';
    const paidAt = typeof body.paid_at === 'string' ? body.paid_at : new Date().toISOString();

    const createdBookings: BookingRecord[] = [];
    const createdNotifications: AppNotification[] = [];
    let allSfOk = Boolean(getSnowflakeConfig());

    for (const item of items) {
      const listingId = item?.listing?.id;
      const liveListing = sharedDb.listings.find((l) => l.id === listingId);
      if (!liveListing || liveListing.status !== 'AVAILABLE') continue;
      if (normRoll(liveListing.owner_roll_no) === borrowerRoll) continue;

      const rent = calculateDurationPrice(liveListing.price, item.duration || '1 Day');
      const booking: BookingRecord = {
        id: generateId('ORD'),
        listing_id: liveListing.id,
        borrower_roll_no: borrowerRoll,
        borrower_name: normRoll(borrowerName) !== borrowerRoll ? borrowerName : undefined,
        pickup_slot: pickupSlot,
        pickup_location: pickupLocation,
        duration_label: item.duration || '1 Day',
        total_rent: rent,
        deposit_amount: liveListing.deposit,
        payment_method: paymentMethod,
        payment_status: paymentStatus,
        transaction_id: txnId,
        paid_at: paidAt,
        handover_otp: '',
        status: 'REQUESTED',
        rating: null,
        return_on_time: true,
        messages: [
          {
            id: generateId('MSG'),
            sender_roll_no: borrowerRoll,
            sender_name: borrowerName,
            text: `Ordered for ${item.duration || '1 Day'} (${
              paymentStatus === 'PAID'
                ? `PAID via ${paymentMethod} • ${txnId}`
                : `CASH AT PICKUP • ₹${rent + liveListing.deposit}`
            }). Pickup at ${pickupLocation}, ${pickupSlot}.`,
            sent_at: new Date().toISOString(),
          },
        ],
        created_at: new Date().toISOString(),
      };

      const sfRes = await executeSnowflakeStatement(
        'INSERT INTO BOOKINGS (id, listing_id, borrower_roll_no, pickup_slot, payment_method, payment_status, transaction_id, handover_otp, status, rating, created_at) VALUES (:1, :2, :3, :4, :5, :6, :7, :8, :9, NULL, CURRENT_TIMESTAMP());',
        {
          '1': { type: 'TEXT', value: booking.id },
          '2': { type: 'TEXT', value: booking.listing_id },
          '3': { type: 'TEXT', value: booking.borrower_roll_no },
          '4': { type: 'TEXT', value: `${booking.pickup_slot} @ ${booking.pickup_location}` },
          '5': { type: 'TEXT', value: booking.payment_method },
          '6': { type: 'TEXT', value: booking.payment_status || 'PAID' },
          '7': { type: 'TEXT', value: txnId },
          '8': { type: 'TEXT', value: '' },
          '9': { type: 'TEXT', value: 'REQUESTED' },
        }
      );
      if (!sfRes.ok) allSfOk = false;

      createdBookings.push(booking);

      const ownerNote = pushSharedNotification(sharedDb, {
        recipient_roll_no: liveListing.owner_roll_no,
        booking_id: booking.id,
        title: 'New Rental Request',
        message: `${borrowerName} requested ${liveListing.title} (${
          paymentStatus === 'PAID' ? `Paid via ${paymentMethod}` : 'Cash at Pickup'
        }).`,
        tone: 'warning',
      });
      createdNotifications.push(ownerNote);

      sharedDb.listings = sharedDb.listings.map((l) =>
        l.id === liveListing.id ? { ...l, status: 'RESERVED' } : l
      );
      if (getSnowflakeConfig()) {
        void executeSnowflakeStatement(
          'UPDATE RENTAL_LISTINGS SET status = :1 WHERE id = :2;',
          {
            '1': { type: 'TEXT', value: 'RESERVED' },
            '2': { type: 'TEXT', value: liveListing.id },
          }
        );
      }
    }

    if (createdBookings.length === 0) {
      res.status(409).json({ error: 'Selected items are no longer available.' });
      return;
    }

    sharedDb.bookings = [...createdBookings, ...sharedDb.bookings];
    writeSharedDb(sharedDb);

    res.status(201).json({
      bookings: maskBookingsForViewer(createdBookings, borrowerRoll),
      listings: sharedDb.listings,
      notifications: sharedDb.notifications.filter(
        (n) => normRoll(n.recipient_roll_no) === borrowerRoll
      ),
      source: getActiveSource(allSfOk),
    });
  });

  app.post('/api/sync/bookings/:id/transition', async (req: Request, res: Response) => {
    const bookingId = String(req.params.id || '').trim();
    const body = (req.body || {}) as {
      actor_roll_no?: string;
      next_status?: BookingStatus;
      otp_input?: string;
      rating?: number;
      return_condition?: 'Excellent' | 'Good' | 'Minor Wear' | 'Damaged';
      return_on_time?: boolean;
    };

    const existing = sharedDb.bookings.find((b) => b.id === bookingId);
    if (!existing) {
      res.status(404).json({ error: 'Order record not found.' });
      return;
    }
    const listing = sharedDb.listings.find((l) => l.id === existing.listing_id);
    if (!listing) {
      res.status(404).json({ error: 'Associated listing not found.' });
      return;
    }

    const actor = normRoll(body.actor_roll_no);
    const isOwner = normRoll(listing.owner_roll_no) === actor;
    const isBorrower = normRoll(existing.borrower_roll_no) === actor;
    const nextStatus = body.next_status;

    if (!nextStatus) {
      res.status(400).json({ error: 'next_status is required.' });
      return;
    }

    if (
      (nextStatus === 'APPROVED' ||
        nextStatus === 'READY_FOR_PICKUP' ||
        nextStatus === 'ACTIVE_BORROW' ||
        nextStatus === 'COMPLETED') &&
      !isOwner
    ) {
      res.status(403).json({ error: 'Only the item Owner can perform this action.' });
      return;
    }

    if (nextStatus === 'RETURN_PENDING' && !isBorrower) {
      res.status(403).json({ error: 'Only the Borrower can initiate return.' });
      return;
    }

    if (nextStatus === 'CANCELLED') {
      if (!isBorrower) {
        res.status(403).json({ error: 'Only the Borrower can cancel this order.' });
        return;
      }
      if (existing.status !== 'REQUESTED' && existing.status !== 'APPROVED') {
        res.status(400).json({
          error: 'Orders can only be cancelled before pickup is ready or OTP handover.',
        });
        return;
      }
      const elapsedMs = Date.now() - new Date(existing.created_at).getTime();
      if (!Number.isFinite(elapsedMs) || elapsedMs > CANCEL_WINDOW_MS) {
        res.status(400).json({
          error: 'The 5-minute cancellation window has expired for this order.',
        });
        return;
      }
    }

    try {
      assertValidTransition(existing.status, nextStatus);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid booking status transition.',
      });
      return;
    }

    const generatedOtp =
      nextStatus === 'APPROVED'
        ? generateFourDigitOtp()
        : nextStatus === 'CANCELLED'
          ? ''
          : existing.handover_otp;

    if (nextStatus === 'ACTIVE_BORROW') {
      const submittedOtp = String(body.otp_input || '').trim();
      if (!existing.handover_otp || submittedOtp !== existing.handover_otp) {
        res.status(400).json({
          error: 'Incorrect 4-digit OTP. Ask the Borrower for the OTP on their I am Borrowing tab.',
        });
        return;
      }
    }

    const isCodPayment =
      existing.payment_status === 'COD_PENDING' ||
      existing.payment_method === 'Cash at Pickup';
    const nextRefundStatus: RefundStatus | undefined =
      nextStatus === 'CANCELLED'
        ? isCodPayment
          ? 'VOID'
          : 'REFUND_INITIATED'
        : existing.refund_status;
    const cancelledAt =
      nextStatus === 'CANCELLED' ? new Date().toISOString() : existing.cancelled_at;

    const sfSql =
      nextStatus === 'APPROVED' || nextStatus === 'CANCELLED'
        ? 'UPDATE BOOKINGS SET status = :1, handover_otp = :2 WHERE id = :3;'
        : nextStatus === 'COMPLETED'
          ? 'UPDATE BOOKINGS SET status = :1, rating = :2 WHERE id = :3;'
          : 'UPDATE BOOKINGS SET status = :1 WHERE id = :2;';
    const sfBindings: Record<string, SqlBinding> =
      nextStatus === 'APPROVED' || nextStatus === 'CANCELLED'
        ? {
            '1': { type: 'TEXT', value: nextStatus },
            '2': { type: 'TEXT', value: generatedOtp },
            '3': { type: 'TEXT', value: existing.id },
          }
        : nextStatus === 'COMPLETED'
          ? {
              '1': { type: 'TEXT', value: nextStatus },
              '2': { type: 'FIXED', value: String(body.rating ?? 5) },
              '3': { type: 'TEXT', value: existing.id },
            }
          : {
              '1': { type: 'TEXT', value: nextStatus },
              '2': { type: 'TEXT', value: existing.id },
            };

    const sfRes = await executeSnowflakeStatement(sfSql, sfBindings);

    const updatedBooking: BookingRecord = {
      ...existing,
      borrower_roll_no: normRoll(existing.borrower_roll_no),
      handover_otp: generatedOtp,
      status: nextStatus,
      refund_status: nextRefundStatus,
      cancelled_at: cancelledAt,
      rating: nextStatus === 'COMPLETED' ? (body.rating ?? 5) : existing.rating,
      return_condition: body.return_condition ?? existing.return_condition,
      return_on_time: body.return_on_time ?? existing.return_on_time ?? true,
    };

    sharedDb.bookings = sharedDb.bookings.map((b) =>
      b.id === existing.id ? updatedBooking : b
    );

    let updatedUser: UserRecord | undefined;
    let emittedNotification: AppNotification | undefined;
    let updatedListing: RentalListing | undefined;

    if (nextStatus === 'APPROVED') {
      emittedNotification = pushSharedNotification(sharedDb, {
        recipient_roll_no: existing.borrower_roll_no,
        booking_id: existing.id,
        title: 'Owner Accepted Order',
        message: `${listing.owner_name} accepted ${listing.title}. Your 4-digit OTP is ready.`,
        tone: 'info',
      });
    } else if (nextStatus === 'READY_FOR_PICKUP') {
      emittedNotification = pushSharedNotification(sharedDb, {
        recipient_roll_no: existing.borrower_roll_no,
        booking_id: existing.id,
        title: 'Ready for Pickup',
        message: `Your ${listing.title} is Ready for Pickup at ${existing.pickup_location}!`,
        tone: 'success',
      });
    } else if (nextStatus === 'ACTIVE_BORROW') {
      updatedListing = { ...listing, status: 'RENTED' };
      sharedDb.listings = sharedDb.listings.map((l) =>
        l.id === listing.id ? updatedListing! : l
      );
      if (getSnowflakeConfig()) {
        void executeSnowflakeStatement(
          'UPDATE RENTAL_LISTINGS SET status = :1 WHERE id = :2;',
          {
            '1': { type: 'TEXT', value: 'RENTED' },
            '2': { type: 'TEXT', value: listing.id },
          }
        );
      }
      emittedNotification = pushSharedNotification(sharedDb, {
        recipient_roll_no: existing.borrower_roll_no,
        booking_id: existing.id,
        title: 'Picked Up (OTP Verified)',
        message: `Handover confirmed for ${listing.title}. Have a great session!`,
        tone: 'success',
      });
    } else if (nextStatus === 'RETURN_PENDING') {
      emittedNotification = pushSharedNotification(sharedDb, {
        recipient_roll_no: listing.owner_roll_no,
        booking_id: existing.id,
        title: 'Return Requested',
        message: `Borrower initiated return for ${listing.title}. Inspect & confirm.`,
        tone: 'warning',
      });
    } else if (nextStatus === 'CANCELLED') {
      updatedListing = { ...listing, status: 'AVAILABLE' };
      sharedDb.listings = sharedDb.listings.map((l) =>
        l.id === listing.id ? updatedListing! : l
      );
      if (getSnowflakeConfig()) {
        void executeSnowflakeStatement(
          'UPDATE RENTAL_LISTINGS SET status = :1 WHERE id = :2;',
          {
            '1': { type: 'TEXT', value: 'AVAILABLE' },
            '2': { type: 'TEXT', value: listing.id },
          }
        );
      }
      emittedNotification = pushSharedNotification(sharedDb, {
        recipient_roll_no: listing.owner_roll_no,
        booking_id: existing.id,
        title: 'Order Cancelled',
        message: `Borrower cancelled ${listing.title} within 5 minutes (${
          nextRefundStatus === 'VOID' ? 'COD VOID' : 'REFUND_INITIATED'
        }). Listing is available again.`,
        tone: 'warning',
      });
    } else if (nextStatus === 'COMPLETED') {
      updatedListing = { ...listing, status: 'AVAILABLE' };
      sharedDb.listings = sharedDb.listings.map((l) =>
        l.id === listing.id ? updatedListing! : l
      );
      if (getSnowflakeConfig()) {
        void executeSnowflakeStatement(
          'UPDATE RENTAL_LISTINGS SET status = :1 WHERE id = :2;',
          {
            '1': { type: 'TEXT', value: 'AVAILABLE' },
            '2': { type: 'TEXT', value: listing.id },
          }
        );
      }
      const borrower = sharedDb.users.find(
        (u) => normRoll(u.roll_no) === normRoll(existing.borrower_roll_no)
      );
      if (borrower) {
        const newScore = calculateUpdatedTrustScore(
          borrower.trust_score,
          body.rating ?? 5,
          body.return_on_time ?? true
        );
        updatedUser = { ...borrower, trust_score: newScore };
        sharedDb.users = sharedDb.users.map((u) =>
          normRoll(u.roll_no) === normRoll(borrower.roll_no) ? updatedUser! : u
        );
      }
      emittedNotification = pushSharedNotification(sharedDb, {
        recipient_roll_no: existing.borrower_roll_no,
        booking_id: existing.id,
        title: 'Returned & Rated',
        message: `${listing.title} marked returned (${body.rating ?? 5}/5 stars). Trust score updated!`,
        tone: 'success',
      });
    }

    writeSharedDb(sharedDb);

    res.json({
      booking: maskBookingsForViewer([updatedBooking], actor)[0],
      updatedUser,
      listing: updatedListing,
      emittedNotification,
      allNotifications: sharedDb.notifications.filter(
        (n) => normRoll(n.recipient_roll_no) === actor
      ),
      source: getActiveSource(sfRes.ok),
    });
  });

  app.post('/api/sync/bookings/:id/messages', (req: Request, res: Response) => {
    const bookingId = String(req.params.id || '').trim();
    const body = (req.body || {}) as {
      sender_roll_no?: string;
      sender_name?: string;
      text?: string;
    };
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    const senderRoll = normRoll(body.sender_roll_no);

    if (!text) {
      res.status(400).json({ error: 'Message cannot be empty.' });
      return;
    }
    const existing = sharedDb.bookings.find((b) => b.id === bookingId);
    if (!existing) {
      res.status(404).json({ error: 'Booking not found.' });
      return;
    }

    const msg: ChatMessage = {
      id: generateId('MSG'),
      sender_roll_no: senderRoll,
      sender_name:
        (typeof body.sender_name === 'string' && body.sender_name.trim()) || senderRoll,
      text: text.slice(0, 600),
      sent_at: new Date().toISOString(),
    };

    const updated: BookingRecord = {
      ...existing,
      messages: [...existing.messages, msg],
    };
    sharedDb.bookings = sharedDb.bookings.map((b) => (b.id === existing.id ? updated : b));
    writeSharedDb(sharedDb);

    res.json({
      booking: maskBookingsForViewer([updated], senderRoll)[0],
      source: getActiveSource(false),
    });
  });

  app.post('/api/sync/notifications/read', (req: Request, res: Response) => {
    const roll = normRoll((req.body || {}).roll_no);
    if (!roll) {
      res.status(400).json({ error: 'roll_no is required.' });
      return;
    }
    sharedDb.notifications = sharedDb.notifications.map((n) =>
      normRoll(n.recipient_roll_no) === roll ? { ...n, read: true } : n
    );
    writeSharedDb(sharedDb);
    res.json({
      notifications: sharedDb.notifications.filter((n) => normRoll(n.recipient_roll_no) === roll),
    });
  });

  app.post('/api/sync/demand', async (req: Request, res: Response) => {
    const body = (req.body || {}) as {
      query_text?: string;
      category?: SearchCategory;
      found_match?: boolean;
      priority_notify?: boolean;
    };
    const trimmed = typeof body.query_text === 'string' ? body.query_text.trim().slice(0, 200) : '';
    if (!trimmed) {
      res.status(400).json({ error: 'query_text is required.' });
      return;
    }
    const logEntry: SearchDemandLog = {
      id: generateId('DEM'),
      query_text: trimmed,
      category: body.category || 'ALL',
      found_match: Boolean(body.found_match),
      priority_notify: Boolean(body.priority_notify),
      created_at: new Date().toISOString(),
    };
    const sfRes = await executeSnowflakeStatement(
      'INSERT INTO SEARCH_DEMAND_LOGS (id, query_text, category, found_match, created_at) VALUES (:1, :2, :3, :4, CURRENT_TIMESTAMP());',
      {
        '1': { type: 'TEXT', value: logEntry.id },
        '2': { type: 'TEXT', value: logEntry.query_text },
        '3': { type: 'TEXT', value: logEntry.category },
        '4': { type: 'BOOLEAN', value: String(logEntry.found_match) },
      }
    );
    sharedDb.demandLogs = [logEntry, ...sharedDb.demandLogs].slice(0, 200);
    writeSharedDb(sharedDb);
    res.status(201).json({ entry: logEntry, source: getActiveSource(sfRes.ok) });
  });

  app.post('/api/sync/rtu/:id/upvote', (req: Request, res: Response) => {
    const videoId = String(req.params.id || '').trim();
    const userRoll = normRoll((req.body || {}).roll_no) || 'ANON';
    const existing = sharedDb.rtuVideos.find((v) => v.id === videoId);
    if (!existing) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    const currentVotes = sharedDb.upvotedByUser[userRoll] ?? [];
    const alreadyUpvoted = currentVotes.includes(videoId);
    const delta = alreadyUpvoted ? -1 : 1;

    const updatedVideo: RtuVideo = {
      ...existing,
      helpful_votes: Math.max(0, existing.helpful_votes + delta),
    };
    sharedDb.rtuVideos = sharedDb.rtuVideos.map((v) => (v.id === videoId ? updatedVideo : v));
    sharedDb.upvotedByUser[userRoll] = alreadyUpvoted
      ? currentVotes.filter((id) => id !== videoId)
      : [...currentVotes, videoId];
    writeSharedDb(sharedDb);
    res.json({ video: updatedVideo, upvoted: !alreadyUpvoted });
  });

  app.post('/api/sync/reset', (req: Request, res: Response) => {
    const expectedKey = (process.env.DEMO_RESET_KEY || '').trim();
    const providedKey = String(req.headers['x-demo-reset-key'] || '').trim();
    const confirmHeader = String(req.headers['x-confirm-reset'] || '').trim().toLowerCase();
    const body = (req.body || {}) as { confirmed?: unknown };

    if (expectedKey && providedKey !== expectedKey) {
      res.status(403).json({
        ok: false,
        error: 'Reset blocked: missing or invalid DEMO_RESET_KEY header.',
      });
      return;
    }

    if (confirmHeader !== 'true' || body.confirmed !== true) {
      res.status(403).json({
        ok: false,
        error: 'Reset blocked: explicit confirmation is required.',
      });
      return;
    }

    sharedDb = createInitialSharedDb();
    writeSharedDb(sharedDb);
    res.json({ ok: true, count: sharedDb.listings.length });
  });

  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    const apiKey = (process.env.GEMINI_API_KEY || '').trim();
    const body = (req.body || {}) as { prompt?: unknown; context?: unknown };

    if (typeof body.prompt !== 'string' || !body.prompt.trim()) {
      res.status(400).json({ fallback: true, error: 'Message cannot be empty.' });
      return;
    }

    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        fallback: true,
        error: 'GEMINI_API_KEY not configured — using local CampusBuddy AI engine.',
      });
      return;
    }

    try {
      const { GoogleGenAI } = await import('@google/genai');
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const safePrompt = body.prompt.trim().slice(0, 600);
      const safeContext =
        typeof body.context === 'string' ? body.context.slice(0, 3400) : '';

      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        store: false,
        system_instruction:
          'You are CampusBuddy AI inside JECRC CampusVault (peer-to-peer campus rentals & RTU exam rescue exclusively for JECRC students). Respond warmly and concisely (2-4 short sentences) in the same language the student uses (English or Hinglish). You know all app features: online payments ARE supported via UPI (GPay/PhonePe/Paytm with UPI ID and QR code timer), Debit/Credit Cards (masked local validation), and Cash at Pickup (COD), creating a verified TXN_ID receipt; security deposits are 100% refundable upon return; handover uses a 4-digit OTP visible ONLY to the borrower; JECRC ID/Roll No verification blocks duplicates; RTU Video Rescue offers curated lectures with timestamps; and Snowflake SQL stores USERS, RENTAL_LISTINGS, BOOKINGS, SEARCH_DEMAND_LOGS, and RTU_VIDEOS. Use only provided context facts for live orders/OTPs/TXN IDs, never reveal secrets, and NEVER disclose a borrower OTP to an owner.',
        input: `Context:\n${safeContext}\n\nStudent question: ${safePrompt}`,
      });

      const textParts: string[] = [];
      for (const step of interaction.steps) {
        if (step.type === 'model_output' && Array.isArray(step.content)) {
          for (const part of step.content) {
            if (part.type === 'text' && typeof part.text === 'string' && part.text) {
              textParts.push(part.text);
            }
          }
        }
      }
      const reply = textParts.join('\n').trim();

      if (!reply) {
        res.status(502).json({ fallback: true, error: 'Empty AI response.' });
        return;
      }

      res.json({ reply, source: 'gemini' });
    } catch {
      res.status(502).json({
        fallback: true,
        error: 'AI service unavailable — using local CampusBuddy engine.',
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`JECRC CampusVault server listening on http://localhost:${PORT}`);
  });
}

startServer();
