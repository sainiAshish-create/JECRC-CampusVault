export type ProblemCategory =
  | 'URGENT_PRACTICAL'
  | 'EVENT_WEAR'
  | 'SEMESTER_DEAD_WEIGHT'
  | 'END_SEM_BOOKS';

export type SearchCategory = ProblemCategory | 'RTU_EXAM_RESCUE' | 'ALL';

export type DurationType = 'HOURLY' | 'DAILY' | 'WEEKLY' | 'EVENT_PASS' | 'SEMESTER_PASS';

export type CheckoutDuration = 'Hourly' | '1 Day' | 'Weekly' | 'Semester';

export type PaymentMethod = 'UPI' | 'Card' | 'Cash at Pickup' | 'Demo UPI' | 'PhonePe';

export type PaymentStatus = 'PAID' | 'COD_PENDING';

export type RefundStatus = 'NONE' | 'REFUND_INITIATED' | 'VOID';

export interface PaymentConfirmation {
  payment_method: PaymentMethod;
  payment_status: PaymentStatus;
  transaction_id: string;
  paid_amount: number;
  paid_at: string;
}

export type ListingStatus = 'AVAILABLE' | 'RESERVED' | 'RENTED' | 'UNAVAILABLE';

export type BookingStatus =
  | 'REQUESTED'
  | 'APPROVED'
  | 'READY_FOR_PICKUP'
  | 'ACTIVE_BORROW'
  | 'RETURN_PENDING'
  | 'COMPLETED'
  | 'CANCELLED';

export type RtuVideoMode = '15-Min Crash' | 'Concept' | 'PYQ';

export type BranchCode = 'CSE' | 'IT' | 'ECE' | 'ME' | 'CE' | 'AI-DS';

export type SnowflakeMode = 'demo' | 'live';

export type SyncSource = 'snowflake' | 'shared-backend' | 'demo-local' | 'offline-cache';

export interface UserRecord {
  roll_no: string;
  name: string;
  branch: BranchCode;
  sem: number;
  trust_score: number;
  verified_status: 'VERIFIED' | 'PENDING' | 'REJECTED';
  created_at: string;
}

export interface RentalListing {
  id: string;
  owner_roll_no: string;
  owner_name: string;
  title: string;
  description: string;
  problem_category: ProblemCategory;
  duration_type: DurationType;
  price: number;
  deposit: number;
  hostel_block: string;
  size: string;
  condition: 'New' | 'Like New' | 'Good' | 'Functional';
  status: ListingStatus;
  urgent_pickup: boolean;
  image_url?: string;
  image_kind: 'lab_coat' | 'blazer' | 'drafter' | 'books' | 'calculator' | 'kurta' | 'kit' | 'suit' | 'tscale';
  branch_tag?: BranchCode;
  sem_tag?: number;
  created_at: string;
}

export interface CartItem {
  listing: RentalListing;
  duration: CheckoutDuration;
}

export interface AppNotification {
  id: string;
  recipient_roll_no: string;
  booking_id?: string;
  title: string;
  message: string;
  read: boolean;
  created_at: string;
  tone: 'info' | 'success' | 'warning';
}

export interface ChatMessage {
  id: string;
  sender_roll_no: string;
  sender_name: string;
  text: string;
  sent_at: string;
}

export interface BookingRecord {
  id: string;
  listing_id: string;
  borrower_roll_no: string;
  borrower_name?: string;
  pickup_slot: string;
  pickup_location: string;
  duration_label: string;
  total_rent: number;
  deposit_amount: number;
  payment_method: PaymentMethod;
  payment_status?: PaymentStatus;
  refund_status?: RefundStatus;
  cancelled_at?: string;
  transaction_id?: string;
  paid_at?: string;
  handover_otp: string;
  status: BookingStatus;
  rating: number | null;
  return_condition?: 'Excellent' | 'Good' | 'Minor Wear' | 'Damaged';
  return_on_time?: boolean;
  messages: ChatMessage[];
  created_at: string;
}

export interface SearchDemandLog {
  id: string;
  query_text: string;
  category: SearchCategory;
  found_match: boolean;
  priority_notify: boolean;
  created_at: string;
}

export interface VideoTimestamp {
  time: string;
  label: string;
  seconds: number;
}

export interface RtuVideo {
  id: string;
  branch: BranchCode;
  sem: number;
  subject: string;
  unit: number;
  mode: RtuVideoMode;
  title: string;
  channel: string;
  duration_label: string;
  youtube_url: string;
  timestamps_json: string;
  helpful_votes: number;
  is_backup: boolean;
}

export interface SqlBinding {
  type: 'TEXT' | 'FIXED' | 'REAL' | 'BOOLEAN';
  value: string;
}

export interface ObservabilityLog {
  id: string;
  timestamp: string;
  action: string;
  statement: string;
  bindings: Record<string, SqlBinding>;
  latencyMs: number;
  status: '200 OK' | 'FALLBACK' | '400 INVALID' | 'BLOCKED';
  mode: SnowflakeMode;
  rowCount: number;
  note?: string;
}

export interface SnowflakeStatusInfo {
  configured: boolean;
  mode: SnowflakeMode;
  database: string;
  schema: string;
  warehouse: string;
  accountHost: string | null;
  sharedSyncEnabled?: boolean;
}

export interface CampusInsightsData {
  mostRequestedUnavailable: { query: string; category: string; requests: number; notifyCount: number }[];
  categoryMetrics: { category: string; label: string; listings: number; activeBookings: number; revenue: number; savings: number }[];
  topRtuSubjects: { subject: string; unit: string; branch: string; votes: number }[];
  totalVerifiedUsers: number;
  onTimeReturnRate: number;
  totalActiveListings: number;
  totalSavings: number;
  totalDemandQueries: number;
  zeroMatchRate: number;
}

export interface OcrParseResult {
  valid: boolean;
  hasJecrcKeyword: boolean;
  rollNo: string | null;
  studentName: string | null;
  branch: BranchCode;
  sem: number;
  confidence: number;
  rawText: string;
  errors: string[];
}

export interface ToastNotice {
  id: string;
  tone: 'success' | 'error' | 'info' | 'warning';
  title: string;
  message?: string;
  onRetry?: () => void;
}
