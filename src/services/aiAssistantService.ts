import type { BookingRecord, RentalListing, RtuVideo, UserRecord } from '../types';
import { getStatusLabel } from '../utils/stateMachine';
import { formatCurrency } from '../utils/validation';

export interface BuddyAction {
  label: string;
  type:
    | 'OPEN_ORDERS'
    | 'OPEN_LENDING'
    | 'OPEN_RTU'
    | 'SEARCH_ITEM'
    | 'OPEN_INSIGHTS'
    | 'ASK_PROMPT';
  payload?: string;
}

export interface BuddyMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actions?: BuddyAction[];
  source?: 'local' | 'gemini';
  created_at: string;
}

export interface BuddyContext {
  currentUser: UserRecord;
  bookings: BookingRecord[];
  listings: RentalListing[];
  rtuVideos: RtuVideo[];
}

export const STARTER_PROMPTS = [
  'Online payment & UPI supported?',
  'Find my Handover OTP',
  'Help me prepare for RTU exam',
  'How do deposits & returns work?',
];

export const APP_KNOWLEDGE_BASE = `
JECRC CampusVault Full Knowledge Base:
- Payments: Online payments ARE supported via UPI Apps (GPay, PhonePe, Paytm with both UPI ID input and QR Code scan timer), Debit/Credit Cards (masked validation, never stored), and Cash at Pickup (COD). Clicking Checkout or Quick Rent opens the mandatory "Pay & Confirm Order" step with itemized Rental Fee + Refundable Deposit. Paid orders get a verified TXN_ID receipt (e.g. CV-UPI-849201, CV-CRD-390482); Cash at Pickup is marked COD_PENDING.
- Security Deposits & Refunds: 100% refundable when the item is returned on time in good condition. After return, the borrower clicks "Initiate Return" and the owner inspects & rates condition to unlock the deposit and update Trust Score.
- Handover OTP Flow: (1) Borrower pays/confirms COD -> REQUESTED. (2) Owner accepts -> APPROVED & unique 4-digit OTP is generated. (3) Owner marks READY_FOR_PICKUP. (4) Borrower shares the 4-digit OTP shown ONLY on their My Orders screen. (5) Owner enters OTP in Owner Dashboard to mark ACTIVE_BORROW.
- JECRC Verification: Exclusive to JECRC students. New student registration REQUIRES uploading a JECRC ID card image and cross-matching the exact YYJE#### Student ID format (e.g., 24JE1041 = Admission Year 2024, JE = JECRC code, 1041 = serial) plus "JECRC" branding. Duplicate IDs are switched to Sign In.
- RTU Video Rescue: 3-click curated selector (Branch -> Sem -> Subject/Unit) with 15-Min Crash, Concept, and PYQ lectures, YouTube timestamps, backup links, and community upvotes.
- Campus Insights & Snowflake: Powered by Snowflake SQL REST API (/api/v2/statements) with Demo Mock and Live SQL modes. Core tables: USERS, RENTAL_LISTINGS, BOOKINGS (stores payment_method, payment_status, transaction_id, handover_otp), SEARCH_DEMAND_LOGS, and RTU_VIDEOS. Inspect queries anytime in the header SQL Console icon.
`.trim();

function findListing(ctx: BuddyContext, listingId: string): RentalListing | undefined {
  return ctx.listings.find((l) => l.id === listingId);
}

function getPaymentSummaryText(b: BookingRecord, fallbackAmount: number): string {
  const amount = (b.total_rent || fallbackAmount) + (b.deposit_amount || 0);
  const isCod = b.payment_status === 'COD_PENDING' || b.payment_method === 'Cash at Pickup';
  if (isCod) {
    return `CASH AT PICKUP (${formatCurrency(amount)})`;
  }
  const methodLabel =
    b.payment_method === 'Demo UPI' || b.payment_method === 'PhonePe'
      ? 'UPI'
      : b.payment_method || 'UPI';
  return `PAID via ${methodLabel} (${formatCurrency(amount)})${b.transaction_id ? ` • ${b.transaction_id}` : ''}`;
}

function buildCompactContextString(ctx: BuddyContext): string {
  const myRoll = ctx.currentUser.roll_no.toUpperCase();
  const myOrders = ctx.bookings
    .filter((b) => b.borrower_roll_no.toUpperCase() === myRoll)
    .slice(0, 6)
    .map((b) => {
      const l = findListing(ctx, b.listing_id);
      const otpNote =
        (b.status === 'APPROVED' || b.status === 'READY_FOR_PICKUP') && b.handover_otp
          ? `OTP=${b.handover_otp}`
          : 'OTP=pending/hidden';
      const payNote = getPaymentSummaryText(b, l?.price || 0);
      return `Order ${b.id}: ${l?.title || b.listing_id}, status=${getStatusLabel(b.status)}, pickup=${b.pickup_location}, payment=${payNote}, ${otpNote}`;
    });

  const ownerOrders = ctx.bookings
    .filter((b) => {
      const l = findListing(ctx, b.listing_id);
      return l && l.owner_roll_no.toUpperCase() === myRoll;
    })
    .slice(0, 6)
    .map((b) => {
      const l = findListing(ctx, b.listing_id);
      const payNote = getPaymentSummaryText(b, l?.price || 0);
      // Never disclose borrower OTP to the owner in AI context
      return `Incoming ${b.id}: ${l?.title || b.listing_id}, status=${getStatusLabel(b.status)}, borrower=${b.borrower_roll_no}, payment=${payNote}`;
    });

  const sampleItems = ctx.listings
    .filter((l) => l.status === 'AVAILABLE')
    .slice(0, 8)
    .map((l) => `${l.title} (${formatCurrency(l.price)}, deposit ${formatCurrency(l.deposit)}, ${l.hostel_block})`);

  const sampleVideos = ctx.rtuVideos
    .filter((v) => !v.is_backup)
    .slice(0, 5)
    .map((v) => `${v.subject} Unit ${v.unit} (${v.mode}): ${v.title}`);

  return [
    APP_KNOWLEDGE_BASE,
    '',
    `Current User: ${ctx.currentUser.name} (${ctx.currentUser.roll_no}), ${ctx.currentUser.branch} Sem ${ctx.currentUser.sem}, Trust ${ctx.currentUser.trust_score.toFixed(2)}`,
    `Borrower Orders (${myOrders.length}): ${myOrders.join('; ') || 'none'}`,
    `Owner Incoming Requests (${ownerOrders.length}): ${ownerOrders.join('; ') || 'none'}`,
    `Available Rentals: ${sampleItems.join('; ')}`,
    `RTU Videos: ${sampleVideos.join('; ')}`,
  ].join('\n');
}

type IntentId =
  | 'GREETING'
  | 'PAYMENT_ONLINE'
  | 'HANDOVER_OTP'
  | 'ORDER_STATUS'
  | 'DEPOSIT_REFUND'
  | 'HOW_IT_WORKS'
  | 'JECRC_VERIFICATION'
  | 'RTU_EXAM_RESCUE'
  | 'SNOWFLAKE_TECH'
  | 'ITEM_SEARCH';

function scoreIntent(q: string, keywords: string[]): number {
  let score = 0;
  for (const kw of keywords) {
    if (q.includes(kw)) {
      score += kw.includes(' ') ? 3 : 1.5;
    }
  }
  return score;
}

function detectIntent(q: string, listings: RentalListing[]): IntentId | null {
  const scores: Record<IntentId, number> = {
    GREETING: 0,
    PAYMENT_ONLINE: scoreIntent(q, [
      'online payment',
      'payment',
      'pay',
      'upi',
      'gpay',
      'google pay',
      'phonepe',
      'paytm',
      'bhim',
      'qr',
      'qr code',
      'debit card',
      'credit card',
      'card',
      'cash',
      'cod',
      'cash at pickup',
      'cash on pickup',
      'txn',
      'transaction',
      'receipt',
      'paise',
      'paisa',
      'le sakta',
      'le sakte',
      'chalega',
      'kar sakte',
      'kar skte',
      'pay kar',
      'kaise pay',
      'checkout',
      'bill',
      'charge',
    ]),
    HANDOVER_OTP: scoreIntent(q, [
      'otp',
      'pin',
      'pickup code',
      'handover code',
      'handover otp',
      '4 digit',
      'four digit',
      'otp kya hai',
      'code batao',
      'otp batao',
      'mera otp',
    ]),
    ORDER_STATUS: scoreIntent(q, [
      'order status',
      'mera order',
      'my order',
      'order',
      'status',
      'track',
      'booking',
      'kahan tak',
      'kaha tak',
      'pahuncha',
      'pohcha',
      'kab milega',
      'pickup',
      'ready',
      'lending',
      'incoming',
      'request',
      'owner dashboard',
    ]),
    DEPOSIT_REFUND: scoreIntent(q, [
      'deposit',
      'security deposit',
      'refund',
      'wapas',
      'vapas',
      'return',
      'trust score',
      'trust',
      'rating',
      'damage',
      'late',
      'wapas milega',
      'paise wapas',
      'refund milega',
      'kaise return',
    ]),
    HOW_IT_WORKS: scoreIntent(q, [
      'how it works',
      'how to rent',
      'kaise rent',
      'rent karu',
      'rent kare',
      'list item',
      'list an item',
      'apna saman',
      'kaise list',
      'how to list',
      'bechna',
      'lend',
      'guide',
      'steps',
      'start',
    ]),
    JECRC_VERIFICATION: scoreIntent(q, [
      'verify',
      'verification',
      'jecrc',
      'id card',
      'roll no',
      'roll number',
      'ejc',
      'ocr',
      'non jecrc',
      'outside',
      'outsider',
      'allowed',
      'sign up',
      'sign in',
      'login',
      'duplicate',
      'id kaise',
      'account',
    ]),
    RTU_EXAM_RESCUE: scoreIntent(q, [
      'rtu',
      'exam',
      'dbms',
      'operating system',
      'os',
      'computer networks',
      'cn',
      'graphics',
      'video',
      'lecture',
      'crash',
      'pyq',
      'unit',
      'prepare',
      'prep',
      'padhai',
      'notes',
      'study',
      'last night',
      'tomorrow exam',
    ]),
    SNOWFLAKE_TECH: scoreIntent(q, [
      'snowflake',
      'sql',
      'database',
      'schema',
      'table',
      'analytics',
      'insights',
      'backend',
      'api',
      'viva',
      'console',
      'store',
      'data kahan',
      'query',
      'live mode',
      'demo mode',
      'architecture',
    ]),
    ITEM_SEARCH: 0,
  };

  // Boost payment intent when user asks a payment question mentioning "card" or "upi" or "online"
  if (q.includes('online') && (q.includes('pay') || q.includes('upi') || q.includes('le'))) {
    scores.PAYMENT_ONLINE += 3;
  }

  // Boost deposit intent strongly if explicitly asking about refund / deposit return
  if ((q.includes('deposit') || q.includes('refund')) && (q.includes('wapas') || q.includes('back') || q.includes('return') || q.includes('milega'))) {
    scores.DEPOSIT_REFUND += 3;
  }

  // Check pure greeting only if no substantive intent matched
  const trimmed = q.replace(/[^a-z\s]/g, '').trim();
  if (/^(hi|hey|hello|hii|namaste|yo|hola|good morning|good evening)(\s+buddy|\s+ai)?$/.test(trimmed)) {
    return 'GREETING';
  }

  // Dynamic listing keyword matching
  const itemWords = [
    'lab coat',
    'coat',
    'blazer',
    'suit',
    'drafter',
    'mini drafter',
    'calculator',
    'fx-991',
    'kurta',
    'ethnic',
    'book',
    'manual',
    'arduino',
    'multimeter',
    'breadboard',
    't-scale',
    'tscale',
  ];
  const listingMatch = itemWords.some((w) => q.includes(w)) || listings.some((l) =>
    l.title
      .toLowerCase()
      .split(/\s+/)
      .some((tok) => tok.length >= 5 && q.includes(tok))
  );
  if (listingMatch) {
    scores.ITEM_SEARCH = 2.5;
    // If asking specifically where my lab coat order is, keep ORDER_STATUS competitive
    if (q.includes('order') || q.includes('status') || q.includes('pahuncha') || q.includes('otp')) {
      scores.ORDER_STATUS += 2;
    }
  }

  let best: IntentId | null = null;
  let bestScore = 0;
  for (const [id, val] of Object.entries(scores) as [IntentId, number][]) {
    if (val > bestScore) {
      bestScore = val;
      best = id;
    }
  }

  return bestScore >= 1.5 ? best : null;
}

function runLocalIntentMatch(prompt: string, ctx: BuddyContext): {
  text: string;
  actions: BuddyAction[];
} {
  const q = prompt.trim().toLowerCase();
  const myRoll = ctx.currentUser.roll_no.toUpperCase();
  const firstName = ctx.currentUser.name.split(' ')[0];

  const myOrders = ctx.bookings.filter((b) => b.borrower_roll_no.toUpperCase() === myRoll);
  const incomingOwnerOrders = ctx.bookings.filter((b) => {
    const l = findListing(ctx, b.listing_id);
    return l && l.owner_roll_no.toUpperCase() === myRoll;
  });

  const intent = detectIntent(q, ctx.listings);

  switch (intent) {
    case 'GREETING': {
      return {
        text: `Hey **${firstName}**! Welcome to JECRC CampusVault. I can help you with **UPI/Card/Cash payments**, your **4-digit Handover OTP**, **live order tracking**, **deposit refunds**, or **RTU exam rescue videos**.`,
        actions: [
          { label: 'Online payment supported?', type: 'ASK_PROMPT', payload: 'Online payment & UPI supported?' },
          { label: 'Find my OTP', type: 'ASK_PROMPT', payload: 'Find my Handover OTP' },
          { label: 'RTU Exam Rescue', type: 'OPEN_RTU' },
        ],
      };
    }

    case 'PAYMENT_ONLINE': {
      const latestPaid = myOrders.find((b) => b.transaction_id);
      const paymentProofNote = latestPaid
        ? ` Your latest order **${latestPaid.id}** is **${getPaymentSummaryText(latestPaid, findListing(ctx, latestPaid.listing_id)?.price || 0)}**.`
        : '';

      if (q.includes('cash') || q.includes('cod') || q.includes('handover')) {
        return {
          text: `Yes! **Cash at Pickup (COD)** bilkul supported hai. Select **Cash** inside **Pay & Confirm Order**—your booking will show an amber **CASH AT PICKUP (₹X)** badge so you can inspect the item and pay the owner directly at handover.${paymentProofNote}`,
          actions: [
            { label: 'Browse Rentals', type: 'SEARCH_ITEM', payload: '' },
            { label: 'My Orders', type: 'OPEN_ORDERS' },
          ],
        };
      }

      if (q.includes('card') || q.includes('debit') || q.includes('credit')) {
        return {
          text: `Yes! **Debit & Credit Cards** are supported inside our **Pay & Confirm Order** checkout with masked Number, Expiry, and CVV validation (never stored on servers). After the simulated bank check completes, you get a verified **CV-CRD-XXXXXX** receipt.${paymentProofNote}`,
          actions: [
            { label: 'My Orders & Receipts', type: 'OPEN_ORDERS' },
            { label: 'Deposits & Refunds', type: 'ASK_PROMPT', payload: 'How do deposits & returns work?' },
          ],
        };
      }

      if (q.includes('txn') || q.includes('transaction') || q.includes('receipt') || q.includes('proof')) {
        if (latestPaid) {
          const l = findListing(ctx, latestPaid.listing_id);
          return {
            text: `Your latest payment proof for **${l?.title || latestPaid.id}** is **${getPaymentSummaryText(latestPaid, l?.price || 0)}**. You can see payment badges on every card in **My Orders** and **Owner Dashboard**.`,
            actions: [{ label: 'Open My Orders', type: 'OPEN_ORDERS' }],
          };
        }
      }

      return {
        text: `Yes, **online payment supported hai!** Inside **Pay & Confirm Order** you can pay using:\n• **UPI Apps** (GPay, PhonePe, Paytm) via **UPI ID** or **QR Code scan** with a live timer\n• **Debit / Credit Card** (masked local validation)\n• **Cash at Pickup (COD)** directly to the owner at handover.\nEvery order creates a verified **TXN_ID** receipt (e.g., **CV-UPI-849201**) saved to Snowflake.${paymentProofNote}`,
        actions: [
          { label: 'Check My Orders', type: 'OPEN_ORDERS' },
          { label: 'Is Deposit Refundable?', type: 'ASK_PROMPT', payload: 'Deposit wapas milega?' },
        ],
      };
    }

    case 'HANDOVER_OTP': {
      const readyOrApproved = myOrders.filter(
        (b) => (b.status === 'APPROVED' || b.status === 'READY_FOR_PICKUP') && b.handover_otp
      );

      if (readyOrApproved.length > 0) {
        const target = readyOrApproved[0];
        const listing = findListing(ctx, target.listing_id);
        return {
          text: `Your 4-digit Handover OTP for **${listing?.title || target.id}** (${getStatusLabel(target.status)}) is **${target.handover_otp}**. Share this OTP with **${listing?.owner_name || 'the owner'}** at **${target.pickup_location}** after inspecting the item.`,
          actions: [{ label: 'Open My Orders', type: 'OPEN_ORDERS' }],
        };
      }

      if (incomingOwnerOrders.some((b) => b.status === 'READY_FOR_PICKUP' || b.status === 'APPROVED')) {
        return {
          text: 'For security, **Owners cannot view the borrower’s OTP**. Ask the borrower to read the 4-digit OTP shown on their **My Orders** screen, then enter it inside your **Owner Dashboard** to confirm handover.',
          actions: [{ label: 'Open Owner Dashboard', type: 'OPEN_LENDING' }],
        };
      }

      return {
        text: 'You do not have an active pickup OTP right now. Once you complete checkout and the owner **Accepts** your order, a unique 4-digit OTP appears automatically on **My Orders (Borrowing)**.',
        actions: [{ label: 'View My Orders', type: 'OPEN_ORDERS' }],
      };
    }

    case 'ORDER_STATUS': {
      const isAskingAboutLabCoat = q.includes('lab coat') || q.includes('coat');
      if (isAskingAboutLabCoat) {
        const labOrder = myOrders.find((b) =>
          findListing(ctx, b.listing_id)?.title.toLowerCase().includes('lab coat')
        );
        if (labOrder) {
          const l = findListing(ctx, labOrder.listing_id);
          const otpHint =
            labOrder.handover_otp &&
            (labOrder.status === 'APPROVED' || labOrder.status === 'READY_FOR_PICKUP')
              ? ` Your Handover OTP is **${labOrder.handover_otp}**.`
              : '';
          return {
            text: `Your **${l?.title}** (${labOrder.id}) is currently **${getStatusLabel(labOrder.status)}** at **${labOrder.pickup_location}** · **${getPaymentSummaryText(labOrder, l?.price || 0)}**.${otpHint}`,
            actions: [{ label: 'Track Live Order', type: 'OPEN_ORDERS' }],
          };
        }
      }

      if ((q.includes('lending') || q.includes('incoming') || q.includes('owner')) && incomingOwnerOrders.length > 0) {
        const latest = incomingOwnerOrders[0];
        const l = findListing(ctx, latest.listing_id);
        return {
          text: `You have **${incomingOwnerOrders.length}** incoming lending request(s). Latest: **${l?.title || latest.id}** is **${getStatusLabel(latest.status)}** · **${getPaymentSummaryText(latest, l?.price || 0)}**.`,
          actions: [{ label: 'Open Owner Dashboard', type: 'OPEN_LENDING' }],
        };
      }

      if (myOrders.length > 0) {
        const latest = myOrders[0];
        const l = findListing(ctx, latest.listing_id);
        const otpHint =
          latest.handover_otp &&
          (latest.status === 'APPROVED' || latest.status === 'READY_FOR_PICKUP')
            ? ` Share OTP **${latest.handover_otp}** at pickup.`
            : '';
        return {
          text: `You have **${myOrders.length}** order(s). Latest: **${l?.title || latest.id}** is **${getStatusLabel(latest.status)}** for pickup at **${latest.pickup_location}** · **${getPaymentSummaryText(latest, l?.price || 0)}**.${otpHint}`,
          actions: [
            { label: 'Track My Orders', type: 'OPEN_ORDERS' },
            ...(incomingOwnerOrders.length > 0
              ? [{ label: 'Owner Dashboard', type: 'OPEN_LENDING' as const }]
              : []),
          ],
        };
      }

      if (incomingOwnerOrders.length > 0) {
        return {
          text: `You have no borrowing orders yet, but you have **${incomingOwnerOrders.length}** incoming request(s) in your **Owner Dashboard**.`,
          actions: [{ label: 'Open Owner Dashboard', type: 'OPEN_LENDING' }],
        };
      }

      return {
        text: 'You have not placed any orders yet! Browse available items near your hostel and tap **Quick Rent** or **Add to Cart** to complete checkout.',
        actions: [{ label: 'Explore Rentals', type: 'SEARCH_ITEM', payload: '' }],
      };
    }

    case 'DEPOSIT_REFUND': {
      return {
        text: `Haan, security deposits are **100% refundable**! Once you return the item on time in good condition, tap **Initiate Return** in **My Orders**. After the owner inspects and rates it, your deposit is unlocked and your **Trust Score** updates automatically (yours is **${ctx.currentUser.trust_score.toFixed(2)}**).`,
        actions: [
          { label: 'View My Orders', type: 'OPEN_ORDERS' },
          { label: 'Payment Options', type: 'ASK_PROMPT', payload: 'Online payment & UPI supported?' },
        ],
      };
    }

    case 'HOW_IT_WORKS': {
      return {
        text: `**How JECRC CampusVault works:**\n1. Pick an item & tap **Quick Rent** or **Add to Cart**.\n2. Complete **Pay & Confirm Order** (UPI, Card, or Cash at Pickup).\n3. Owner accepts & marks **Ready for Pickup**.\n4. Share your **4-digit Handover OTP** at pickup to start the rental.\nTo **lend**, open your Profile menu → **List an Item for Rent**.`,
        actions: [
          { label: 'Browse Marketplace', type: 'SEARCH_ITEM', payload: '' },
          { label: 'My Orders', type: 'OPEN_ORDERS' },
        ],
      };
    }

    case 'JECRC_VERIFICATION': {
      return {
        text: `CampusVault is **exclusively for verified JECRC students**. New registration requires uploading your **JECRC ID Card** and matching the exact \`YYJE####\` Student ID format (for example, \`24JE1041\` = Batch of 2024). Duplicate IDs are automatically switched to **Sign In**. You are signed in as **${ctx.currentUser.name}** (**${ctx.currentUser.roll_no}**).`,
        actions: [
          { label: 'How Deposits Work', type: 'ASK_PROMPT', payload: 'How do deposits & returns work?' },
          { label: 'Explore Rentals', type: 'SEARCH_ITEM', payload: '' },
        ],
      };
    }

    case 'RTU_EXAM_RESCUE': {
      const subjectMatch = ctx.rtuVideos.find(
        (v) =>
          !v.is_backup &&
          (q.includes(v.subject.toLowerCase()) ||
            (q.includes('os') && v.subject.toLowerCase().includes('operating')) ||
            (q.includes('cn') && v.subject.toLowerCase().includes('network')))
      );
      const topPick =
        subjectMatch ||
        ctx.rtuVideos.find(
          (v) => v.subject.toLowerCase().includes('dbms') && v.mode === '15-Min Crash' && !v.is_backup
        );
      return {
        text: `Use our **3-click RTU Video Rescue** selector (Branch → Sem → Subject/Unit) for **15-Min Crash**, **Concept**, and **PYQ** videos with timestamps & backup links. Top pick: **${topPick?.title || 'DBMS Normalization Crash'}** (${topPick?.duration_label || '14:42'}, **${topPick?.helpful_votes ?? 184}** helpful votes).`,
        actions: [
          { label: 'Open RTU Video Rescue', type: 'OPEN_RTU' },
          { label: 'Find RTU Books', type: 'SEARCH_ITEM', payload: 'RTU' },
        ],
      };
    }

    case 'SNOWFLAKE_TECH': {
      return {
        text: `JECRC CampusVault runs on a **Snowflake SQL REST API** (\`/api/v2/statements\`) data layer with **Demo Mock** & **Live SQL** modes. Five core tables power everything: **USERS**, **RENTAL_LISTINGS**, **BOOKINGS** (stores \`payment_method\`, \`payment_status\`, \`transaction_id\`), **SEARCH_DEMAND_LOGS**, and **RTU_VIDEOS**. Tap the **Terminal icon** in the header anytime to inspect live parameterized SQL queries!`,
        actions: [
          { label: 'Open Campus Insights', type: 'OPEN_INSIGHTS' },
          { label: 'View My Orders', type: 'OPEN_ORDERS' },
        ],
      };
    }

    case 'ITEM_SEARCH': {
      const searchTerms = [
        'lab coat',
        'blazer',
        'suit',
        'drafter',
        'calculator',
        'kurta',
        'book',
        'arduino',
        'multimeter',
        't-scale',
      ];
      const hitTerm = searchTerms.find((kw) => q.includes(kw));
      const matched = hitTerm
        ? ctx.listings.find((l) => l.title.toLowerCase().includes(hitTerm))
        : ctx.listings.find((l) =>
            l.title
              .toLowerCase()
              .split(/\s+/)
              .some((tok) => tok.length >= 5 && q.includes(tok))
          );

      if (matched) {
        return {
          text: `Found **${matched.title}** — **${formatCurrency(matched.price)}** (deposit ${formatCurrency(matched.deposit)}, **${matched.hostel_block}**). Status: **${matched.status === 'AVAILABLE' ? 'Available now for pickup' : matched.status}**. You can pay via UPI, Card, or Cash at Pickup.`,
          actions: [
            {
              label: `View ${hitTerm ? hitTerm[0].toUpperCase() + hitTerm.slice(1) : 'Item'}`,
              type: 'SEARCH_ITEM',
              payload: hitTerm || matched.title.split(' ')[0],
            },
            { label: 'Payment Options', type: 'ASK_PROMPT', payload: 'Online payment & UPI supported?' },
          ],
        };
      }
      break;
    }
  }

  // Smart conversational fallback — never say "I don't understand"
  return {
    text: `Good question, **${firstName}**! I'm your JECRC CampusVault helper — I know everything about **UPI/Card/Cash payments**, **100% refundable deposits**, **4-digit pickup OTPs**, **JECRC ID verification**, **Snowflake analytics**, and **RTU exam videos**. Try one of these:`,
    actions: [
      { label: 'Online payment supported?', type: 'ASK_PROMPT', payload: 'Online payment & UPI supported?' },
      { label: 'Mera order status kya hai?', type: 'ASK_PROMPT', payload: 'Mera order kahan tak pahuncha?' },
      { label: 'Deposit wapas milega?', type: 'ASK_PROMPT', payload: 'Deposit wapas milega?' },
    ],
  };
}

export async function askCampusBuddy(
  prompt: string,
  ctx: BuddyContext
): Promise<BuddyMessage> {
  const localResult = runLocalIntentMatch(prompt, ctx);

  // Try optional server-side Gemini endpoint with full live state & knowledge base
  try {
    const res = await fetch('/api/ai/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt,
        context: buildCompactContextString(ctx),
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { reply?: string; source?: string };
      if (data.reply) {
        return {
          id: `AI-${Date.now()}`,
          role: 'assistant',
          text: data.reply,
          actions: localResult.actions,
          source: 'gemini',
          created_at: new Date().toISOString(),
        };
      }
    }
  } catch {
    // Graceful demo fallback below
  }

  return {
    id: `AI-${Date.now()}`,
    role: 'assistant',
    text: localResult.text,
    actions: localResult.actions,
    source: 'local',
    created_at: new Date().toISOString(),
  };
}
