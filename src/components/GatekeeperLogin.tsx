import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Camera,
  CheckCircle2,
  CreditCard,
  Loader2,
  ScanLine,
  ShieldCheck,
  Terminal,
  Upload,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { DEMO_BORROWER_ROLL, DEMO_OWNER_ROLL } from '../data/seedData';
import { snowflakeService } from '../services/snowflakeService';
import type { BranchCode, OcrParseResult, UserRecord } from '../types';
import {
  generateDemoIdCardImage,
  getBatchInfoFromRoll,
  inferBranchFromRoll,
  inferSemFromRoll,
  isValidJecrcRoll,
  normalizeRollNumber,
  parseIdCardText,
  scanIdCardWithOcr,
} from '../utils/ocrParser';

interface Props {
  onAuthenticated: (user: UserRecord) => void;
  onOpenConsole: () => void;
}

const BRANCH_OPTIONS: BranchCode[] = ['CSE', 'IT', 'ECE', 'ME', 'CE', 'AI-DS'];
const FORMAT_ERROR_MSG = 'Invalid format. Use 2-digit year + JE + 4 digits (e.g., 24JE1041).';

export function GatekeeperLogin({ onAuthenticated, onOpenConsole }: Props) {
  const [authTab, setAuthTab] = useState<'signin' | 'signup'>('signin');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const scanIntervalRef = useRef<number | null>(null);

  const scanRunIdRef = useRef(0);

  // Sign In state
  const [signInRoll, setSignInRoll] = useState('');
  const [signInErr, setSignInErr] = useState<string | null>(null);

  // Verify New Student state
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [scanStage, setScanStage] = useState('Scanning ID Card OCR...');
  const [ocrResult, setOcrResult] = useState<OcrParseResult | null>(null);
  const [newRoll, setNewRoll] = useState('');
  const [newName, setNewName] = useState('');
  const [newBranch, setNewBranch] = useState<BranchCode>('CSE');
  const [newSem, setNewSem] = useState<number>(5);
  const [duplicateUser, setDuplicateUser] = useState<UserRecord | null>(null);
  const [signUpErr, setSignUpErr] = useState<string | null>(null);
  const [manualConfirmed, setManualConfirmed] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const stopCameraStream = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    if (cameraOpen && videoRef.current && mediaStreamRef.current) {
      videoRef.current.srcObject = mediaStreamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, [cameraOpen]);

  useEffect(() => {
    return () => {
      if (scanIntervalRef.current) window.clearInterval(scanIntervalRef.current);
      stopCameraStream();
    };
  }, []);

  const signInBatch = useMemo(() => getBatchInfoFromRoll(signInRoll), [signInRoll]);
  const signUpNormalizedRoll = normalizeRollNumber(newRoll);
  const signUpBatch = useMemo(() => getBatchInfoFromRoll(newRoll), [newRoll]);

  const cardStatus = useMemo<'empty' | 'scanning' | 'verified' | 'mismatch' | 'unreadable'>(() => {
    if (!previewUrl) return 'empty';
    if (scanning) return 'scanning';
    if (!ocrResult || !ocrResult.valid || !ocrResult.rollNo) return 'unreadable';
    if (signUpNormalizedRoll && ocrResult.rollNo !== signUpNormalizedRoll) return 'mismatch';
    return 'verified';
  }, [previewUrl, scanning, ocrResult, signUpNormalizedRoll]);

  const canSubmitSignUp =
    !submitting &&
    !scanning &&
    Boolean(previewUrl) &&
    (cardStatus === 'verified' || (cardStatus === 'unreadable' && manualConfirmed)) &&
    isValidJecrcRoll(signUpNormalizedRoll) &&
    newName.trim().length >= 2;

  const runAnimatedOcrScan = (rawOcrText: string, autoFillFields: boolean) => {
    if (scanIntervalRef.current) window.clearInterval(scanIntervalRef.current);
    setScanning(true);
    setScanProgress(12);
    setOcrResult(null);
    setSignUpErr(null);

    let progress = 12;
    scanIntervalRef.current = window.setInterval(() => {
      progress = Math.min(100, progress + 22);
      setScanProgress(progress);

      if (progress >= 100) {
        if (scanIntervalRef.current) {
          window.clearInterval(scanIntervalRef.current);
          scanIntervalRef.current = null;
        }
        const parsed = parseIdCardText(rawOcrText);
        setOcrResult(parsed);
        setScanning(false);

        if (autoFillFields && parsed.valid && parsed.rollNo) {
          setNewRoll(parsed.rollNo);
          setNewBranch(parsed.branch);
          setNewSem(parsed.sem);
          if (parsed.studentName) setNewName(parsed.studentName);
        }
      }
    }, 240);
  };

  const handleSwitchToSignInWithRoll = (roll: string) => {
    setSignInRoll(normalizeRollNumber(roll));
    setAuthTab('signin');
    setSignUpErr(null);
    setDuplicateUser(null);
    setSignInErr(null);
  };

  const handleDemoLogin = async (rollNo: string) => {
    setSubmitting(true);
    setSignInErr(null);
    try {
      const user = await snowflakeService.checkUserByRollNo(rollNo);
      if (user) {
        onAuthenticated(user);
      } else {
        setSignInErr('Demo user not found. Reset seed data from the SQL Console.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignInSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const norm = normalizeRollNumber(signInRoll);
    setSignInErr(null);

    if (!norm || !isValidJecrcRoll(norm)) {
      setSignInErr(FORMAT_ERROR_MSG);
      return;
    }

    setSubmitting(true);
    try {
      const existing = await snowflakeService.checkUserByRollNo(norm);
      if (!existing) {
        setSignInErr(
          `No verified account found for ${norm}. Switch to "Verify New Student" to upload your ID card.`
        );
        return;
      }
      onAuthenticated(existing);
    } finally {
      setSubmitting(false);
    }
  };

  const processIdCardFile = async (file: File) => {
    if (scanIntervalRef.current) {
      window.clearInterval(scanIntervalRef.current);
      scanIntervalRef.current = null;
    }

    const runId = scanRunIdRef.current + 1;
    scanRunIdRef.current = runId;
    const hadValidTypedRoll = isValidJecrcRoll(normalizeRollNumber(newRoll));

    setSignUpErr(null);
    setCameraError(null);
    setDuplicateUser(null);
    setManualConfirmed(false);
    setOcrResult(null);
    setScanning(true);
    setScanProgress(6);
    setScanStage('Enhancing card contrast...');

    // Show immediate preview while offscreen Canvas + Tesseract multi-pass OCR runs
    const immediatePreviewUrl = URL.createObjectURL(file);
    setPreviewUrl(immediatePreviewUrl);

    try {
      const result = await scanIdCardWithOcr(file, (progress, stage) => {
        if (scanRunIdRef.current !== runId) return;
        setScanProgress(progress);
        setScanStage(stage);
      });

      if (scanRunIdRef.current !== runId) return;

      setPreviewUrl(result.previewDataUrl);
      setOcrResult(result.parsed);
      setScanning(false);

      // Auto-fill detected fields (Student ID like 26JE0351, Name, Branch, Batch/Sem)
      if (result.parsed.rollNo && !hadValidTypedRoll) {
        setNewRoll(result.parsed.rollNo);
        setNewBranch(result.parsed.branch);
        setNewSem(result.parsed.sem);
      } else if (result.parsed.rollNo && result.parsed.valid) {
        setNewBranch(result.parsed.branch);
        setNewSem(result.parsed.sem);
      }
      if (
        result.parsed.studentName &&
        !newName.trim() &&
        !/father|f\s*\/\s*o|s\s*\/\s*o|d\s*\/\s*o|guardian/i.test(result.parsed.studentName)
      ) {
        setNewName(result.parsed.studentName);
      }
    } catch {
      if (scanRunIdRef.current !== runId) return;
      setScanning(false);
      setSignUpErr('Could not read image file. Please upload a clearer PNG/JPG JECRC ID card.');
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(immediatePreviewUrl), 1000);
      // Allow re-uploading or re-capturing the same image
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (cameraInputRef.current) cameraInputRef.current.value = '';
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processIdCardFile(file);
  };

  const handleCloseCamera = () => {
    stopCameraStream();
    setCameraOpen(false);
  };

  const handleOpenCamera = async () => {
    setCameraError(null);
    setSignUpErr(null);

    const isMobileDevice =
      typeof navigator !== 'undefined' &&
      /Mobi|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

    if (isMobileDevice) {
      cameraInputRef.current?.click();
      return;
    }

    if (
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === 'function'
    ) {
      try {
        stopCameraStream();
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        mediaStreamRef.current = stream;
        setCameraOpen(true);
        return;
      } catch {
        setCameraError('Camera access unavailable — using file capture fallback.');
        cameraInputRef.current?.click();
        return;
      }
    }

    cameraInputRef.current?.click();
  };

  const handleSnapCameraPhoto = () => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    handleCloseCamera();

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setSignUpErr('Unable to capture photo. Please try uploading an image file.');
          return;
        }
        const capturedFile = new File([blob], `jecrc-id-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        void processIdCardFile(capturedFile);
      },
      'image/jpeg',
      0.92
    );
  };

  const handleLoadDemoCard = () => {
    scanRunIdRef.current += 1;
    const demoRoll = '25JE1092';
    const demo = generateDemoIdCardImage({
      name: 'Kabir Rathore',
      rollNo: demoRoll,
      branch: 'CSE',
      sem: inferSemFromRoll(demoRoll),
    });
    setPreviewUrl(demo.dataUrl);
    setDuplicateUser(null);
    setSignUpErr(null);
    setManualConfirmed(false);
    setScanStage('Scanning ID Card OCR...');
    runAnimatedOcrScan(demo.ocrText, true);
  };

  const handleSignUpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSignUpErr(null);
    setDuplicateUser(null);

    if (!previewUrl) {
      setSignUpErr('Uploading your JECRC ID Card image is mandatory before verification.');
      return;
    }

    if (scanning) {
      setSignUpErr('Please wait for the ID card scan to finish.');
      return;
    }

    if (!isValidJecrcRoll(signUpNormalizedRoll)) {
      setSignUpErr(FORMAT_ERROR_MSG);
      return;
    }

    if (cardStatus === 'mismatch' && ocrResult?.rollNo) {
      setSignUpErr(
        `Student ID mismatch: ID card reads ${ocrResult.rollNo}, but you entered ${signUpNormalizedRoll}.`
      );
      return;
    }

    if (cardStatus === 'unreadable' && !manualConfirmed) {
      setSignUpErr(
        'OCR confidence is low on this photo. Confirm your Student ID matches the uploaded card or upload a clearer photo.'
      );
      return;
    }

    const finalName = (newName || ocrResult?.studentName || '').trim();
    if (finalName.length < 2) {
      setSignUpErr('Please enter your full name as printed on your ID card.');
      return;
    }

    setSubmitting(true);
    try {
      const existing = await snowflakeService.checkUserByRollNo(signUpNormalizedRoll);
      if (existing) {
        setDuplicateUser(existing);
        setSignUpErr('This ID is already registered — switching you to Sign In');
        return;
      }

      const created = await snowflakeService.registerVerifiedUser({
        roll_no: signUpNormalizedRoll,
        name: finalName,
        branch: newBranch || inferBranchFromRoll(signUpNormalizedRoll),
        sem: newSem || inferSemFromRoll(signUpNormalizedRoll),
      });
      onAuthenticated(created);
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('DUPLICATE_ROLL::')) {
        const roll = err.message.split('::')[1];
        const existing = await snowflakeService.checkUserByRollNo(roll);
        setDuplicateUser(existing);
        setSignUpErr('This ID is already registered — switching you to Sign In');
      } else {
        setSignUpErr(err instanceof Error ? err.message : 'Verification failed.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-gradient-to-br from-slate-100 via-indigo-50/50 to-slate-100 flex flex-col overflow-x-hidden">
      {/* Minimal top strip */}
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 sm:py-5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-slate-900 to-indigo-600 text-white flex items-center justify-center font-bold text-sm font-mono shadow-sm shrink-0">
            CV
          </div>
          <span className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 truncate">
            JECRC <span className="text-indigo-600">CampusVault</span>
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenConsole}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-indigo-600 px-3 sm:px-3.5 py-2 min-h-[40px] rounded-xl border border-slate-200 bg-white shadow-xs transition-colors shrink-0"
        >
          <Terminal className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">SQL Console</span>
          <span className="sm:hidden">SQL</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-3.5 sm:px-6 py-4 sm:py-8">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 bg-white rounded-3xl border border-slate-200/80 shadow-xl overflow-hidden">
          {/* Left Panel: Clean midnight slate branding (NO building photo) */}
          <div className="lg:col-span-5 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950 text-white p-6 sm:p-8 lg:p-10 flex flex-col justify-between">
            <div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-emerald-300 text-xs font-semibold mb-4 sm:mb-5">
                <ShieldCheck className="w-3.5 h-3.5" />
                Strict JECRC ID Gatekeeper
              </div>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-extrabold tracking-tight leading-tight mb-3 sm:mb-4">
                Rent lab coats, blazers & drafters across hostels in minutes.
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed mb-5 sm:mb-8">
                Exclusive peer-to-peer marketplace for verified JECRC students (<span className="font-mono text-indigo-200">YYJE####</span> ID required) plus RTU exam rescue.
              </p>

              <div className="space-y-3 text-xs text-slate-300">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>Mandatory ID card scan cross-matched against your Student ID</span>
                </div>
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>UPI / Card / Cash checkout with 4-digit handover OTP</span>
                </div>
              </div>
            </div>

            {/* Two One-Click Demo Login Buttons */}
            <div className="pt-6 mt-6 sm:pt-8 sm:mt-8 border-t border-white/10 space-y-2.5">
              <p className="text-xs font-semibold text-indigo-200 mb-1">
                One-Click Hackathon Demo Access
              </p>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDemoLogin(DEMO_BORROWER_ROLL)}
                className="w-full min-h-[44px] py-2.5 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-between gap-2 transition-colors shadow-sm"
              >
                <span className="truncate">Demo Borrower: Aarav</span>
                <span className="font-mono text-indigo-100 shrink-0">{DEMO_BORROWER_ROLL}</span>
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleDemoLogin(DEMO_OWNER_ROLL)}
                className="w-full min-h-[44px] py-2.5 px-3.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold flex items-center justify-between gap-2 border border-white/15 transition-colors"
              >
                <span className="truncate">Demo Owner: Diya</span>
                <span className="font-mono text-slate-200 shrink-0">{DEMO_OWNER_ROLL}</span>
              </button>
            </div>
          </div>

          {/* Right Panel: Sign In / Verify New Student tabs */}
          <div className="lg:col-span-7 p-5 sm:p-8 lg:p-10 min-w-0">
            <div
              className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-2xl mb-6"
              role="tablist"
            >
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'signin'}
                onClick={() => {
                  setAuthTab('signin');
                  setSignInErr(null);
                  setSignUpErr(null);
                  setManualConfirmed(false);
                }}
                className={`min-h-[44px] py-2 px-2.5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  authTab === 'signin'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserCheck className="w-4 h-4 shrink-0" />
                <span className="truncate">Sign In</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authTab === 'signup'}
                onClick={() => {
                  setAuthTab('signup');
                  setSignInErr(null);
                  setSignUpErr(null);
                  setManualConfirmed(false);
                }}
                className={`min-h-[44px] py-2 px-2.5 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  authTab === 'signup'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <UserPlus className="w-4 h-4 shrink-0" />
                <span className="truncate">Verify New Student</span>
              </button>
            </div>

            {authTab === 'signin' ? (
              <form onSubmit={handleSignInSubmit} className="space-y-5">
                <div>
                  <h2 className="text-xl font-bold text-slate-900">Welcome back</h2>
                  <p className="text-xs sm:text-sm text-slate-500 mt-1">
                    Enter your registered JECRC Student ID (<span className="font-mono">YYJE####</span>) to continue.
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="signin-roll"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    JECRC Student ID
                  </label>
                  <input
                    id="signin-roll"
                    type="text"
                    value={signInRoll}
                    onChange={(e) => {
                      const cleaned = e.target.value.replace(/\s+/g, '').toUpperCase();
                      setSignInRoll(cleaned);
                      setSignInErr(null);
                    }}
                    placeholder="e.g. 24JE1041"
                    className="w-full min-h-[48px] rounded-xl border border-slate-200 bg-slate-50/70 focus:bg-white px-4 py-3 text-sm font-mono uppercase tracking-wider text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                  />
                  {signInRoll.length > 0 && signInBatch ? (
                    <p className="text-xs font-semibold text-emerald-700 mt-1.5 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Valid JECRC ID — {signInBatch.label}</span>
                    </p>
                  ) : signInRoll.length > 0 && !isValidJecrcRoll(signInRoll) ? (
                    <p className="text-[11px] font-medium text-rose-600 mt-1.5">
                      {FORMAT_ERROR_MSG}
                    </p>
                  ) : (
                    <p className="text-[11px] text-slate-500 mt-1.5">
                      Paste friendly · Auto-trimmed & uppercase · Format: YYJE####
                    </p>
                  )}
                </div>

                {signInErr && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <span className="break-words">{signInErr}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-slate-900 hover:bg-indigo-600 disabled:bg-slate-400 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                  {submitting ? 'Signing In...' : 'Sign In to CampusVault'}
                  {!submitting && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>
            ) : (
              <form onSubmit={handleSignUpSubmit} className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                      Verify New Student
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      ID Card image upload is <strong className="text-slate-700">mandatory</strong> and cross-matched with your Student ID.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleLoadDemoCard}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors shrink-0"
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    Load Demo Card
                  </button>
                </div>

                {/* Mandatory ID Card Upload & Animated OCR Scanner */}
                <div className="space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    JECRC ID Card Image * <span className="font-normal text-slate-400">(Mandatory)</span>
                  </label>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <input
                    ref={cameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleFileUpload}
                    className="hidden"
                  />

                  {cameraOpen && (
                    <div className="rounded-2xl border border-indigo-200 bg-slate-950 overflow-hidden shadow-sm">
                      <video
                        ref={videoRef}
                        autoPlay
                        playsInline
                        muted
                        className="w-full h-44 sm:h-52 object-cover bg-slate-950"
                      />
                      <div className="px-3 py-2.5 bg-slate-900 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-300 truncate">
                          Align your JECRC ID card clearly
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={handleCloseCamera}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold"
                          >
                            <X className="w-3.5 h-3.5" />
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={handleSnapCameraPhoto}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            Capture ID
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {cameraError && (
                    <p className="text-[11px] text-amber-700 font-medium">{cameraError}</p>
                  )}

                  {previewUrl ? (
                    <div className="space-y-2">
                      <div className="relative rounded-2xl border border-slate-200 overflow-hidden bg-slate-900/5">
                        <img
                          src={previewUrl}
                          alt="Uploaded JECRC ID card preview"
                          className="w-full h-36 sm:h-44 object-contain bg-white"
                        />

                        {/* Scanning Laser Animation Overlay */}
                        {scanning && (
                          <div className="absolute inset-0 bg-indigo-950/55 flex flex-col items-center justify-center">
                            <div className="absolute inset-x-0 h-0.5 bg-emerald-400 shadow-[0_0_16px_4px_rgba(52,211,153,0.85)] animate-ocr-scan" />
                            <div className="relative z-10 px-4 py-2 rounded-xl bg-slate-900/90 text-white text-xs font-semibold flex items-center gap-2 shadow-lg">
                              <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />
                              <span>{scanStage} {scanProgress}%</span>
                            </div>
                          </div>
                        )}

                        {!scanning && (
                          <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleOpenCamera()}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold bg-white/95 border border-slate-200 rounded-lg shadow-xs hover:bg-slate-50"
                            >
                              <Camera className="w-3 h-3" />
                              Use Camera
                            </button>
                            <button
                              type="button"
                              onClick={() => fileInputRef.current?.click()}
                              className="px-3 py-1.5 text-[11px] font-semibold bg-white/95 border border-slate-200 rounded-lg shadow-xs hover:bg-slate-50"
                            >
                              Replace Image
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Scan Result Status Banner */}
                      {scanning && (
                        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full bg-indigo-600 transition-[width] duration-200"
                            style={{ width: `${scanProgress}%` }}
                          />
                        </div>
                      )}

                      {cardStatus === 'verified' && ocrResult && (
                        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
                          <span className="inline-flex items-center gap-1.5 font-bold">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            ID Card Verified ✓
                          </span>
                          <span className="font-mono text-[11px] text-emerald-800 break-all">
                            JECRC + {ocrResult.rollNo} matched ({ocrResult.confidence}%)
                          </span>
                        </div>
                      )}

                      {cardStatus === 'mismatch' && ocrResult && (
                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                          <span>
                            ID mismatch: card shows <strong className="font-mono">{ocrResult.rollNo}</strong>, but you entered <strong className="font-mono">{signUpNormalizedRoll}</strong>. Fix the Student ID or re-upload your card.
                          </span>
                        </div>
                      )}

                      {cardStatus === 'unreadable' && (
                        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-2">
                          <div className="flex items-start gap-2">
                            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            <span>
                              <strong>OCR Confidence Low — Manual Check Required.</strong>{' '}
                              {isValidJecrcRoll(signUpNormalizedRoll) ? (
                                <>
                                  We couldn&apos;t read every character from this photo clearly. Confirm below that{' '}
                                  <strong className="font-mono">{signUpNormalizedRoll}</strong> matches the uploaded card to continue.
                                </>
                              ) : (
                                <>
                                  Enter your valid <strong className="font-mono">YYJE####</strong> Student ID (e.g.{' '}
                                  <strong className="font-mono">26JE3456</strong>) below to confirm it matches your uploaded card, or upload a clearer photo.
                                </>
                              )}
                            </span>
                          </div>
                          {isValidJecrcRoll(signUpNormalizedRoll) && (
                            <label
                              htmlFor="manual-confirm-card"
                              className="flex items-center gap-2.5 pt-1.5 border-t border-amber-200/80 cursor-pointer select-none font-semibold text-amber-950"
                            >
                              <input
                                id="manual-confirm-card"
                                type="checkbox"
                                checked={manualConfirmed}
                                onChange={(e) => {
                                  setManualConfirmed(e.target.checked);
                                  setSignUpErr(null);
                                }}
                                className="w-4 h-4 rounded border-amber-400 text-indigo-600 focus:ring-indigo-500"
                              />
                              <span>Confirm ID Matches Uploaded Card</span>
                            </label>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full border-2 border-dashed border-slate-300 hover:border-indigo-500 rounded-2xl py-5 px-4 flex flex-col items-center justify-center gap-1.5 text-center bg-slate-50/70 hover:bg-indigo-50/40 transition-colors min-h-[112px]"
                      >
                        <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                          <ScanLine className="w-5 h-5" />
                        </div>
                        <span className="text-xs font-bold text-slate-800 inline-flex items-center gap-1.5">
                          <Upload className="w-3.5 h-3.5" />
                          Upload JECRC ID Card Photo *
                        </span>
                        <span className="text-[11px] text-slate-500">
                          PNG or JPG · Scanned locally for “JECRC” & <span className="font-mono">YYJE####</span> ID
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleOpenCamera()}
                        className="w-full min-h-[42px] px-3.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Camera className="w-4 h-4" />
                        Use Camera / Capture ID
                      </button>
                    </div>
                  )}
                </div>

                {/* Student ID & Full Name */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <label htmlFor="signup-roll" className="block text-xs font-semibold text-slate-700 mb-1">
                      JECRC Student ID *
                    </label>
                    <input
                      id="signup-roll"
                      type="text"
                      value={newRoll}
                      onChange={(e) => {
                        const cleaned = e.target.value.replace(/\s+/g, '').toUpperCase();
                        setNewRoll(cleaned);
                        setSignUpErr(null);
                        setDuplicateUser(null);
                        setManualConfirmed(false);
                        if (isValidJecrcRoll(cleaned)) {
                          setNewBranch(inferBranchFromRoll(cleaned));
                          setNewSem(inferSemFromRoll(cleaned));
                        }
                      }}
                      placeholder="e.g. 24JE1041"
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-mono uppercase text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                    />
                    {signUpNormalizedRoll.length > 0 && signUpBatch ? (
                      <p className="text-[11px] font-semibold text-emerald-700 mt-1 flex items-start gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>
                          Valid JECRC ID — {signUpBatch.label} · Est. Sem {signUpBatch.estimatedSem}
                        </span>
                      </p>
                    ) : signUpNormalizedRoll.length > 0 && !isValidJecrcRoll(signUpNormalizedRoll) ? (
                      <p className="text-[11px] font-medium text-rose-600 mt-1">
                        {FORMAT_ERROR_MSG}
                      </p>
                    ) : (
                      <p className="text-[11px] text-slate-400 mt-1">
                        Format: YYJE#### (e.g. 24JE1041)
                      </p>
                    )}
                  </div>
                  <div className="min-w-0">
                    <label htmlFor="signup-name" className="block text-xs font-semibold text-slate-700 mb-1">
                      Full Name *
                    </label>
                    <input
                      id="signup-name"
                      type="text"
                      value={newName}
                      onChange={(e) => {
                        setNewName(e.target.value);
                        setSignUpErr(null);
                      }}
                      placeholder="As on JECRC ID"
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                    />
                  </div>
                </div>

                {/* Branch & Semester */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="signup-branch" className="block text-xs font-semibold text-slate-700 mb-1">
                      Branch
                    </label>
                    <select
                      id="signup-branch"
                      value={newBranch}
                      onChange={(e) => setNewBranch(e.target.value as BranchCode)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 py-2.5 text-sm bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                    >
                      {BRANCH_OPTIONS.map((br) => (
                        <option key={br} value={br}>{br}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="signup-sem" className="block text-xs font-semibold text-slate-700 mb-1">
                      Semester
                    </label>
                    <select
                      id="signup-sem"
                      value={newSem}
                      onChange={(e) => setNewSem(Number(e.target.value))}
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 py-2.5 text-sm bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
                    >
                      {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                        <option key={s} value={s}>Sem {s}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {signUpErr && (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <span className="font-medium break-words">{signUpErr}</span>
                    </div>
                    {duplicateUser && (
                      <button
                        type="button"
                        onClick={() => handleSwitchToSignInWithRoll(duplicateUser.roll_no)}
                        className="w-full sm:w-auto min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-indigo-600 text-white text-xs font-semibold transition-colors"
                      >
                        Switch to Sign In as {duplicateUser.name} ({duplicateUser.roll_no})
                      </button>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={!canSubmitSignUp}
                  className="w-full min-h-[48px] py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 disabled:text-slate-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors shadow-sm"
                >
                  {submitting
                    ? 'Verifying with Snowflake...'
                    : scanning
                      ? 'Scanning ID Card...'
                      : 'Verify & Enter CampusVault'}
                  {!submitting && !scanning && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
