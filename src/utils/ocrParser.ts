import type { BranchCode, OcrParseResult } from '../types';

const JECRC_KEYWORD_REGEX =
  /\b(JECRC|JAIPUR\s+ENGINEERING(?:\s+COLLEGE(?:\s+(?:AND|&)\s+RESEARCH\s+CENTRE)?)?)\b/i;

// Exact JECRC Student ID format: YYJE#### (e.g., 24JE1041, 26JE0351)
export const JECRC_ROLL_EXACT_REGEX = /^\d{2}JE\d{4}$/i;
const JECRC_ROLL_WORD_REGEX = /\b(\d{2}JE\d{4})\b/i;
// Flexible OCR candidate matcher run after collapsing whitespace/newlines around JE
const JECRC_ROLL_OCR_REGEX = /(\d{2})JE([0-9OIl]{4})/gi;

// Strict line-anchored Student Name (including common OCR label typos) & Father Name patterns
const NAME_LABEL_PREFIX_SOURCE =
  '(?:student\\s*(?:name|nzme|naine|neme)|name|nzme|naine|neme)';
const EXPLICIT_NAME_LINE_REGEX = new RegExp(
  `^${NAME_LABEL_PREFIX_SOURCE}(?:\\s*[:\\-–—.,;|/_]+\\s*|\\s+)(.+)$`,
  'i'
);
const EXPLICIT_NAME_LABEL_ONLY_REGEX = new RegExp(
  `^${NAME_LABEL_PREFIX_SOURCE}\\s*[:\\-–—.,;|/_]*$`,
  'i'
);
const LEADING_NAME_LABEL_TYPO_REGEX = new RegExp(
  `^(?:${NAME_LABEL_PREFIX_SOURCE}(?:\\s*[:\\-–—.,;|/_•·"'\`]+\\s*|\\s+))+`,
  'i'
);
const FATHER_NAME_LINE_REGEX =
  /^(?:father(?:'s)?\s*name|father|f\s*\/\s*o|s\s*\/\s*o|d\s*\/\s*o|guardian(?:'s)?\s*name|guardian)\s*[:\-–—.|]?\s*(.*)$/i;
const IGNORED_NAME_LINE_REGEX =
  /father|f\s*\/\s*o|s\s*\/\s*o|d\s*\/\s*o|guardian|phone|mobile|valid|upto|branch|college|jaipur|jecrc|principal|\bsig|\bsign|signature/i;

const SEM_REGEX = /\bSEM(?:ESTER)?\s*[:\-]?\s*([1-8])(?:st|nd|rd|th)?\b/i;
const BATCH_RANGE_REGEX = /\b(20\d{2})\s*[-–/]\s*(20\d{2})\b/;
const BRANCH_ABBR_REGEX = /\b(AI[\s\-&]*DS|AIDS|CSE|IT|ECE|ME|CE)\b/i;

const NAME_NOISE_WORDS = new Set([
  'JECRC',
  'FOUNDATION',
  'JAIPUR',
  'ENGINEERING',
  'COLLEGE',
  'RESEARCH',
  'CENTRE',
  'CENTER',
  'UNIVERSITY',
  'STUDENT',
  'IDENTITY',
  'CARD',
  'ID',
  'NAME',
  'NZME',
  'NAINE',
  'NEME',
  'ROLL',
  'NO',
  'NUMBER',
  'BRANCH',
  'BATCH',
  'SESSION',
  'VALID',
  'UPTO',
  'THRU',
  'BTECH',
  'B',
  'TECH',
  'TECHNO',
  'HOSTEL',
  'BLOOD',
  'GROUP',
  'FATHER',
  'MOTHER',
  'PHONE',
  'MOB',
  'MOBILE',
  'CONTACT',
  'ADDRESS',
  'TONK',
  'ROAD',
  'SITAPURA',
  'RAJASTHAN',
  'INDIA',
  'PRINCIPAL',
  'REGISTRAR',
  'DIRECTOR',
  'SIGN',
  'SIGNATURE',
  'SEM',
  'SEMESTER',
  'YEAR',
  'DOB',
  'CSE',
  'ECE',
  'IT',
  'ME',
  'CE',
  'AIDS',
  'AI',
  'DS',
  'COMPUTER',
  'SCIENCE',
  'ELECTRONICS',
  'MECHANICAL',
  'CIVIL',
  'INFORMATION',
  'TECHNOLOGY',
  'ARTIFICIAL',
  'INTELLIGENCE',
  'DATA',
]);

export interface JecrcBatchInfo {
  admissionYear: number;
  graduationYear: number;
  serial: string;
  estimatedSem: number;
  label: string;
}

export interface CanvasPreprocessOptions {
  /** Target max width for full-card normalization (Pass 1 ~ 1400px). */
  maxWidth?: number;
  /** Optional relative crop box (0..1) for multi-pass ROI recognition. */
  crop?: {
    x: number;
    y: number;
    w: number;
    h: number;
  };
  /** Extra upscale multiplier applied to the cropped region (Pass 2 = 2x). */
  scale?: number;
  /** Contrast multiplier applied after percentile stretch to cut glare. */
  contrastBoost?: number;
  /** Apply light soft-thresholding to sharpen faint ink against laminated glare. */
  softThreshold?: boolean;
}

export interface MultiPassOcrResult {
  previewDataUrl: string;
  combinedText: string;
  pass1Text: string;
  pass2Text: string;
  parsed: OcrParseResult;
  passesRun: number;
}

export function normalizeRollNumber(raw: string): string {
  return raw.replace(/\s+/g, '').trim().toUpperCase();
}

export function normalizeOcrText(raw: string): string {
  return raw.replace(/[\s\-_]+/g, '');
}

/**
 * Strips stray spaces/newlines/hyphens around `JE` and fixes `O->0`, `I/l->1`
 * strictly inside the 4-digit numeric suffix of candidate `YYJE####` IDs.
 */
export function normalizeTextAroundJe(raw: string): string {
  return raw.replace(
    /(\d{2})[\s\r\n\-_.:]*(J[\s\r\n]*E)[\s\r\n\-_.:]*([0-9OIl](?:[\s\-_]*[0-9OIl]){3})/gi,
    (full, yy: string, _je: string, rawSuffix: string) => {
      const compact = rawSuffix.replace(/[\s\-_]+/g, '');
      if (compact.length !== 4) return full;
      // Map O->0 and I/l->1 only inside the 4-digit suffix
      const suffix = compact.replace(/O/gi, '0').replace(/[Il]/g, '1');
      if (/^\d{4}$/.test(suffix)) {
        return `${yy}JE${suffix}`;
      }
      return full;
    }
  );
}

export function extractNormalizedJecrcId(raw: string): string | null {
  if (!raw) return null;

  // Primary: match word-bounded /\b\d{2}JE\d{4}\b/i after normalizing around JE
  const jeNormalized = normalizeTextAroundJe(raw);
  const exactMatch = jeNormalized.match(JECRC_ROLL_WORD_REGEX);
  if (exactMatch && JECRC_ROLL_EXACT_REGEX.test(exactMatch[1])) {
    return exactMatch[1].toUpperCase();
  }

  // Fallback: collapse all whitespace/hyphens/underscores and scan candidates
  const collapsed = normalizeOcrText(raw);
  for (const match of collapsed.matchAll(JECRC_ROLL_OCR_REGEX)) {
    const yearPrefix = match[1];
    const fixedSerial = match[2].replace(/O/gi, '0').replace(/[Il]/g, '1');
    const candidate = `${yearPrefix}JE${fixedSerial}`.toUpperCase();
    if (JECRC_ROLL_EXACT_REGEX.test(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function isValidJecrcRoll(raw: string): boolean {
  const norm = normalizeRollNumber(raw);
  if (!norm) return false;
  return JECRC_ROLL_EXACT_REGEX.test(norm);
}

export function getBatchInfoFromRoll(raw: string): JecrcBatchInfo | null {
  const norm = normalizeRollNumber(raw);
  if (!JECRC_ROLL_EXACT_REGEX.test(norm)) return null;

  const yy = Number.parseInt(norm.slice(0, 2), 10);
  const admissionYear = 2000 + yy;
  const graduationYear = admissionYear + 4;
  const serial = norm.slice(4);

  // Estimate current semester relative to 2026 academic cycle (Dec 2026 -> odd sem)
  const yearsElapsed = Math.max(0, 2026 - admissionYear);
  const estimatedSem = Math.min(8, Math.max(1, yearsElapsed * 2 + 1));

  return {
    admissionYear,
    graduationYear,
    serial,
    estimatedSem,
    label: `Batch of ${admissionYear} (${admissionYear}–${graduationYear})`,
  };
}

export function inferBranchFromRoll(rollNo: string): BranchCode {
  const norm = normalizeRollNumber(rollNo);
  const serialLead = norm.charAt(4);
  if (serialLead === '2') return 'ME';
  if (serialLead === '3') return 'ECE';
  if (serialLead === '4') return 'AI-DS';
  if (serialLead === '5') return 'CE';
  if (serialLead === '6') return 'IT';
  return 'CSE';
}

export function inferSemFromRoll(rollNo: string): number {
  const info = getBatchInfoFromRoll(rollNo);
  return info ? info.estimatedSem : 1;
}

function detectBranchFromText(text: string): BranchCode | null {
  const abbr = text.match(BRANCH_ABBR_REGEX);
  if (abbr) {
    const token = abbr[1].toUpperCase().replace(/[\s\-&]+/g, '');
    if (token === 'AIDS') return 'AI-DS';
    if (token === 'CSE' || token === 'IT' || token === 'ECE' || token === 'ME' || token === 'CE') {
      return token as BranchCode;
    }
  }

  const upper = text.toUpperCase();
  if (/ARTIFICIAL\s+INTELLIGENCE|DATA\s+SCIENCE/.test(upper)) return 'AI-DS';
  if (/COMPUTER\s+SCIENCE|CSE\b/.test(upper)) return 'CSE';
  if (/INFORMATION\s+TECH/.test(upper)) return 'IT';
  if (/ELECTRONICS/.test(upper)) return 'ECE';
  if (/MECHANICAL/.test(upper)) return 'ME';
  if (/\bCIVIL\b/.test(upper)) return 'CE';
  return null;
}

function toCleanOcrLines(text: string): string[] {
  return text
    .replace(/\r/g, '\n')
    .split('\n')
    // Strip harmless border/bullet OCR artifacts at line boundaries without altering words
    .map((line) => line.replace(/^[\s|•·]+|[\s|•·]+$/g, '').trim())
    .filter((line) => line.length >= 2);
}

function isIgnoredNameLine(line: string): boolean {
  return IGNORED_NAME_LINE_REGEX.test(line);
}

function cleanCandidateName(raw: string): string | null {
  // Strip leading/trailing colons, dashes, bullets, quotes, digits, and noise punctuation
  let strippedEdges = raw
    .replace(/^[\s:\-–—.,;|/_•·"'`]+|[\s:\-–—.,;|/_•·"'`]+$/g, '')
    .trim();

  // Strip any leftover leading label typos (Nzme, Naine, Neme, Name, Student Name) + punctuation
  strippedEdges = strippedEdges
    .replace(LEADING_NAME_LABEL_TYPO_REGEX, '')
    .replace(/^[\s:\-–—.,;|/_•·"'`]+|[\s:\-–—.,;|/_•·"'`]+$/g, '')
    .trim();

  // Keep only alphabetic characters and spaces (strip stray OCR punctuation/digits)
  const sanitized = strippedEdges
    .replace(/[^A-Za-z\s.]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (sanitized.length < 3 || sanitized.length > 40) return null;

  // Guard against any ignored keyword sneaking inside the captured value itself
  if (isIgnoredNameLine(sanitized)) return null;

  const words = sanitized
    .split(' ')
    .map((w) => w.replace(/^\.+|\.+$/g, ''))
    .filter(Boolean);
  if (words.length === 0 || words.length > 4) return null;

  // Reject lines that are dominated by college/header/label keywords
  const meaningful = words.filter((w) => !NAME_NOISE_WORDS.has(w.toUpperCase()));
  if (meaningful.length === 0 || meaningful.length < Math.ceil(words.length / 2)) {
    return null;
  }

  // Reject single tiny fragments like "Dr" or "Mr"
  if (meaningful.length === 1 && meaningful[0].length < 3) return null;

  return words
    .map((w) =>
      w.length <= 2
        ? w.toUpperCase()
        : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
    )
    .join(' ');
}

function extractFatherNameOnly(lines: string[]): string | null {
  // Parsed strictly separately for exclusion — NEVER mapped to studentName / USERS.FULL_NAME
  for (let i = 0; i < lines.length; i += 1) {
    const match = lines[i].match(FATHER_NAME_LINE_REGEX);
    if (!match) continue;
    const inlineVal = (match[1] || '').trim();
    if (inlineVal) {
      const cleaned = inlineVal
        .replace(/^[\s:\-–—.,;|/_•·"'`]+|[\s:\-–—.,;|/_•·"'`]+$/g, '')
        .replace(/[^A-Za-z\s.]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (cleaned.length >= 3) return cleaned.toUpperCase();
    } else if (i + 1 < lines.length) {
      const nextVal = lines[i + 1]
        .replace(/^[\s:\-–—.,;|/_•·"'`]+|[\s:\-–—.,;|/_•·"'`]+$/g, '')
        .replace(/[^A-Za-z\s.]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (nextVal.length >= 3) return nextVal.toUpperCase();
    }
  }
  return null;
}

interface ExtractedNameDetails {
  studentName: string | null;
  explicitMatch: boolean;
  /** Strictly isolated — never assigned to studentName or Full Name input. */
  fatherName: string | null;
}

function extractStudentNameDetailed(text: string, rollNo: string | null): ExtractedNameDetails {
  const allLines = toCleanOcrLines(text);
  // Keep fatherName strictly separate and use it to guard fallback guesses
  const fatherName = extractFatherNameOnly(allLines);
  const fatherUpper = fatherName ? fatherName.replace(/\s+/g, ' ').toUpperCase() : null;

  const isSameAsFather = (candidate: string): boolean =>
    Boolean(fatherUpper && candidate.replace(/\s+/g, ' ').toUpperCase() === fatherUpper);

  let fullName: string | null = null;
  let explicitMatch = false;

  // 1) HIGHEST PRIORITY: Line-anchored explicit "Name:" / "Student Name:" lines
  //    Skip every ignored line (including "Father Name", "F/O", "S/O", "D/O", "Guardian", etc.)
  //    Lock on the FIRST valid match and NEVER overwrite it with a later line.
  for (const line of allLines) {
    if (isIgnoredNameLine(line)) continue;
    const match = line.match(EXPLICIT_NAME_LINE_REGEX);
    if (!match) continue;
    const cleaned = cleanCandidateName(match[1]);
    if (cleaned && !isSameAsFather(cleaned)) {
      fullName = cleaned;
      explicitMatch = true;
      break;
    }
  }

  // 2) Label-only line ("Name" / "Student Name") followed by value on the very next non-ignored line
  if (!fullName) {
    for (let i = 0; i < allLines.length - 1; i += 1) {
      if (isIgnoredNameLine(allLines[i])) continue;
      if (!EXPLICIT_NAME_LABEL_ONLY_REGEX.test(allLines[i])) continue;
      const nextLine = allLines[i + 1];
      if (isIgnoredNameLine(nextLine)) continue;
      if (FATHER_NAME_LINE_REGEX.test(nextLine)) continue;
      const cleaned = cleanCandidateName(nextLine);
      if (cleaned && !isSameAsFather(cleaned)) {
        fullName = cleaned;
        explicitMatch = true;
        break;
      }
    }
  }

  // 3) Fallback ONLY if no explicit Name: match was found:
  //    Inspect 1–2 lines immediately before the YYJE#### ID, strictly skipping ignored lines.
  if (!fullName && rollNo) {
    const normalizedLines = allLines.map((l) => normalizeOcrText(l).toUpperCase());
    const rollLineIdx = normalizedLines.findIndex((l) => l.includes(rollNo));
    if (rollLineIdx > 0) {
      for (let back = 1; back <= 2 && rollLineIdx - back >= 0; back += 1) {
        const candidateLine = allLines[rollLineIdx - back];
        if (isIgnoredNameLine(candidateLine)) continue;
        if (/\d{2,}/.test(candidateLine)) continue;
        const cleaned = cleanCandidateName(candidateLine);
        if (cleaned && !isSameAsFather(cleaned)) {
          fullName = cleaned;
          break;
        }
      }
    }
  }

  return { studentName: fullName, explicitMatch, fatherName };
}

function extractStudentName(text: string, rollNo: string | null): string | null {
  return extractStudentNameDetailed(text, rollNo).studentName;
}

export function parseIdCardText(rawText: string): OcrParseResult {
  const cleaned = rawText.replace(/\r/g, '\n').trim();
  const jeNormalized = normalizeTextAroundJe(cleaned);
  const collapsedUpper = normalizeOcrText(cleaned).toUpperCase();
  const errors: string[] = [];

  const hasJecrcKeyword =
    JECRC_KEYWORD_REGEX.test(cleaned) ||
    JECRC_KEYWORD_REGEX.test(jeNormalized) ||
    collapsedUpper.includes('JECRC') ||
    collapsedUpper.includes('JAIPURENGINEERING');

  if (!hasJecrcKeyword) {
    errors.push('Could not detect "JECRC" or "JAIPUR ENGINEERING" branding on this ID card.');
  }

  const rollNo = extractNormalizedJecrcId(cleaned);
  if (!rollNo) {
    errors.push('Could not detect a valid YYJE#### Student ID (e.g., 26JE0351) on this card.');
  }

  const studentName = extractStudentName(jeNormalized, rollNo);
  const detectedBranch = detectBranchFromText(jeNormalized);
  const branch: BranchCode =
    detectedBranch ?? (rollNo ? inferBranchFromRoll(rollNo) : 'CSE');

  const semMatch = jeNormalized.match(SEM_REGEX);
  let sem = rollNo ? inferSemFromRoll(rollNo) : 1;
  if (semMatch) {
    sem = Math.min(8, Math.max(1, Number.parseInt(semMatch[1], 10)));
  } else {
    const batchMatch = jeNormalized.match(BATCH_RANGE_REGEX);
    if (batchMatch) {
      const admYear = Number.parseInt(batchMatch[1], 10);
      if (admYear >= 2020 && admYear <= 2030) {
        const yearsElapsed = Math.max(0, 2026 - admYear);
        sem = Math.min(8, Math.max(1, yearsElapsed * 2 + 1));
      }
    }
  }

  const valid = hasJecrcKeyword && Boolean(rollNo);
  const confidence = valid ? (studentName ? 98 : 93) : hasJecrcKeyword || rollNo ? 54 : 15;

  return {
    valid,
    hasJecrcKeyword,
    rollNo,
    studentName,
    branch,
    sem,
    confidence,
    rawText: cleaned,
    errors,
  };
}

function extractAsciiSignals(bytes: Uint8Array): string {
  // Scan up to first 200KB for embedded metadata/text chunks (e.g. PNG tEXt, SVG text, JPEG COM)
  const limit = Math.min(bytes.length, 200_000);
  let out = '';
  for (let i = 0; i < limit; i += 1) {
    const code = bytes[i];
    if ((code >= 32 && code <= 126) || code === 10 || code === 13) {
      out += String.fromCharCode(code);
    } else {
      out += ' ';
    }
  }
  return out;
}

export async function scanIdImageFile(file: File): Promise<{
  previewDataUrl: string;
  extractedHintText: string;
}> {
  const previewDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read uploaded image file.'));
    reader.readAsDataURL(file);
  });

  const nameHint = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim();
  const collected: string[] = [];

  const nameHintRoll = extractNormalizedJecrcId(nameHint);
  if (
    JECRC_KEYWORD_REGEX.test(nameHint) ||
    normalizeOcrText(nameHint).toUpperCase().includes('JECRC')
  ) {
    collected.push(nameHint);
  } else if (nameHintRoll) {
    collected.push(`Roll No: ${nameHintRoll}`);
  }

  try {
    const buffer = await file.arrayBuffer();
    const ascii = extractAsciiSignals(new Uint8Array(buffer));
    const foundRoll = extractNormalizedJecrcId(ascii);
    const foundJecrc =
      ascii.match(JECRC_KEYWORD_REGEX)?.[0] ||
      (normalizeOcrText(ascii).toUpperCase().includes('JECRC') ? 'JECRC' : null);
    const foundName = extractStudentName(ascii, foundRoll);
    if (foundJecrc) collected.push(foundJecrc);
    if (foundRoll) collected.push(`Roll No: ${foundRoll}`);
    if (foundName) collected.push(`Student Name: ${foundName}`);
  } catch {
    // Ignore binary inspection errors gracefully
  }

  return {
    previewDataUrl,
    extractedHintText: collected.join('\n').trim(),
  };
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode uploaded ID card image.'));
    img.src = src;
  });
}

/**
 * Draws the image (or cropped lower-middle text band) onto an offscreen HTML5 Canvas,
 * normalizes/upscales dimensions, converts to high-contrast grayscale, stretches dynamic
 * range via percentiles, and applies a light threshold/contrast boost to cut lamination glare.
 */
function preprocessIdCardToCanvas(
  img: HTMLImageElement,
  options: CanvasPreprocessOptions = {}
): HTMLCanvasElement {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;

  const crop = options.crop ?? { x: 0, y: 0, w: 1, h: 1 };
  const sx = Math.max(0, Math.floor(srcW * crop.x));
  const sy = Math.max(0, Math.floor(srcH * crop.y));
  const sw = Math.max(1, Math.min(srcW - sx, Math.floor(srcW * crop.w)));
  const sh = Math.max(1, Math.min(srcH - sy, Math.floor(srcH * crop.h)));

  const maxWidth = options.maxWidth ?? 1400;
  const requestedScale = options.scale ?? 1;

  // Normalize/upscale small text cards cleanly while bounding extreme resolutions
  let targetScale = requestedScale;
  if (!options.crop) {
    // Pass 1: aim for ~1400px width (upscale tiny thumbnails, cap huge camera photos)
    targetScale = Math.min(2.2, maxWidth / sw);
    if (sw * targetScale < 950) {
      targetScale = Math.min(3, 950 / sw);
    }
  } else {
    // Pass 2: upscale cropped text band by 2x, bounded so mobile canvas stays fast
    const maxCropW = 1900;
    if (sw * targetScale > maxCropW) {
      targetScale = maxCropW / sw;
    }
  }

  const destW = Math.max(1, Math.round(sw * targetScale));
  const destH = Math.max(1, Math.round(sh * targetScale));

  const canvas = document.createElement('canvas');
  canvas.width = destW;
  canvas.height = destH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // White backing prevents transparent PNG edges turning black
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, destW, destH);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, destW, destH);

  const imageData = ctx.getImageData(0, 0, destW, destH);
  const data = imageData.data;
  const totalPixels = destW * destH;

  // 1) Convert to luminance grayscale and build histogram for glare-robust stretch
  const gray = new Uint8Array(totalPixels);
  const hist = new Uint32Array(256);
  for (let i = 0, p = 0; i < totalPixels; i += 1, p += 4) {
    const lum = Math.round(0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]);
    gray[i] = lum;
    hist[lum] += 1;
  }

  // 2) Percentile stretch (3rd–96th) tames bright lamination glare without crushing ink
  const lowCut = Math.floor(totalPixels * 0.03);
  const highCut = Math.floor(totalPixels * 0.96);
  let acc = 0;
  let minVal = 0;
  for (let v = 0; v < 256; v += 1) {
    acc += hist[v];
    if (acc >= lowCut) {
      minVal = v;
      break;
    }
  }
  acc = 0;
  let maxVal = 255;
  for (let v = 255; v >= 0; v -= 1) {
    acc += hist[v];
    if (totalPixels - acc <= highCut) {
      maxVal = v;
      break;
    }
  }
  const span = Math.max(24, maxVal - minVal);
  const contrastBoost = options.contrastBoost ?? 1.45;
  const softThreshold = Boolean(options.softThreshold);

  // 3) Apply normalized grayscale + contrast boost + optional light threshold
  for (let i = 0, p = 0; i < totalPixels; i += 1, p += 4) {
    let val = ((gray[i] - minVal) / span) * 255;
    // Contrast boost centered around midtone (132) to darken printed text & push glare white
    val = (val - 132) * contrastBoost + 132;
    if (softThreshold) {
      // Soft knee threshold keeps anti-aliased thin digits intact while removing hazy glare
      if (val > 192) val = 255;
      else if (val < 86) val = Math.max(0, val * 0.55);
    }
    const clamped = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
    data[p] = clamped;
    data[p + 1] = clamped;
    data[p + 2] = clamped;
    data[p + 3] = 255;
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

/**
 * Full multi-pass browser OCR pipeline for laminated JECRC portrait ID cards:
 *   Pass 1: Full card normalized (~1400px), high-contrast grayscale + glare boost.
 *   Pass 2: Cropped lower-middle text band (Name, Student ID, Branch) upscaled 2x.
 * Falls back cleanly to filename/metadata hints & low-confidence state if OCR cannot run.
 */
export async function scanIdCardWithOcr(
  file: File,
  onProgress?: (progress: number, status: string) => void
): Promise<MultiPassOcrResult> {
  onProgress?.(6, 'Reading image...');
  const { previewDataUrl, extractedHintText } = await scanIdImageFile(file);

  // Fast path: if embedded metadata/SVG/demo text already contains both JECRC and YYJE####
  const hintParsed = parseIdCardText(extractedHintText);
  if (hintParsed.valid && hintParsed.rollNo && hintParsed.studentName) {
    onProgress?.(100, 'Verified');
    return {
      previewDataUrl,
      combinedText: extractedHintText,
      pass1Text: extractedHintText,
      pass2Text: '',
      parsed: hintParsed,
      passesRun: 1,
    };
  }

  let img: HTMLImageElement;
  try {
    img = await loadImageElement(previewDataUrl);
  } catch {
    onProgress?.(100, 'Manual check required');
    return {
      previewDataUrl,
      combinedText: extractedHintText,
      pass1Text: '',
      pass2Text: '',
      parsed: hintParsed,
      passesRun: 0,
    };
  }

  onProgress?.(16, 'Enhancing card contrast...');
  const pass1Canvas = preprocessIdCardToCanvas(img, {
    maxWidth: 1400,
    contrastBoost: 1.4,
    softThreshold: false,
  });

  let pass1Text = '';
  let pass2Text = '';
  let passesRun = 0;

  let worker: Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>> | null = null;
  try {
    const { createWorker, PSM } = await import('tesseract.js');
    onProgress?.(24, 'Loading OCR engine...');

    worker = await createWorker('eng', undefined, {
      logger: (m) => {
        if (m.status === 'recognizing text' && typeof m.progress === 'number') {
          const base = passesRun <= 1 ? 30 : 66;
          const range = passesRun <= 1 ? 32 : 30;
          onProgress?.(Math.min(96, Math.round(base + m.progress * range)), 'Reading ID text...');
        }
      },
    });

    // Pass 1: Full pre-processed card (sparse/auto block segmentation handles portrait cards well)
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.AUTO,
      preserve_interword_spaces: '1',
    });

    passesRun = 1;
    onProgress?.(30, 'Pass 1: Scanning full ID card...');
    const pass1Result = await worker.recognize(pass1Canvas);
    pass1Text = pass1Result.data?.text || '';

    const afterPass1Text = [pass1Text, extractedHintText].filter(Boolean).join('\n');
    const afterPass1Parsed = parseIdCardText(afterPass1Text);

    // Pass 2: Cropped lower-middle text band (Name, Student ID, Branch) upscaled 2x
    const needsPass2 =
      !afterPass1Parsed.rollNo ||
      !afterPass1Parsed.hasJecrcKeyword ||
      !afterPass1Parsed.studentName;

    if (needsPass2) {
      passesRun = 2;
      onProgress?.(64, 'Pass 2: Zooming into ID text band...');
      const pass2Canvas = preprocessIdCardToCanvas(img, {
        crop: { x: 0.03, y: 0.36, w: 0.94, h: 0.54 },
        scale: 2,
        contrastBoost: 1.6,
        softThreshold: true,
      });

      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
        preserve_interword_spaces: '1',
      });

      const pass2Result = await worker.recognize(pass2Canvas);
      pass2Text = pass2Result.data?.text || '';
    }
  } catch {
    // Graceful fallback: keep any metadata hints so manual confirmation UI still works
  } finally {
    if (worker) {
      await worker.terminate().catch(() => {});
    }
  }

  const combinedText = [pass1Text, pass2Text, extractedHintText]
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n');

  const parsed = parseIdCardText(combinedText);

  // Never let a weaker fallback overwrite an explicit line-anchored `Name:` match from Pass 1 or Pass 2
  const pass1Name = extractStudentNameDetailed(normalizeTextAroundJe(pass1Text), parsed.rollNo);
  const pass2Name = extractStudentNameDetailed(normalizeTextAroundJe(pass2Text), parsed.rollNo);
  const lockedExplicitName = pass1Name.explicitMatch
    ? pass1Name.studentName
    : pass2Name.explicitMatch
      ? pass2Name.studentName
      : null;

  if (lockedExplicitName) {
    parsed.studentName = lockedExplicitName;
  } else if (parsed.studentName && pass1Name.fatherName) {
    const fUpper = pass1Name.fatherName.replace(/\s+/g, ' ').toUpperCase();
    if (parsed.studentName.replace(/\s+/g, ' ').toUpperCase() === fUpper) {
      parsed.studentName = null;
    }
  }
  parsed.confidence = parsed.valid ? (parsed.studentName ? 98 : 93) : parsed.hasJecrcKeyword || parsed.rollNo ? 54 : 15;

  onProgress?.(100, parsed.valid ? 'Verified' : 'Scan complete');

  return {
    previewDataUrl,
    combinedText,
    pass1Text,
    pass2Text,
    parsed,
    passesRun,
  };
}

export function generateDemoIdCardImage(params: {
  name: string;
  rollNo: string;
  branch: BranchCode;
  sem: number;
}): { dataUrl: string; ocrText: string } {
  const batch = getBatchInfoFromRoll(params.rollNo);
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 380;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 640, 380);

    ctx.fillStyle = '#0F172A';
    ctx.fillRect(0, 0, 640, 88);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('JECRC FOUNDATION', 32, 42);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '13px sans-serif';
    ctx.fillText('Jaipur Engineering College & Research Centre', 32, 66);

    ctx.fillStyle = '#4F46E5';
    ctx.fillRect(0, 88, 640, 5);

    // Avatar box
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(36, 126, 126, 152);
    ctx.fillStyle = '#64748B';
    ctx.beginPath();
    ctx.arc(99, 182, 28, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(99, 256, 44, Math.PI, 0);
    ctx.fill();

    ctx.fillStyle = '#64748B';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('STUDENT NAME', 196, 144);
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(params.name, 196, 172);

    ctx.fillStyle = '#64748B';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('JECRC STUDENT ID', 196, 210);
    ctx.fillStyle = '#4F46E5';
    ctx.font = 'bold 26px monospace';
    ctx.fillText(params.rollNo, 196, 240);

    ctx.fillStyle = '#64748B';
    ctx.font = 'bold 11px sans-serif';
    ctx.fillText('BATCH / BRANCH', 196, 276);
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 15px sans-serif';
    ctx.fillText(
      `B.Tech ${params.branch}  ·  ${batch ? `${batch.admissionYear}–${batch.graduationYear}` : `Sem ${params.sem}`}`,
      196,
      300
    );

    ctx.strokeStyle = '#E2E8F0';
    ctx.strokeRect(1, 1, 638, 378);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(1, 332, 638, 47);
    ctx.fillStyle = '#475569';
    ctx.font = '12px monospace';
    ctx.fillText('VERIFIED CAMPUS ID  |  TONK ROAD, JAIPUR', 32, 360);
  }

  const ocrText = [
    'JECRC FOUNDATION',
    `Student Name: ${params.name}`,
    `Roll No: ${params.rollNo}`,
    `Branch: ${params.branch}`,
    `Semester: ${params.sem}`,
  ].join('\n');

  return {
    dataUrl: canvas.toDataURL('image/png'),
    ocrText,
  };
}
