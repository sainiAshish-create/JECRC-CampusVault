import type { ProblemCategory, DurationType } from '../types';

export interface NewListingInput {
  title: string;
  description: string;
  problem_category: ProblemCategory;
  duration_type: DurationType;
  price: number;
  deposit: number;
  hostel_block: string;
  size: string;
  condition: 'New' | 'Like New' | 'Good' | 'Functional';
  urgent_pickup: boolean;
  sem_tag?: number;
}

export function validateNewListing(input: NewListingInput): string[] {
  const errors: string[] = [];
  if (!input.title.trim() || input.title.trim().length < 4) {
    errors.push('Item title must be at least 4 characters.');
  }
  if (input.title.trim().length > 140) {
    errors.push('Item title cannot exceed 140 characters.');
  }
  if (!Number.isFinite(input.price) || input.price <= 0) {
    errors.push('Rental price must be greater than ₹0.');
  }
  if (input.price > 5000) {
    errors.push('Rental price looks too high for campus peer rentals (max ₹5,000).');
  }
  if (!Number.isFinite(input.deposit) || input.deposit < 0) {
    errors.push('Security deposit cannot be negative.');
  }
  if (input.deposit > 15000) {
    errors.push('Security deposit cannot exceed ₹15,000.');
  }
  if (!input.hostel_block.trim()) {
    errors.push('Select a campus pickup location or hostel block.');
  }
  if (input.sem_tag !== undefined && (input.sem_tag < 1 || input.sem_tag > 8)) {
    errors.push('Semester must be between 1 and 8.');
  }
  return errors;
}

export function validatePickupSlot(slot: string): string | null {
  const trimmed = slot.trim();
  if (!trimmed || trimmed.length < 6) {
    return 'Enter a valid pickup date, time, and hostel gate.';
  }
  return null;
}

export function isValidYouTubeUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'www.youtube.com' ||
      host === 'youtube.com' ||
      host === 'youtu.be' ||
      host === 'm.youtube.com'
    );
  } catch {
    return false;
  }
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  if (!isValidYouTubeUrl(rawUrl)) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.includes('youtu.be')) {
      const id = parsed.pathname.slice(1).split('/')[0];
      return /^[a-zA-Z0-9_-]{6,15}$/.test(id) ? id : null;
    }
    const v = parsed.searchParams.get('v');
    return v && /^[a-zA-Z0-9_-]{6,15}$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

export function formatCurrency(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function formatShortTime(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatShortDate(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return isoString;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
