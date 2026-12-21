import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  BellPlus,
  BookOpen,
  ChevronDown,
  Database,
  LogOut,
  Package,
  PlaySquare,
  Plus,
  Repeat,
  Search,
  ShieldCheck,
  ShoppingCart,
  Store,
  Terminal,
  User,
  X,
  Zap,
} from 'lucide-react';
import { BookingsLifecycleView } from './components/BookingsLifecycleView';
import { CampusBuddyWidget } from './components/CampusBuddyWidget';
import { CampusInsightsView } from './components/CampusInsightsView';
import { CartDrawer } from './components/CartDrawer';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GatekeeperLogin } from './components/GatekeeperLogin';
import { ListingCard } from './components/ListingCard';
import { ListItemModal } from './components/ListItemModal';
import { PaymentCheckoutModal } from './components/PaymentCheckoutModal';
import { RtuRescueView, RtuVideoCard } from './components/RtuRescueView';
import { ListingGridSkeleton } from './components/Skeletons';
import { ToastContainer } from './components/ToastContainer';
import { VivaConsoleDrawer } from './components/VivaConsoleDrawer';
import {
  DEMO_BORROWER_ROLL,
  DEMO_OWNER_ROLL,
  HOSTEL_BLOCKS,
  PICKUP_LOCATIONS,
  PROBLEM_CATEGORY_DESCRIPTIONS,
  PROBLEM_CATEGORY_LABELS,
} from './data/seedData';
import type { BuddyAction } from './services/aiAssistantService';
import { snowflakeService } from './services/snowflakeService';
import type {
  AppNotification,
  BookingRecord,
  BookingStatus,
  CampusInsightsData,
  CartItem,
  CheckoutDuration,
  ObservabilityLog,
  PaymentConfirmation,
  ProblemCategory,
  RentalListing,
  RtuVideo,
  SearchCategory,
  SnowflakeMode,
  SnowflakeStatusInfo,
  SyncSource,
  ToastNotice,
  UserRecord,
} from './types';
import { normalizeRollNumber } from './utils/ocrParser';
import { formatShortDate } from './utils/validation';

type ActiveTab = 'marketplace' | 'orders' | 'lending' | 'rtu' | 'insights';

const SESSION_USER_KEY = 'jecrc_campusvault_active_user_v3';

const PROBLEM_CHIPS: {
  id: ProblemCategory | 'RTU_EXAM_RESCUE';
  label: string;
}[] = [
  { id: 'URGENT_PRACTICAL', label: 'Urgent Lab / Exam' },
  { id: 'EVENT_WEAR', label: '1-Day Event Wear' },
  { id: 'SEMESTER_DEAD_WEIGHT', label: 'Semester Kits' },
  { id: 'END_SEM_BOOKS', label: 'RTU Books & Manuals' },
  { id: 'RTU_EXAM_RESCUE', label: 'RTU Video Rescue' },
];

const QUICK_SEARCH_TAGS = [
  'Lab Coat',
  'Navy Blazer',
  'Mini Drafter',
  'Calculator',
  'RTU DBMS unit 3',
  'Raspberry Pi',
];

function CampusVaultApp() {
  const [currentUser, setCurrentUser] = useState<UserRecord | null>(() => {
    try {
      const saved = sessionStorage.getItem(SESSION_USER_KEY);
      return saved ? (JSON.parse(saved) as UserRecord) : null;
    } catch {
      return null;
    }
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>('marketplace');
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentPickupLoc, setPaymentPickupLoc] = useState(PICKUP_LOCATIONS[0]);
  const [paymentPickupSlot, setPaymentPickupSlot] = useState('Today, 6:00 PM');
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [mobileProfileOpen, setMobileProfileOpen] = useState(false);
  const [listModalOpen, setListModalOpen] = useState(false);

  // Snowflake & cross-device sync state (defaults to live shared backend / Snowflake)
  const [snowflakeMode, setSnowflakeMode] = useState<SnowflakeMode>('live');
  const [syncSource, setSyncSource] = useState<SyncSource>('shared-backend');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [refreshingRentals, setRefreshingRentals] = useState(false);
  const [incomingBannerDismissed, setIncomingBannerDismissed] = useState(false);
  const [serverStatus, setServerStatus] = useState<SnowflakeStatusInfo>(
    snowflakeService.getServerStatus()
  );
  const [logs, setLogs] = useState<ObservabilityLog[]>([]);

  // Core data
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [listings, setListings] = useState<RentalListing[]>([]);
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [rtuVideos, setRtuVideos] = useState<RtuVideo[]>([]);
  const [upvotedVideoIds, setUpvotedVideoIds] = useState<string[]>([]);
  const [insights, setInsights] = useState<CampusInsightsData | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [ordersTabNonce, setOrdersTabNonce] = useState(0);

  const [loadingData, setLoadingData] = useState(false);
  const [loadingInsights, setLoadingInsights] = useState(false);

  // Search & filters
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ProblemCategory | 'ALL'>('ALL');
  const [hostelFilter, setHostelFilter] = useState('ALL');
  const [sizeFilter, setSizeFilter] = useState('ALL');
  const [branchFilter, setBranchFilter] = useState('ALL');
  const [availableOnly, setAvailableOnly] = useState(false);

  const [toasts, setToasts] = useState<ToastNotice[]>([]);
  const lastLoggedSearchRef = useRef<string>('');

  const pushToast = useCallback((toast: Omit<ToastNotice, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, 4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  useEffect(() => {
    const unsub = snowflakeService.subscribeLogs(setLogs);
    snowflakeService.checkServerStatus().then(setServerStatus);
    return unsub;
  }, []);

  const refreshInsights = useCallback(async () => {
    setLoadingInsights(true);
    try {
      const agg = await snowflakeService.fetchCampusInsights();
      setInsights(agg);
    } catch {
      pushToast({
        tone: 'error',
        title: 'Unable to load analytics',
        onRetry: refreshInsights,
      });
    } finally {
      setLoadingInsights(false);
    }
  }, [pushToast]);

  const applySyncSnapshot = useCallback(
    (snap: Awaited<ReturnType<typeof snowflakeService.fetchSyncState>>) => {
      setUsers(snap.users);
      setListings(snap.listings);
      setBookings(snap.bookings);
      setNotifications(snap.notifications);
      setRtuVideos(snap.rtuVideos);
      setUpvotedVideoIds(snap.upvotedVideoIds);
      setSyncSource(snap.source);
      setLastSyncedAt(snap.syncedAt);
    },
    []
  );

  const loadWorkspaceData = useCallback(async () => {
    setLoadingData(true);
    try {
      const snap = await snowflakeService.fetchSyncState(currentUser?.roll_no);
      applySyncSnapshot(snap);
    } catch {
      pushToast({
        tone: 'error',
        title: 'Failed to load campus data',
        onRetry: loadWorkspaceData,
      });
    } finally {
      setLoadingData(false);
    }
  }, [currentUser?.roll_no, applySyncSnapshot, pushToast]);

  const refreshBookingsState = useCallback(
    async (opts?: { silent?: boolean }) => {
      if (!currentUser) return;
      if (!opts?.silent) setRefreshingRentals(true);
      try {
        const snap = await snowflakeService.fetchSyncState(currentUser.roll_no);
        applySyncSnapshot(snap);
        const freshUser = snap.users.find(
          (u) => normalizeRollNumber(u.roll_no) === normalizeRollNumber(currentUser.roll_no)
        );
        if (freshUser && freshUser.trust_score !== currentUser.trust_score) {
          setCurrentUser(freshUser);
        }
      } catch {
        if (!opts?.silent) {
          pushToast({
            tone: 'error',
            title: 'Sync failed — check connection',
            onRetry: () => refreshBookingsState({ silent: false }),
          });
        }
      } finally {
        if (!opts?.silent) setRefreshingRentals(false);
      }
    },
    [currentUser, applySyncSnapshot, pushToast]
  );

  useEffect(() => {
    snowflakeService.setViewerRollNo(currentUser?.roll_no ?? null);
    if (currentUser) {
      loadWorkspaceData();
      refreshInsights();
    }
  }, [currentUser?.roll_no, loadWorkspaceData, refreshInsights]);

  useEffect(() => {
    const handle = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(handle);
  }, [searchInput]);

  // Scoped notifications for active user
  const myNotifications = useMemo(() => {
    if (!currentUser) return [];
    const roll = currentUser.roll_no.toUpperCase();
    return notifications.filter((n) => n.recipient_roll_no.toUpperCase() === roll);
  }, [notifications, currentUser]);

  const unreadCount = useMemo(
    () => myNotifications.filter((n) => !n.read).length,
    [myNotifications]
  );

  // Incoming pending rental requests for the active owner (normalized roll matching)
  const pendingIncomingRequests = useMemo(() => {
    if (!currentUser) return [];
    const ownerRoll = normalizeRollNumber(currentUser.roll_no);
    const listingById = new Map(listings.map((l) => [l.id, l]));
    return bookings.filter((b) => {
      const statusUpper = String(b.status || '').toUpperCase();
      if (statusUpper !== 'REQUESTED' && statusUpper !== 'PENDING') return false;
      const listing = listingById.get(b.listing_id);
      if (!listing) return false;
      return normalizeRollNumber(listing.owner_roll_no) === ownerRoll;
    });
  }, [bookings, listings, currentUser]);

  useEffect(() => {
    setIncomingBannerDismissed(false);
  }, [currentUser?.roll_no]);

  // Notify once per newly seen pending request (tracked in localStorage to avoid poll spam)
  useEffect(() => {
    if (!currentUser || pendingIncomingRequests.length === 0) return;
    const ownerRoll = normalizeRollNumber(currentUser.roll_no);
    const storageKey = `jecrc_seen_incoming_requests_${ownerRoll}`;
    let seenIds = new Set<string>();
    try {
      const raw = localStorage.getItem(storageKey);
      const parsed = raw ? (JSON.parse(raw) as unknown) : [];
      if (Array.isArray(parsed)) {
        seenIds = new Set(parsed.map((id) => String(id)));
      }
    } catch {
      seenIds = new Set();
    }

    const unseen = pendingIncomingRequests.filter((b) => !seenIds.has(b.id));
    if (unseen.length === 0) return;

    setIncomingBannerDismissed(false);
    pushToast({
      tone: 'warning',
      title:
        pendingIncomingRequests.length === 1
          ? '1 pending rental request waiting'
          : `${pendingIncomingRequests.length} pending rental requests waiting`,
      message: 'Open I am Lending to accept and generate the pickup OTP.',
    });

    for (const b of pendingIncomingRequests) seenIds.add(b.id);
    try {
      localStorage.setItem(storageKey, JSON.stringify(Array.from(seenIds).slice(-100)));
    } catch {
      // Ignore storage quota errors
    }
  }, [currentUser?.roll_no, pendingIncomingRequests, pushToast]);

  // Filtered peer rentals
  const filteredListings = useMemo(() => {
    const tokens = debouncedQuery
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t && !['urgent', 'sem', 'rtu'].includes(t));

    return listings.filter((item) => {
      if (item.id === 'LST-101') return false;
      if (selectedCategory !== 'ALL' && item.problem_category !== selectedCategory) {
        return false;
      }
      if (hostelFilter !== 'ALL' && item.hostel_block !== hostelFilter) {
        return false;
      }
      if (sizeFilter !== 'ALL' && item.size !== sizeFilter) {
        return false;
      }
      if (branchFilter !== 'ALL' && item.branch_tag && item.branch_tag !== branchFilter) {
        return false;
      }
      if (availableOnly && item.status !== 'AVAILABLE') {
        return false;
      }
      if (!debouncedQuery) return true;

      const haystack = [
        item.title,
        item.description,
        item.hostel_block,
        PROBLEM_CATEGORY_LABELS[item.problem_category],
        item.branch_tag || '',
        item.sem_tag ? `sem ${item.sem_tag}` : '',
        item.size,
      ]
        .join(' ')
        .toLowerCase();

      if (tokens.length === 0) return true;
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [listings, debouncedQuery, selectedCategory, hostelFilter, sizeFilter, branchFilter, availableOnly]);

  const matchedRtuVideos = useMemo(() => {
    if (!debouncedQuery) return [];
    const tokens = debouncedQuery
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 1 && t !== 'rtu');
    return rtuVideos
      .filter((v) => {
        const hay = `${v.branch} sem ${v.sem} ${v.subject} unit ${v.unit} ${v.mode} ${v.title} ${v.channel}`.toLowerCase();
        return tokens.length > 0 && tokens.every((tok) => hay.includes(tok));
      })
      .slice(0, 2);
  }, [rtuVideos, debouncedQuery]);

  // Log search demand to Snowflake
  useEffect(() => {
    if (!currentUser || !debouncedQuery || debouncedQuery.length < 3) return;
    const key = `${debouncedQuery.toLowerCase()}__${selectedCategory}`;
    if (lastLoggedSearchRef.current === key) return;
    lastLoggedSearchRef.current = key;

    const categoryToLog: SearchCategory =
      selectedCategory === 'ALL'
        ? debouncedQuery.toLowerCase().includes('rtu')
          ? 'RTU_EXAM_RESCUE'
          : 'ALL'
        : selectedCategory;

    snowflakeService
      .logSearchDemand({
        query_text: debouncedQuery,
        category: categoryToLog,
        found_match: filteredListings.length > 0 || matchedRtuVideos.length > 0,
        priority_notify: false,
      })
      .catch(() => {});
  }, [currentUser, debouncedQuery, selectedCategory, filteredListings.length, matchedRtuVideos.length]);

  const clearSessionUiState = () => {
    setCart([]);
    setCartOpen(false);
    setPaymentModalOpen(false);
    setNotifOpen(false);
    setProfileMenuOpen(false);
    setMobileProfileOpen(false);
    setListModalOpen(false);
    setSearchInput('');
    setDebouncedQuery('');
    setSelectedCategory('ALL');
    setHostelFilter('ALL');
    setSizeFilter('ALL');
    setBranchFilter('ALL');
    setAvailableOnly(false);
    lastLoggedSearchRef.current = '';
  };

  const handleBuddyAction = useCallback(
    (action: BuddyAction) => {
      switch (action.type) {
        case 'OPEN_ORDERS':
          setActiveTab('orders');
          break;
        case 'OPEN_LENDING':
          setActiveTab('lending');
          break;
        case 'OPEN_RTU':
          setActiveTab('rtu');
          break;
        case 'OPEN_INSIGHTS':
          setActiveTab('insights');
          refreshInsights();
          break;
        case 'SEARCH_ITEM':
          setActiveTab('marketplace');
          setSelectedCategory('ALL');
          setHostelFilter('ALL');
          setSizeFilter('ALL');
          setBranchFilter('ALL');
          setSearchInput(action.payload || '');
          setDebouncedQuery((action.payload || '').trim());
          break;
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [refreshInsights]
  );

  const handleAuthenticated = (user: UserRecord) => {
    clearSessionUiState();
    setCurrentUser(user);
    setActiveTab('marketplace');
    try {
      sessionStorage.setItem(SESSION_USER_KEY, JSON.stringify(user));
    } catch {
      // ignore
    }
    pushToast({
      tone: 'success',
      title: `Signed in as ${user.name}`,
      message: `${user.roll_no} · ${user.branch} Sem ${user.sem} · Trust ${user.trust_score.toFixed(2)}`,
    });
  };

  const handleQuickSwitchDemo = async (rollNo: string) => {
    const user = await snowflakeService.checkUserByRollNo(rollNo);
    if (user) {
      handleAuthenticated(user);
      if (rollNo === DEMO_OWNER_ROLL) {
        setActiveTab('lending');
      } else {
        setActiveTab('orders');
      }
    }
  };

  const handleSignOut = () => {
    setCurrentUser(null);
    clearSessionUiState();
    setActiveTab('marketplace');
    try {
      sessionStorage.removeItem(SESSION_USER_KEY);
    } catch {
      // ignore
    }
  };

  const handleAddToCart = (listing: RentalListing) => {
    setCart((prev) => {
      if (prev.some((c) => c.listing.id === listing.id)) {
        pushToast({
          tone: 'info',
          title: 'Already in cart',
          message: 'Open your cart to adjust rental duration or checkout.',
        });
        return prev;
      }
      const defaultDur: CheckoutDuration =
        listing.duration_type === 'HOURLY'
          ? 'Hourly'
          : listing.duration_type === 'SEMESTER_PASS'
            ? 'Semester'
            : listing.duration_type === 'WEEKLY'
              ? 'Weekly'
              : '1 Day';
      pushToast({
        tone: 'success',
        title: 'Added to cart',
        message: listing.title,
      });
      return [...prev, { listing, duration: defaultDur }];
    });
  };

  const handleQuickRent = (listing: RentalListing) => {
    setCart((prev) => {
      if (prev.some((c) => c.listing.id === listing.id)) return prev;
      const defaultDur: CheckoutDuration =
        listing.duration_type === 'HOURLY'
          ? 'Hourly'
          : listing.duration_type === 'SEMESTER_PASS'
            ? 'Semester'
            : listing.duration_type === 'WEEKLY'
              ? 'Weekly'
              : '1 Day';
      return [...prev, { listing, duration: defaultDur }];
    });
    setPaymentPickupLoc(
      PICKUP_LOCATIONS.includes(listing.hostel_block)
        ? listing.hostel_block
        : PICKUP_LOCATIONS[0]
    );
    setPaymentPickupSlot('Today, 6:00 PM');
    setCartOpen(false);
    setPaymentModalOpen(true);
  };

  const handleProceedToPayment = (params: {
    pickup_location: string;
    pickup_slot: string;
  }) => {
    setPaymentPickupLoc(params.pickup_location);
    setPaymentPickupSlot(params.pickup_slot);
    setCartOpen(false);
    setPaymentModalOpen(true);
  };

  const handlePaymentConfirmed = async (params: {
    pickup_location: string;
    pickup_slot: string;
    payment: PaymentConfirmation;
  }): Promise<BookingRecord[]> => {
    if (!currentUser) throw new Error('Please sign in first.');
    const result = await snowflakeService.checkoutCart({
      items: cart,
      borrower_roll_no: currentUser.roll_no,
      borrower_name: currentUser.name,
      pickup_location: params.pickup_location,
      pickup_slot: params.pickup_slot,
      payment_method: params.payment.payment_method,
      payment_status: params.payment.payment_status,
      transaction_id: params.payment.transaction_id,
      paid_at: params.payment.paid_at,
    });

    const bookedIds = new Set(result.bookings.map((b) => b.listing_id));
    setListings((prev) =>
      prev.map((l) => (bookedIds.has(l.id) ? { ...l, status: 'RESERVED' } : l))
    );
    setBookings((prev) => {
      const byId = new Map<string, BookingRecord>();
      for (const b of result.bookings) byId.set(b.id, b);
      for (const b of prev) {
        if (!byId.has(b.id)) byId.set(b.id, b);
      }
      return Array.from(byId.values()).sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    });
    setNotifications(result.notifications);
    const meta = snowflakeService.getSyncMeta();
    setSyncSource(meta.source);
    setLastSyncedAt(meta.syncedAt);
    setCart([]);
    pushToast({
      tone: 'success',
      title:
        params.payment.payment_status === 'COD_PENDING'
          ? `Order Confirmed — Cash at Pickup`
          : `Payment Confirmed (${params.payment.transaction_id})`,
      message: `${result.bookings.length} order${result.bookings.length === 1 ? '' : 's'} placed for pickup at ${params.pickup_location}.`,
    });
    refreshInsights();
    return result.bookings;
  };

  const handleTransitionBooking = async (params: {
    booking_id: string;
    next_status: BookingStatus;
    otp_input?: string;
    rating?: number;
    return_condition?: 'Excellent' | 'Good' | 'Minor Wear' | 'Damaged';
    return_on_time?: boolean;
  }) => {
    if (!currentUser) return;
    const result = await snowflakeService.transitionBookingStatus({
      ...params,
      actor_roll_no: currentUser.roll_no,
    });
    setBookings((prev) =>
      prev.map((b) => (b.id === result.booking.id ? result.booking : b))
    );
    setNotifications(result.allNotifications);
    const meta = snowflakeService.getSyncMeta();
    setSyncSource(meta.source);
    setLastSyncedAt(meta.syncedAt);

    if (params.next_status === 'ACTIVE_BORROW') {
      setListings((prev) =>
        prev.map((l) =>
          l.id === result.booking.listing_id ? { ...l, status: 'RENTED' } : l
        )
      );
    }
    if (params.next_status === 'COMPLETED' || params.next_status === 'CANCELLED') {
      setListings((prev) =>
        prev.map((l) =>
          l.id === result.booking.listing_id ? { ...l, status: 'AVAILABLE' } : l
        )
      );
      if (
        params.next_status === 'COMPLETED' &&
        result.updatedUser &&
        normalizeRollNumber(result.updatedUser.roll_no) ===
          normalizeRollNumber(currentUser.roll_no)
      ) {
        setCurrentUser(result.updatedUser);
      }
    }

    pushToast({
      tone: params.next_status === 'CANCELLED' ? 'warning' : 'success',
      title:
        params.next_status === 'CANCELLED'
          ? 'Order Cancelled'
          : result.emittedNotification?.title || 'Order Updated',
      message:
        params.next_status === 'CANCELLED'
          ? result.booking.refund_status === 'VOID'
            ? 'Cash at Pickup charge marked VOID. Item is available again.'
            : 'Payment marked REFUND_INITIATED. Item is available again.'
          : result.emittedNotification?.message ||
            `Status changed to ${params.next_status.replace(/_/g, ' ')}.`,
    });
    refreshInsights();
  };

  const handleSendBookingMessage = async (bookingId: string, text: string) => {
    if (!currentUser) return;
    const updated = await snowflakeService.addBookingMessage({
      booking_id: bookingId,
      sender_roll_no: currentUser.roll_no,
      sender_name: currentUser.name,
      text,
    });
    setBookings((prev) => prev.map((b) => (b.id === bookingId ? updated : b)));
  };

  const handleCreateListing = async (
    input: Omit<RentalListing, 'id' | 'status' | 'created_at'>
  ) => {
    const saved = await snowflakeService.createListing(input);
    setListings((prev) => [saved, ...prev]);
    pushToast({
      tone: 'success',
      title: 'Listing published',
      message: `${saved.title} is live on CampusVault.`,
    });
    refreshInsights();
  };

  const handleUpvoteVideo = async (videoId: string) => {
    const prevVideos = rtuVideos;
    const prevUpvotes = upvotedVideoIds;
    const wasUpvoted = upvotedVideoIds.includes(videoId);
    setRtuVideos((prev) =>
      prev.map((v) =>
        v.id === videoId
          ? { ...v, helpful_votes: Math.max(0, v.helpful_votes + (wasUpvoted ? -1 : 1)) }
          : v
      )
    );
    setUpvotedVideoIds((prev) =>
      wasUpvoted ? prev.filter((id) => id !== videoId) : [...prev, videoId]
    );
    try {
      const res = await snowflakeService.upvoteRtuVideo(videoId);
      setRtuVideos((prev) => prev.map((v) => (v.id === res.video.id ? res.video : v)));
      refreshInsights();
    } catch {
      setRtuVideos(prevVideos);
      setUpvotedVideoIds(prevUpvotes);
      pushToast({ tone: 'error', title: 'Upvote failed — reverted.' });
    }
  };

  const handlePriorityNotify = async (queryText: string, category: SearchCategory) => {
    const clean = queryText.trim();
    if (!clean) return;
    await snowflakeService.logSearchDemand({
      query_text: clean,
      category,
      found_match: false,
      priority_notify: true,
    });
    pushToast({
      tone: 'success',
      title: 'Demand Alert Logged',
      message: `Tracked "${clean}" in Snowflake SEARCH_DEMAND_LOGS.`,
    });
    refreshInsights();
  };

  const handleOpenNotifBell = () => {
    const next = !notifOpen;
    setNotifOpen(next);
    setProfileMenuOpen(false);
    if (next && currentUser && unreadCount > 0) {
      const updated = snowflakeService.markNotificationsReadForUser(currentUser.roll_no);
      setNotifications(updated);
    }
  };

  const handleResetSeed = async () => {
    try {
      await snowflakeService.resetDemoData(true);
      await loadWorkspaceData();
      refreshInsights();
      pushToast({ tone: 'info', title: 'Seed dataset restored' });
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Reset blocked',
        message: err instanceof Error ? err.message : 'Unable to reset demo data.',
      });
    }
  };

  const handleToggleSnowflakeMode = (nextMode: SnowflakeMode) => {
    setSnowflakeMode(nextMode);
    snowflakeService.setMode(nextMode);
    const meta = snowflakeService.getSyncMeta();
    setSyncSource(meta.source);
    if (currentUser) {
      loadWorkspaceData();
      refreshInsights();
    }
    pushToast({
      tone: nextMode === 'demo' ? 'warning' : 'info',
      title:
        nextMode === 'live'
          ? serverStatus.configured
            ? 'Live Snowflake Sync'
            : 'Live Shared Backend Sync'
          : 'Demo Mock Mode (Local Only)',
      message:
        nextMode === 'live'
          ? 'Bookings, TXN receipts, and OTPs sync across all devices via backend.'
          : 'Local browser storage only — isolated from other devices.',
    });
  };

  // Enforced Login Gate
  if (!currentUser) {
    return (
      <>
        <GatekeeperLogin
          onAuthenticated={handleAuthenticated}
          onOpenConsole={() => setConsoleOpen(true)}
        />
        <VivaConsoleDrawer
          isOpen={consoleOpen}
          onToggle={() => setConsoleOpen((p) => !p)}
          logs={logs}
          mode={snowflakeMode}
          serverStatus={serverStatus}
          onClearLogs={() => snowflakeService.clearLogs()}
          onResetSeed={handleResetSeed}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  const cartIds = new Set(cart.map((c) => c.listing.id));

  return (
    <div className="min-h-[100dvh] bg-[#F8FAFC] text-slate-900 flex flex-col overflow-x-hidden">
      {/* Sticky Amazon/Blinkit-Style Header */}
      <header className="sticky top-0 z-40 bg-white/95 transform-gpu border-b border-slate-200/80 shadow-xs">
        <div className="max-w-7xl mx-auto px-3.5 sm:px-6 h-14 md:h-16 flex items-center justify-between gap-2 sm:gap-5">
          {/* Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('marketplace')}
            className="flex items-center gap-2 shrink-0 min-h-[44px]"
          >
            <div className="w-8 h-8 md:w-9 md:h-9 rounded-xl bg-gradient-to-br from-slate-900 to-indigo-600 text-white flex items-center justify-center font-bold text-xs font-mono shadow-sm">
              CV
            </div>
            <span className="text-sm sm:text-base font-extrabold tracking-tight text-slate-900 whitespace-nowrap">
              <span className="hidden sm:inline">JECRC </span>
              <span className="text-indigo-600">CampusVault</span>
            </span>
          </button>

          {/* Desktop Header Problem Search Bar */}
          <div className="hidden md:block flex-1 max-w-xl relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                if (activeTab !== 'marketplace') setActiveTab('marketplace');
              }}
              placeholder="Search lab coat, blazer, drafter, RTU DBMS unit 3..."
              className="w-full h-10 pl-10 pr-4 rounded-xl bg-slate-100/90 focus:bg-white border border-transparent focus:border-indigo-500 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-colors"
            />
          </div>

          {/* Right Action Cluster */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Collapsed SQL Observability Console Icon */}
            <button
              type="button"
              onClick={() => setConsoleOpen((p) => !p)}
              title="Observability & SQL Console"
              className={`p-2 rounded-xl transition-colors ${
                consoleOpen
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-indigo-600'
              }`}
              aria-label="Open Observability and SQL Console"
            >
              <Terminal className="w-5 h-5" />
            </button>

            {/* Live Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={handleOpenNotifBell}
                className="relative p-2 rounded-xl text-slate-600 hover:bg-slate-100 hover:text-indigo-600 transition-colors"
                aria-label="Notifications"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center font-mono">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden z-50">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">
                      Alerts for {currentUser.name.split(' ')[0]}
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">
                      {myNotifications.length} total
                    </span>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                    {myNotifications.length === 0 ? (
                      <p className="p-5 text-xs text-slate-400 text-center">
                        No alerts yet. Updates appear here when orders change status.
                      </p>
                    ) : (
                      myNotifications.map((note) => (
                        <button
                          key={note.id}
                          type="button"
                          onClick={() => {
                            setNotifOpen(false);
                            setActiveTab(
                              note.title.toLowerCase().includes('request')
                                ? 'lending'
                                : 'orders'
                            );
                          }}
                          className="w-full text-left p-3.5 hover:bg-slate-50 transition-colors"
                        >
                          <p className="text-xs font-bold text-slate-900">{note.title}</p>
                          <p className="text-xs text-slate-600 mt-0.5 leading-snug">
                            {note.message}
                          </p>
                          <p className="text-[10px] text-slate-400 mt-1">
                            {formatShortDate(note.created_at)}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Shopping Cart Button */}
            <button
              type="button"
              onClick={() => {
                setCartOpen(true);
                setNotifOpen(false);
                setProfileMenuOpen(false);
              }}
              className="relative p-2 rounded-xl text-slate-600 hover:bg-slate-100 hover:text-indigo-600 transition-colors"
              aria-label="Open Cart"
            >
              <ShoppingCart className="w-5 h-5" />
              {cart.length > 0 && (
                <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center font-mono">
                  {cart.length}
                </span>
              )}
            </button>

            {/* User Profile Switcher (Desktop Dropdown / Mobile Sheet Trigger) */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  if (window.innerWidth < 768) {
                    setMobileProfileOpen(true);
                    setNotifOpen(false);
                  } else {
                    setProfileMenuOpen((p) => !p);
                    setNotifOpen(false);
                  }
                }}
                aria-label="Open profile menu"
                className="flex items-center gap-2 p-1 md:pl-2 md:pr-2.5 md:py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 transition-colors min-h-[40px]"
              >
                <div className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 font-bold text-xs flex items-center justify-center">
                  {currentUser.name.charAt(0)}
                </div>
                <div className="hidden md:block text-left leading-tight">
                  <p className="text-xs font-bold text-slate-900">
                    {currentUser.name.split(' ')[0]}
                  </p>
                  <p className="text-[10px] font-mono text-slate-500">
                    {currentUser.roll_no}
                  </p>
                </div>
                <ChevronDown className="hidden md:block w-3.5 h-3.5 text-slate-400" />
              </button>

              {profileMenuOpen && (
                <div className="absolute right-0 mt-2 w-64 bg-white rounded-2xl border border-slate-200 shadow-xl p-2 z-50 space-y-1">
                  <div className="px-3 py-2 border-b border-slate-100">
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 mb-0.5">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Verified JECRC Student
                    </div>
                    <p className="text-sm font-bold text-slate-900">{currentUser.name}</p>
                    <p className="text-xs font-mono text-slate-500">
                      {currentUser.roll_no} · Trust {currentUser.trust_score.toFixed(2)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setListModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    <Plus className="w-4 h-4 text-indigo-600" />
                    List an Item for Rent
                  </button>

                  <div className="px-3 py-1.5">
                    <p className="text-[10px] font-semibold text-slate-400 mb-1.5 flex items-center gap-1">
                      <Database className="w-3 h-3" />
                      Snowflake API Mode
                    </p>
                    <div className="grid grid-cols-2 gap-1 p-0.5 bg-slate-100 rounded-lg">
                      <button
                        type="button"
                        onClick={() => handleToggleSnowflakeMode('demo')}
                        className={`py-1 rounded-md text-[11px] font-semibold ${
                          snowflakeMode === 'demo' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                        }`}
                      >
                        Demo Mock
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleSnowflakeMode('live')}
                        className={`py-1 rounded-md text-[11px] font-semibold ${
                          snowflakeMode === 'live' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-500'
                        }`}
                      >
                        Live SQL
                      </button>
                    </div>
                  </div>

                  <div className="border-t border-slate-100 pt-1">
                    <p className="px-3 py-1 text-[10px] font-semibold text-slate-400">
                      Quick Switch Demo Account
                    </p>
                    <button
                      type="button"
                      onClick={() => handleQuickSwitchDemo(DEMO_BORROWER_ROLL)}
                      className="w-full flex items-center justify-between px-3 py-1.5 rounded-xl text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      <span className="flex items-center gap-1.5">
                        <Repeat className="w-3.5 h-3.5" />
                        Aarav (Borrower)
                      </span>
                      <span className="font-mono text-[10px]">{DEMO_BORROWER_ROLL}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleQuickSwitchDemo(DEMO_OWNER_ROLL)}
                      className="w-full flex items-center justify-between px-3 py-1.5 rounded-xl text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                    >
                      <span className="flex items-center gap-1.5">
                        <Repeat className="w-3.5 h-3.5" />
                        Diya (Owner)
                      </span>
                      <span className="font-mono text-[10px]">{DEMO_OWNER_ROLL}</span>
                    </button>
                  </div>

                  <div className="border-t border-slate-100 pt-1">
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50"
                    >
                      <LogOut className="w-4 h-4" />
                      Sign Out / Switch ID
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Mobile Second-Row Problem Search Bar */}
        <div className="md:hidden px-3.5 pb-2.5 pt-0.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                if (activeTab !== 'marketplace') setActiveTab('marketplace');
              }}
              placeholder="Search lab coat, drafter, RTU DBMS..."
              className="w-full h-11 pl-10 pr-4 rounded-xl bg-slate-100/90 focus:bg-white border border-transparent focus:border-indigo-500 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-colors"
            />
          </div>
        </div>

        {/* Clean Secondary Nav Tabs (Desktop >= 768px) */}
        <div className="hidden md:block border-t border-slate-100 bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-1 overflow-x-auto no-scrollbar py-1.5">
            {[
              { id: 'marketplace' as const, label: 'Marketplace', icon: Store },
              { id: 'orders' as const, label: 'My Orders (Borrowing)', icon: Package },
              { id: 'lending' as const, label: 'Owner Dashboard (Lending)', icon: ShieldCheck },
              { id: 'rtu' as const, label: 'RTU Video Rescue', icon: PlaySquare },
              { id: 'insights' as const, label: 'Campus Insights', icon: BarChart3 },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    if (tab.id === 'insights') refreshInsights();
                  }}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                  {tab.id === 'lending' && pendingIncomingRequests.length > 0 && (
                    <span
                      className={`ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold leading-none ${
                        active ? 'bg-white text-indigo-700' : 'bg-amber-500 text-white'
                      }`}
                    >
                      {pendingIncomingRequests.length}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3.5 sm:px-6 py-5 sm:py-6 pb-28 md:pb-16 min-w-0">
        {activeTab === 'marketplace' && (
          <div className="space-y-6">
            {pendingIncomingRequests.length > 0 && !incomingBannerDismissed && (
              <div
                role="status"
                className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs"
              >
                <div className="flex items-center gap-2.5 text-xs sm:text-sm text-amber-950 min-w-0">
                  <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-500 text-white text-[11px] font-mono font-bold shrink-0">
                    {pendingIncomingRequests.length}
                  </span>
                  <span className="font-semibold break-words">
                    {pendingIncomingRequests.length === 1
                      ? 'You have 1 pending rental request waiting for approval.'
                      : `You have ${pendingIncomingRequests.length} pending rental requests waiting for approval.`}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActiveTab('lending')}
                    className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    View Request
                  </button>
                  <button
                    type="button"
                    onClick={() => setIncomingBannerDismissed(true)}
                    className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-100 transition-colors"
                    aria-label="Dismiss incoming request banner"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* Sleek Indigo Hero Banner */}
            <section className="rounded-3xl bg-gradient-to-r from-slate-900 via-slate-900 to-indigo-700 text-white p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6 shadow-md">
              <div className="max-w-2xl">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-emerald-300 text-xs font-semibold mb-3">
                  <Zap className="w-3.5 h-3.5" />
                  20-Min Hostel Pickup · Verified JECRC Only
                </span>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight leading-tight">
                  Campus essentials on rent, right outside your hostel gate.
                </h1>
                <p className="text-sm text-indigo-100/90 mt-2">
                  Skip buying expensive blazers, lab coats, or mini drafters for a single day. Protected by 4-digit handover OTP & live tracking.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setListModalOpen(true)}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white text-slate-900 hover:bg-indigo-50 text-xs sm:text-sm font-bold shadow-sm transition-colors"
                >
                  <Plus className="w-4 h-4 text-indigo-600" />
                  List an Item
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('rtu')}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs sm:text-sm font-semibold transition-colors"
                >
                  <BookOpen className="w-4 h-4" />
                  RTU Rescue
                </button>
              </div>
            </section>

            {/* Quick Search Tags + 5 Visual Category Pills (single-row horizontal scroll on mobile) */}
            <section className="space-y-3.5 min-w-0">
              <div className="flex flex-nowrap overflow-x-auto no-scrollbar items-center gap-2 pb-1 -mx-3.5 px-3.5 sm:mx-0 sm:px-0">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCategory('ALL');
                    setHostelFilter('ALL');
                    setSizeFilter('ALL');
                    setBranchFilter('ALL');
                  }}
                  className={`px-4 py-2 min-h-[44px] md:min-h-0 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    selectedCategory === 'ALL'
                      ? 'bg-slate-900 text-white shadow-sm'
                      : 'bg-white border border-slate-200 text-slate-700 hover:border-indigo-300'
                  }`}
                >
                  All Items
                </button>
                {PROBLEM_CHIPS.map((chip) => {
                  const isActive =
                    chip.id !== 'RTU_EXAM_RESCUE' && selectedCategory === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => {
                        if (chip.id === 'RTU_EXAM_RESCUE') {
                          setActiveTab('rtu');
                          return;
                        }
                        setSelectedCategory(chip.id);
                        setHostelFilter('ALL');
                        setSizeFilter('ALL');
                        setBranchFilter('ALL');
                      }}
                      className={`px-4 py-2 min-h-[44px] md:min-h-0 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                        chip.id === 'RTU_EXAM_RESCUE'
                          ? 'bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-100'
                          : isActive
                            ? 'bg-indigo-600 text-white shadow-sm'
                            : 'bg-white border border-slate-200 text-slate-700 hover:border-indigo-300'
                      }`}
                    >
                      {chip.id === 'RTU_EXAM_RESCUE' && <PlaySquare className="w-3.5 h-3.5" />}
                      {chip.label}
                    </button>
                  );
                })}
              </div>

              {/* Filters & Trending tags */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs min-w-0">
                <div className="flex flex-nowrap overflow-x-auto no-scrollbar items-center gap-2 pb-1 -mx-3.5 px-3.5 sm:mx-0 sm:px-0">
                  <span className="text-slate-400 font-medium shrink-0">Trending:</span>
                  {QUICK_SEARCH_TAGS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setSearchInput(tag)}
                      className="px-3 py-1.5 min-h-[36px] md:min-h-0 rounded-lg bg-white border border-slate-200/80 text-slate-600 hover:text-indigo-600 hover:border-indigo-300 transition-colors whitespace-nowrap shrink-0"
                    >
                      {tag}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Hostel filter"
                    value={hostelFilter}
                    onChange={(e) => setHostelFilter(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                  >
                    <option value="ALL">All Pickups</option>
                    {HOSTEL_BLOCKS.map((h) => (
                      <option key={h} value={h}>{h}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Size filter"
                    value={sizeFilter}
                    onChange={(e) => setSizeFilter(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
                  >
                    <option value="ALL">All Sizes</option>
                    {['Standard', 'S', 'M', 'L', 'XL'].map((s) => (
                      <option key={s} value={s}>Size {s}</option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-medium cursor-pointer">
                    <input
                      type="checkbox"
                      checked={availableOnly}
                      onChange={(e) => setAvailableOnly(e.target.checked)}
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    In Stock
                  </label>
                </div>
              </div>

              {selectedCategory !== 'ALL' && (
                <p className="text-xs text-slate-500">
                  {PROBLEM_CATEGORY_DESCRIPTIONS[selectedCategory]}
                </p>
              )}
            </section>

            {/* Matched RTU Videos inside unified search */}
            {matchedRtuVideos.length > 0 && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-900">
                    Matching RTU Exam Video Rescue
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('rtu')}
                    className="text-xs font-semibold text-indigo-600 hover:text-indigo-700"
                  >
                    Open 3-click selector
                  </button>
                </div>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {matchedRtuVideos.map((vid, idx) => (
                    <RtuVideoCard
                      key={vid.id}
                      video={vid}
                      label={idx === 0 ? 'Primary Rescue' : 'Backup Link'}
                      isUpvoted={upvotedVideoIds.includes(vid.id)}
                      onUpvote={handleUpvoteVideo}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Product Grid */}
            <section className="space-y-4">
              {loadingData ? (
                <ListingGridSkeleton />
              ) : filteredListings.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-3xl p-12 text-center max-w-xl mx-auto shadow-sm">
                  <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-50 text-rose-500 flex items-center justify-center mb-4">
                    <BellPlus className="w-7 h-7" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 mb-1">
                    No rentals matched “{debouncedQuery || 'your filters'}”
                  </h3>
                  <p className="text-sm text-slate-500 mb-6">
                    Log a priority alert in Snowflake so verified owners in your hostel list it right away.
                  </p>
                  <div className="flex flex-wrap justify-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        handlePriorityNotify(
                          debouncedQuery || 'Custom Campus Item',
                          selectedCategory === 'ALL' ? 'ALL' : selectedCategory
                        )
                      }
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm"
                    >
                      <BellPlus className="w-4 h-4" />
                      Request / Notify Me
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput('');
                        setDebouncedQuery('');
                        setSelectedCategory('ALL');
                        setHostelFilter('ALL');
                        setSizeFilter('ALL');
                        setAvailableOnly(false);
                      }}
                      className="px-5 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Reset Filters
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
                  {filteredListings.map((item) => (
                    <ListingCard
                      key={item.id}
                      listing={item}
                      isOwnListing={
                        normalizeRollNumber(item.owner_roll_no) ===
                        normalizeRollNumber(currentUser.roll_no)
                      }
                      inCart={cartIds.has(item.id)}
                      onAddToCart={handleAddToCart}
                      onQuickRent={handleQuickRent}
                      onNotify={(target) =>
                        handlePriorityNotify(target.title, target.problem_category)
                      }
                    />
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {(activeTab === 'orders' || activeTab === 'lending') && (
          <BookingsLifecycleView
            key={`${currentUser.roll_no}-${activeTab}-${ordersTabNonce}`}
            bookings={bookings}
            listings={listings}
            users={users}
            currentUser={currentUser}
            initialTab={activeTab === 'lending' ? 'lending' : 'borrowing'}
            syncSource={syncSource}
            lastSyncedAt={lastSyncedAt}
            refreshing={refreshingRentals}
            onRefresh={refreshBookingsState}
            onTransition={handleTransitionBooking}
            onSendMessage={handleSendBookingMessage}
          />
        )}

        {activeTab === 'rtu' && (
          <RtuRescueView
            videos={rtuVideos}
            upvotedIds={upvotedVideoIds}
            onUpvote={handleUpvoteVideo}
          />
        )}

        {activeTab === 'insights' && (
          <CampusInsightsView
            data={insights}
            loading={loadingInsights}
            onRefresh={refreshInsights}
          />
        )}
      </main>

      {/* Drawers & Modals */}
      <CartDrawer
        isOpen={cartOpen}
        items={cart}
        onClose={() => setCartOpen(false)}
        onUpdateDuration={(listingId, duration) =>
          setCart((prev) =>
            prev.map((c) => (c.listing.id === listingId ? { ...c, duration } : c))
          )
        }
        onRemoveItem={(listingId) =>
          setCart((prev) => prev.filter((c) => c.listing.id !== listingId))
        }
        onProceedToPayment={handleProceedToPayment}
      />

      <PaymentCheckoutModal
        isOpen={paymentModalOpen}
        items={cart}
        initialPickupLocation={paymentPickupLoc}
        initialPickupSlot={paymentPickupSlot}
        onClose={() => setPaymentModalOpen(false)}
        onBackToCart={() => {
          setPaymentModalOpen(false);
          setCartOpen(true);
        }}
        onPaymentConfirmed={handlePaymentConfirmed}
        onViewOrders={() => {
          setActiveTab('orders');
          setOrdersTabNonce((n) => n + 1);
        }}
      />

      <ListItemModal
        isOpen={listModalOpen}
        currentUser={currentUser}
        onClose={() => setListModalOpen(false)}
        onSubmit={handleCreateListing}
      />

      {/* Mobile Bottom Navigation Bar (< 768px) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 transform-gpu border-t border-slate-200 shadow-[0_-4px_20px_rgba(15,23,42,0.06)] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-4 h-14">
          {[
            {
              id: 'explore' as const,
              label: 'Explore',
              icon: Store,
              active: activeTab === 'marketplace' || activeTab === 'rtu',
              onClick: () => setActiveTab('marketplace'),
            },
            {
              id: 'orders' as const,
              label: 'Orders',
              icon: Package,
              active: activeTab === 'orders' || activeTab === 'lending',
              onClick: () => setActiveTab('orders'),
            },
            {
              id: 'insights' as const,
              label: 'Insights',
              icon: BarChart3,
              active: activeTab === 'insights',
              onClick: () => {
                setActiveTab('insights');
                refreshInsights();
              },
            },
            {
              id: 'profile' as const,
              label: 'Profile',
              icon: User,
              active: mobileProfileOpen,
              onClick: () => setMobileProfileOpen(true),
            },
          ].map((nav) => {
            const Icon = nav.icon;
            return (
              <button
                key={nav.id}
                type="button"
                onClick={nav.onClick}
                className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors min-h-[56px] ${
                  nav.active ? 'text-indigo-600' : 'text-slate-500'
                }`}
              >
                <span className="relative inline-flex">
                  <Icon className="w-5 h-5" />
                  {nav.id === 'orders' && pendingIncomingRequests.length > 0 && (
                    <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-white text-[10px] font-mono font-bold flex items-center justify-center leading-none">
                      {pendingIncomingRequests.length}
                    </span>
                  )}
                </span>
                <span>{nav.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Mobile Profile & Account Bottom Sheet */}
      {mobileProfileOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 flex items-end"
          role="dialog"
          aria-modal="true"
          aria-label="Student profile and account options"
        >
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileProfileOpen(false)}
          />
          <div className="relative w-full max-h-[90dvh] overflow-y-auto bg-white rounded-t-3xl shadow-2xl pb-[env(safe-area-inset-bottom)]">
            <div className="pt-2.5 pb-1 flex justify-center">
              <span className="w-10 h-1 rounded-full bg-slate-200" />
            </div>
            <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 mb-0.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Verified JECRC Student
                </div>
                <p className="text-base font-bold text-slate-900 truncate">
                  {currentUser.name}
                </p>
                <p className="text-xs font-mono text-slate-500 break-all">
                  {currentUser.roll_no} · {currentUser.branch} Sem {currentUser.sem} · Trust {currentUser.trust_score.toFixed(2)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobileProfileOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:bg-slate-100 shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center"
                aria-label="Close profile sheet"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setMobileProfileOpen(false);
                  setListModalOpen(true);
                }}
                className="w-full min-h-[48px] flex items-center gap-3 px-4 rounded-xl bg-indigo-600 text-white text-sm font-semibold"
              >
                <Plus className="w-4 h-4" />
                List an Item for Rent
              </button>

              <button
                type="button"
                onClick={() => {
                  setMobileProfileOpen(false);
                  setActiveTab('lending');
                }}
                className="w-full min-h-[44px] flex items-center gap-3 px-4 rounded-xl bg-slate-50 text-slate-800 text-xs font-semibold"
              >
                <ShieldCheck className="w-4 h-4 text-indigo-600" />
                Owner Dashboard (Lending Requests)
              </button>

              <button
                type="button"
                onClick={() => {
                  setMobileProfileOpen(false);
                  setActiveTab('rtu');
                }}
                className="w-full min-h-[44px] flex items-center gap-3 px-4 rounded-xl bg-slate-50 text-slate-800 text-xs font-semibold"
              >
                <PlaySquare className="w-4 h-4 text-indigo-600" />
                RTU Video Rescue
              </button>

              <div className="pt-2 border-t border-slate-100">
                <p className="px-1 text-[11px] font-semibold text-slate-500 mb-2 flex items-center gap-1.5">
                  <Database className="w-3.5 h-3.5" />
                  Snowflake API Mode
                </p>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => handleToggleSnowflakeMode('demo')}
                    className={`min-h-[40px] rounded-lg text-xs font-semibold ${
                      snowflakeMode === 'demo' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    Demo Mock
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleSnowflakeMode('live')}
                    className={`min-h-[40px] rounded-lg text-xs font-semibold ${
                      snowflakeMode === 'live' ? 'bg-white text-indigo-600 shadow-xs' : 'text-slate-500'
                    }`}
                  >
                    Live SQL
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <p className="px-1 text-[11px] font-semibold text-slate-500">
                  Quick Switch Demo Account
                </p>
                <button
                  type="button"
                  onClick={() => handleQuickSwitchDemo(DEMO_BORROWER_ROLL)}
                  className="w-full min-h-[44px] flex items-center justify-between px-3.5 rounded-xl bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  <span className="flex items-center gap-2">
                    <Repeat className="w-3.5 h-3.5 text-indigo-600" />
                    Aarav (Borrower)
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">{DEMO_BORROWER_ROLL}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickSwitchDemo(DEMO_OWNER_ROLL)}
                  className="w-full min-h-[44px] flex items-center justify-between px-3.5 rounded-xl bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  <span className="flex items-center gap-2">
                    <Repeat className="w-3.5 h-3.5 text-indigo-600" />
                    Diya (Owner)
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">{DEMO_OWNER_ROLL}</span>
                </button>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 rounded-xl bg-rose-50 text-rose-600 text-xs font-bold"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out / Switch ID
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Floating Context-Aware CampusBuddy AI Assistant */}
      <CampusBuddyWidget
        context={{ currentUser, bookings, listings, rtuVideos }}
        onAction={handleBuddyAction}
      />

      <VivaConsoleDrawer
        isOpen={consoleOpen}
        onToggle={() => setConsoleOpen((p) => !p)}
        logs={logs}
        mode={snowflakeMode}
        serverStatus={serverStatus}
        onClearLogs={() => snowflakeService.clearLogs()}
        onResetSeed={handleResetSeed}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CampusVaultApp />
    </ErrorBoundary>
  );
}
