import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Loader2,
  Lock,
  MapPin,
  QrCode,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { PICKUP_LOCATIONS } from '../data/seedData';
import type {
  BookingRecord,
  CartItem,
  PaymentConfirmation,
  PaymentMethod,
} from '../types';
import { calculateDurationPrice } from '../utils/stateMachine';
import { formatCurrency, formatShortDate } from '../utils/validation';

interface Props {
  isOpen: boolean;
  items: CartItem[];
  initialPickupLocation?: string;
  initialPickupSlot?: string;
  onClose: () => void;
  onBackToCart: () => void;
  onPaymentConfirmed: (params: {
    pickup_location: string;
    pickup_slot: string;
    payment: PaymentConfirmation;
  }) => Promise<BookingRecord[]>;
  onViewOrders: () => void;
}

type PaymentTab = 'UPI' | 'Card' | 'Cash at Pickup';
type UpiMode = 'id' | 'qr';
type Step = 'select' | 'processing' | 'success';

function generateTxnId(method: PaymentMethod): string {
  const code = method === 'Card' ? 'CRD' : method === 'Cash at Pickup' ? 'COD' : 'UPI';
  const digits = Math.floor(100000 + Math.random() * 899999);
  return `CV-${code}-${digits}`;
}

function formatTimer(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function MockUpiQr({ amount }: { amount: number }) {
  // Deterministic 21x21 QR-like matrix with real corner finder patterns
  const modules = useMemo(() => {
    const size = 21;
    const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

    const drawFinder = (r0: number, c0: number) => {
      for (let r = 0; r < 7; r += 1) {
        for (let c = 0; c < 7; c += 1) {
          const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
          const isCore = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          grid[r0 + r][c0 + c] = isBorder || isCore;
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    let seed = (amount * 31 + 17) >>> 0;
    const nextBit = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return (seed >>> 29) & 1;
    };

    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        const inTopLeft = r < 8 && c < 8;
        const inTopRight = r < 8 && c >= size - 8;
        const inBottomLeft = r >= size - 8 && c < 8;
        const inCenterLogo = r >= 8 && r <= 12 && c >= 8 && c <= 12;
        if (inTopLeft || inTopRight || inBottomLeft || inCenterLogo) continue;
        if (r === 6 || c === 6) {
          grid[r][c] = (r + c) % 2 === 0;
        } else {
          grid[r][c] = nextBit() === 1;
        }
      }
    }
    return grid;
  }, [amount]);

  return (
    <div className="relative inline-flex items-center justify-center p-3 bg-white rounded-2xl border border-slate-200 shadow-xs">
      <svg
        width="148"
        height="148"
        viewBox="0 0 21 21"
        role="img"
        aria-label={`UPI QR code for ${formatCurrency(amount)}`}
        className="block"
      >
        <rect width="21" height="21" fill="#ffffff" />
        {modules.map((row, r) =>
          row.map((filled, c) =>
            filled ? (
              <rect
                key={`${r}-${c}`}
                x={c}
                y={r}
                width={0.94}
                height={0.94}
                rx={0.18}
                fill="#0f172a"
              />
            ) : null
          )
        )}
      </svg>
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white font-mono text-[10px] font-extrabold flex items-center justify-center ring-4 ring-white shadow-sm">
          CV
        </div>
      </div>
    </div>
  );
}

export function PaymentCheckoutModal({
  isOpen,
  items,
  initialPickupLocation,
  initialPickupSlot,
  onClose,
  onBackToCart,
  onPaymentConfirmed,
  onViewOrders,
}: Props) {
  const [step, setStep] = useState<Step>('select');
  const [method, setMethod] = useState<PaymentTab>('UPI');
  const [upiMode, setUpiMode] = useState<UpiMode>('id');
  const [upiId, setUpiId] = useState('');
  const [qrSecondsLeft, setQrSecondsLeft] = useState(299);

  // Local-only masked card inputs (never sent to backend or persisted)
  const [cardNumber, setCardNumber] = useState('');
  const [cardExpiry, setCardExpiry] = useState('');
  const [cardCvv, setCardCvv] = useState('');
  const [cardName, setCardName] = useState('');

  const [pickupLocation, setPickupLocation] = useState(
    initialPickupLocation || PICKUP_LOCATIONS[0]
  );
  const [pickupSlot, setPickupSlot] = useState(initialPickupSlot || 'Today, 6:00 PM');

  const [validationError, setValidationError] = useState<string | null>(null);
  const [processingStage, setProcessingStage] = useState(0);
  const [receipt, setReceipt] = useState<PaymentConfirmation | null>(null);
  const [createdOrders, setCreatedOrders] = useState<BookingRecord[]>([]);
  const [copiedTxn, setCopiedTxn] = useState(false);

  const timerRef = useRef<number | null>(null);
  const processTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPickupLocation(initialPickupLocation || PICKUP_LOCATIONS[0]);
      setPickupSlot(initialPickupSlot || 'Today, 6:00 PM');
      setValidationError(null);
      if (step === 'success') {
        setStep('select');
      }
      setQrSecondsLeft(299);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialPickupLocation, initialPickupSlot]);

  useEffect(() => {
    if (!isOpen || step !== 'select' || method !== 'UPI' || upiMode !== 'qr') {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    timerRef.current = window.setInterval(() => {
      setQrSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [isOpen, step, method, upiMode]);

  useEffect(() => {
    return () => {
      if (processTimeoutRef.current) window.clearTimeout(processTimeoutRef.current);
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, []);

  if (!isOpen) return null;

  const rentSubtotal = items.reduce(
    (sum, item) => sum + calculateDurationPrice(item.listing.price, item.duration),
    0
  );
  const depositTotal = items.reduce((sum, item) => sum + item.listing.deposit, 0);
  const grandTotal = rentSubtotal + depositTotal;

  const validatePaymentForm = (): boolean => {
    if (items.length === 0) {
      setValidationError('No items selected for checkout.');
      return false;
    }
    if (method === 'UPI' && upiMode === 'id') {
      const cleanUpi = upiId.trim();
      if (!/^[\w.-]{2,}@[a-zA-Z]{2,}$/.test(cleanUpi)) {
        setValidationError('Enter a valid UPI ID (for example: name@okaxis or student@ybl).');
        return false;
      }
    }
    if (method === 'UPI' && upiMode === 'qr' && qrSecondsLeft === 0) {
      setValidationError('QR code expired. Tap Refresh QR to generate a fresh code.');
      return false;
    }
    if (method === 'Card') {
      const digits = cardNumber.replace(/\D/g, '');
      if (digits.length !== 16) {
        setValidationError('Enter a valid 16-digit Debit or Credit card number.');
        return false;
      }
      const expMatch = cardExpiry.match(/^(\d{2})\/(\d{2})$/);
      if (!expMatch) {
        setValidationError('Enter card expiry in MM/YY format.');
        return false;
      }
      const mm = Number(expMatch[1]);
      if (mm < 1 || mm > 12) {
        setValidationError('Expiry month must be between 01 and 12.');
        return false;
      }
      if (!/^\d{3,4}$/.test(cardCvv.trim())) {
        setValidationError('Enter a valid 3 or 4 digit CVV.');
        return false;
      }
      if (cardName.trim().length < 2) {
        setValidationError('Enter the cardholder name.');
        return false;
      }
    }
    setValidationError(null);
    return true;
  };

  const handlePayNow = async () => {
    if (!validatePaymentForm()) return;

    setStep('processing');
    setProcessingStage(0);

    const stageTimer1 = window.setTimeout(() => setProcessingStage(1), 700);
    const stageTimer2 = window.setTimeout(() => setProcessingStage(2), 1400);

    processTimeoutRef.current = window.setTimeout(async () => {
      window.clearTimeout(stageTimer1);
      window.clearTimeout(stageTimer2);

      const confirmation: PaymentConfirmation = {
        payment_method: method,
        payment_status: method === 'Cash at Pickup' ? 'COD_PENDING' : 'PAID',
        transaction_id: generateTxnId(method),
        paid_amount: grandTotal,
        paid_at: new Date().toISOString(),
      };

      try {
        const orders = await onPaymentConfirmed({
          pickup_location: pickupLocation,
          pickup_slot: pickupSlot.trim() || 'Today, 6:00 PM',
          payment: confirmation,
        });
        // Clear sensitive local inputs right after completion
        setCardNumber('');
        setCardExpiry('');
        setCardCvv('');
        setCardName('');
        setUpiId('');
        setReceipt(confirmation);
        setCreatedOrders(orders);
        setStep('success');
      } catch (err) {
        setStep('select');
        setValidationError(
          err instanceof Error ? err.message : 'Unable to confirm booking. Please retry.'
        );
      }
    }, 2050);
  };

  const handleClose = () => {
    if (step === 'processing') return;
    setValidationError(null);
    setReceipt(null);
    setCreatedOrders([]);
    setStep('select');
    onClose();
  };

  const handleCopyTxn = async () => {
    if (!receipt?.transaction_id) return;
    try {
      await navigator.clipboard.writeText(receipt.transaction_id);
      setCopiedTxn(true);
      window.setTimeout(() => setCopiedTxn(false), 1800);
    } catch {
      // Clipboard blocked in restricted iframe
    }
  };

  const formatCardInput = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 16);
    return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
  };

  const formatExpiryInput = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 4);
    if (digits.length >= 3) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
    return digits;
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-end md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Pay and Confirm Order"
    >
      <div
        className="fixed inset-0"
        onClick={handleClose}
        aria-hidden="true"
      />

      <div className="relative w-full md:max-w-xl bg-white rounded-t-3xl md:rounded-3xl max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl pb-[env(safe-area-inset-bottom)]">
        {/* Mobile grab handle */}
        <div className="pt-2.5 pb-1 flex justify-center md:hidden shrink-0">
          <span className="w-10 h-1 rounded-full bg-slate-200" />
        </div>

        {/* Header */}
        <div className="px-5 sm:px-6 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {step === 'select' && (
              <button
                type="button"
                onClick={onBackToCart}
                className="p-1.5 -ml-1.5 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 shrink-0"
                aria-label="Back to cart"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-slate-900 truncate flex items-center gap-1.5">
                <Lock className="w-4 h-4 text-emerald-600 shrink-0" />
                {step === 'select'
                  ? 'Pay & Confirm Order'
                  : step === 'processing'
                    ? 'Processing Payment'
                    : receipt?.payment_status === 'COD_PENDING'
                      ? 'Order Confirmed (COD)'
                      : 'Payment Successful!'}
              </h2>
              <p className="text-[11px] text-slate-500 truncate">
                {step === 'select'
                  ? `JECRC CampusVault Secure Demo Checkout · ${items.length} item${items.length === 1 ? '' : 's'}`
                  : step === 'processing'
                    ? 'Do not close this screen while bank confirms'
                    : 'Booking logged to Snowflake BOOKINGS table'}
              </p>
            </div>
          </div>

          {step !== 'processing' && (
            <button
              type="button"
              onClick={handleClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center"
              aria-label="Close payment modal"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* STEP 1: Select Method & Confirm */}
        {step === 'select' && (
          <>
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
              {/* Itemized Breakdown Card */}
              <section className="rounded-2xl bg-slate-50 border border-slate-200/80 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900">Order Summary</span>
                  <span className="text-[11px] font-mono font-semibold text-indigo-700">
                    {items.length} item{items.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="space-y-2 border-b border-slate-200/80 pb-2.5">
                  {items.map((item) => {
                    const rent = calculateDurationPrice(item.listing.price, item.duration);
                    return (
                      <div key={item.listing.id} className="flex items-start justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-800 truncate">
                            {item.listing.title}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {item.duration} · Deposit {formatCurrency(item.listing.deposit)}
                          </p>
                        </div>
                        <span className="font-mono font-semibold text-slate-900 shrink-0">
                          {formatCurrency(rent)}
                        </span>
                      </div>
                    );
                  })}
                </div>

                <div className="space-y-1 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Rental Fee Subtotal</span>
                    <span className="font-mono tabular-nums">{formatCurrency(rentSubtotal)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Refundable Security Deposit</span>
                    <span className="font-mono tabular-nums">{formatCurrency(depositTotal)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-extrabold text-slate-900 pt-2 border-t border-slate-200">
                    <span>Total Payable Amount</span>
                    <span className="font-mono tabular-nums text-indigo-700">
                      {formatCurrency(grandTotal)}
                    </span>
                  </div>
                </div>
              </section>

              {/* Pickup Confirmation */}
              <section className="space-y-2">
                <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-indigo-600" />
                  Confirm Pickup Location & Time
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    aria-label="Pickup location"
                    value={pickupLocation}
                    onChange={(e) => setPickupLocation(e.target.value)}
                    className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  >
                    {PICKUP_LOCATIONS.map((loc) => (
                      <option key={loc} value={loc}>
                        {loc}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    aria-label="Pickup time slot"
                    value={pickupSlot}
                    onChange={(e) => setPickupSlot(e.target.value)}
                    placeholder="Today, 6:00 PM"
                    className="h-11 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                  />
                </div>
              </section>

              {/* Payment Method Tabs */}
              <section className="space-y-3">
                <p className="text-xs font-bold text-slate-800">Choose Payment Method</p>

                <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Payment method">
                  {[
                    { id: 'UPI' as const, label: 'UPI App', sub: 'GPay / PhonePe', icon: Smartphone },
                    { id: 'Card' as const, label: 'Card', sub: 'Debit / Credit', icon: CreditCard },
                    { id: 'Cash at Pickup' as const, label: 'Cash', sub: 'At Handover', icon: Banknote },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = method === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          setMethod(tab.id);
                          setValidationError(null);
                        }}
                        className={`p-2.5 sm:p-3 rounded-2xl border text-left transition-colors min-h-[64px] flex flex-col justify-between ${
                          active
                            ? 'bg-indigo-50 border-indigo-600 ring-2 ring-indigo-500/15'
                            : 'bg-white border-slate-200 hover:border-slate-300'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 ${active ? 'text-indigo-600' : 'text-slate-500'}`}
                        />
                        <div className="min-w-0 mt-1.5">
                          <p className={`text-xs font-bold truncate ${active ? 'text-indigo-900' : 'text-slate-800'}`}>
                            {tab.label}
                          </p>
                          <p className="text-[10px] text-slate-500 truncate">{tab.sub}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Method 1: UPI App */}
                {method === 'UPI' && (
                  <div className="rounded-2xl border border-slate-200 p-4 space-y-3.5 bg-white">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="inline-flex p-0.5 bg-slate-100 rounded-xl">
                        <button
                          type="button"
                          onClick={() => {
                            setUpiMode('id');
                            setValidationError(null);
                          }}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                            upiMode === 'id'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-500'
                          }`}
                        >
                          Enter UPI ID
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setUpiMode('qr');
                            setValidationError(null);
                            setQrSecondsLeft(299);
                          }}
                          className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                            upiMode === 'qr'
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-500'
                          }`}
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          Scan QR Code
                        </button>
                      </div>
                      <span className="text-[10px] font-semibold text-slate-500">
                        GPay · PhonePe · Paytm
                      </span>
                    </div>

                    {upiMode === 'id' ? (
                      <div className="space-y-2.5">
                        <label htmlFor="upi-id-input" className="block text-xs font-semibold text-slate-700">
                          Your UPI ID
                        </label>
                        <input
                          id="upi-id-input"
                          type="text"
                          value={upiId}
                          onChange={(e) => {
                            setUpiId(e.target.value);
                            setValidationError(null);
                          }}
                          placeholder="name@okaxis"
                          autoComplete="off"
                          className="w-full h-11 rounded-xl border border-slate-200 px-3.5 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        />
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] text-slate-400 mr-1">Quick fill:</span>
                          {['@okaxis', '@ybl', '@paytm'].map((handle) => (
                            <button
                              key={handle}
                              type="button"
                              onClick={() => {
                                const prefix = (upiId.split('@')[0] || 'aarav.jecrc').replace(/[^\w.-]/g, '');
                                setUpiId(`${prefix}${handle}`);
                                setValidationError(null);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-[11px] font-mono font-medium text-slate-600 transition-colors"
                            >
                              {handle}
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-col sm:flex-row items-center gap-4 bg-slate-50 border border-slate-200/80 rounded-2xl p-4">
                        <MockUpiQr amount={grandTotal} />
                        <div className="text-center sm:text-left space-y-1.5 min-w-0">
                          <p className="text-xs font-bold text-slate-900">
                            Scan with GPay, PhonePe or Paytm
                          </p>
                          <p className="text-[11px] text-slate-600">
                            Merchant: <strong>JECRC CampusVault</strong>
                          </p>
                          <p className="text-sm font-mono font-extrabold text-indigo-700">
                            Pay {formatCurrency(grandTotal)}
                          </p>
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-[11px] font-mono font-semibold">
                            <Clock className="w-3 h-3" />
                            {qrSecondsLeft > 0
                              ? `Expires in ${formatTimer(qrSecondsLeft)}`
                              : 'QR Expired'}
                          </div>
                          {qrSecondsLeft === 0 && (
                            <button
                              type="button"
                              onClick={() => setQrSecondsLeft(299)}
                              className="block text-[11px] font-semibold text-indigo-600 underline mx-auto sm:mx-0"
                            >
                              Refresh QR
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Method 2: Debit / Credit Card */}
                {method === 'Card' && (
                  <div className="rounded-2xl border border-slate-200 p-4 space-y-3 bg-white">
                    <div>
                      <label htmlFor="card-number" className="block text-xs font-semibold text-slate-700 mb-1">
                        Card Number
                      </label>
                      <input
                        id="card-number"
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        value={cardNumber}
                        onChange={(e) => {
                          setCardNumber(formatCardInput(e.target.value));
                          setValidationError(null);
                        }}
                        placeholder="4532 XXXX XXXX 8812"
                        className="w-full h-11 rounded-xl border border-slate-200 px-3.5 text-sm font-mono tracking-wider text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label htmlFor="card-expiry" className="block text-xs font-semibold text-slate-700 mb-1">
                          Expiry (MM/YY)
                        </label>
                        <input
                          id="card-expiry"
                          type="text"
                          inputMode="numeric"
                          autoComplete="off"
                          maxLength={5}
                          value={cardExpiry}
                          onChange={(e) => {
                            setCardExpiry(formatExpiryInput(e.target.value));
                            setValidationError(null);
                          }}
                          placeholder="08/28"
                          className="w-full h-11 rounded-xl border border-slate-200 px-3.5 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label htmlFor="card-cvv" className="block text-xs font-semibold text-slate-700 mb-1">
                          CVV
                        </label>
                        <input
                          id="card-cvv"
                          type="password"
                          inputMode="numeric"
                          autoComplete="off"
                          maxLength={4}
                          value={cardCvv}
                          onChange={(e) => {
                            setCardCvv(e.target.value.replace(/\D/g, '').slice(0, 4));
                            setValidationError(null);
                          }}
                          placeholder="•••"
                          className="w-full h-11 rounded-xl border border-slate-200 px-3.5 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="card-name" className="block text-xs font-semibold text-slate-700 mb-1">
                        Name on Card
                      </label>
                      <input
                        id="card-name"
                        type="text"
                        autoComplete="off"
                        value={cardName}
                        onChange={(e) => {
                          setCardName(e.target.value);
                          setValidationError(null);
                        }}
                        placeholder="AARAV SHARMA"
                        className="w-full h-11 rounded-xl border border-slate-200 px-3.5 text-sm uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                      />
                    </div>

                    <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      Simulated demo payment — card details are never stored or transmitted.
                    </p>
                  </div>
                )}

                {/* Method 3: Cash at Pickup */}
                {method === 'Cash at Pickup' && (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-2.5">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-amber-300 text-xs font-bold text-amber-900">
                      <Banknote className="w-4 h-4 text-amber-600" />
                      Pay {formatCurrency(grandTotal)} directly to Owner at handover
                    </span>
                    <p className="text-xs text-amber-900/90 leading-relaxed">
                      Inspect the item at <strong>{pickupLocation}</strong> before handing over cash and sharing your 4-digit pickup OTP. Your refundable deposit ({formatCurrency(depositTotal)}) is returned by the owner when you hand the item back.
                    </p>
                  </div>
                )}

                {validationError && (
                  <p className="text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                    {validationError}
                  </p>
                )}
              </section>
            </div>

            {/* Footer Primary CTA */}
            <div className="border-t border-slate-200 bg-slate-50 px-5 py-4 flex flex-col gap-2 shrink-0">
              <button
                type="button"
                onClick={handlePayNow}
                className="w-full min-h-[50px] rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-extrabold shadow-md shadow-indigo-600/20 inline-flex items-center justify-center gap-2 transition-colors active:scale-[0.99]"
              >
                {method === 'Cash at Pickup' ? (
                  <>Confirm Cash on Pickup ({formatCurrency(grandTotal)})</>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    Pay {formatCurrency(grandTotal)} Now
                  </>
                )}
              </button>
              <p className="text-[11px] text-slate-400 text-center">
                Order is created in Snowflake only after payment confirmation.
              </p>
            </div>
          </>
        )}

        {/* STEP 2: 2-Second Simulated Gateway Processing */}
        {step === 'processing' && (
          <div className="p-8 sm:p-12 flex flex-col items-center justify-center text-center space-y-5 min-h-[340px]">
            <div className="relative w-16 h-16 flex items-center justify-center">
              <Loader2 className="w-16 h-16 text-indigo-600 animate-spin" />
              <Lock className="w-6 h-6 text-slate-900 absolute" />
            </div>
            <div>
              <h3 className="text-lg font-extrabold text-slate-900">
                {method === 'Cash at Pickup'
                  ? 'Confirming Cash on Pickup Order...'
                  : 'Processing Payment with Bank...'}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                {formatCurrency(grandTotal)} via {method}
              </p>
            </div>
            <div className="w-full max-w-xs space-y-2 text-left bg-slate-50 rounded-2xl p-4 border border-slate-200/80 text-xs">
              {[
                'Validating order & pickup slot',
                method === 'Cash at Pickup'
                  ? 'Reserving item with Owner'
                  : 'Authorizing transaction with bank',
                'Logging confirmed booking to Snowflake',
              ].map((label, idx) => (
                <div
                  key={label}
                  className={`flex items-center gap-2 transition-colors ${
                    processingStage >= idx ? 'text-slate-900 font-semibold' : 'text-slate-400'
                  }`}
                >
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 ${
                      processingStage > idx
                        ? 'text-emerald-500'
                        : processingStage === idx
                          ? 'text-indigo-500'
                          : 'text-slate-300'
                    }`}
                  />
                  <span>{label}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* STEP 3: Payment Successful Receipt */}
        {step === 'success' && receipt && (
          <div className="flex-1 overflow-y-auto p-5 sm:p-8 flex flex-col items-center text-center space-y-5">
            <div
              className={`w-16 h-16 rounded-full flex items-center justify-center ${
                receipt.payment_status === 'COD_PENDING'
                  ? 'bg-amber-100 text-amber-600'
                  : 'bg-emerald-100 text-emerald-600'
              }`}
            >
              <CheckCircle2 className="w-9 h-9" />
            </div>

            <div>
              <h3 className="text-xl font-extrabold text-slate-900">
                {receipt.payment_status === 'COD_PENDING'
                  ? 'Order Placed — Cash at Pickup'
                  : 'Payment Successful!'}
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 mt-1 max-w-sm">
                {receipt.payment_status === 'COD_PENDING'
                  ? `Pay ${formatCurrency(receipt.paid_amount)} directly to the owner after inspecting your item.`
                  : `Your payment of ${formatCurrency(receipt.paid_amount)} is confirmed. Owners have been alerted!`}
              </p>
            </div>

            {/* Transaction Receipt */}
            <div className="w-full rounded-2xl bg-slate-50 border border-slate-200 p-4 text-left space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/80">
                <span className="text-slate-500 font-medium">Transaction ID</span>
                <button
                  type="button"
                  onClick={handleCopyTxn}
                  className="inline-flex items-center gap-1.5 font-mono font-bold text-slate-900 bg-white border border-slate-200 px-2.5 py-1 rounded-lg hover:border-indigo-400"
                >
                  <span>{receipt.transaction_id}</span>
                  {copiedTxn ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                  )}
                </button>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Payment Method</span>
                <span className="font-semibold text-slate-900">{receipt.payment_method}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">
                  {receipt.payment_status === 'COD_PENDING' ? 'Amount Due at Pickup' : 'Amount Paid'}
                </span>
                <span
                  className={`font-mono font-bold ${
                    receipt.payment_status === 'COD_PENDING'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {formatCurrency(receipt.paid_amount)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Timestamp</span>
                <span className="font-mono text-slate-700">
                  {formatShortDate(receipt.paid_at)}
                </span>
              </div>
              {createdOrders.length > 0 && (
                <div className="pt-2 border-t border-slate-200/80 space-y-1.5">
                  <p className="text-[11px] font-semibold text-slate-500">Created Orders</p>
                  {createdOrders.map((ord) => (
                    <div key={ord.id} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono font-bold text-slate-800">{ord.id}</span>
                      <span className="text-slate-600 truncate">
                        {ord.pickup_location} · {ord.duration_label}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                handleClose();
                onViewOrders();
              }}
              className="w-full min-h-[48px] rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition-colors"
            >
              Track Live Order
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
