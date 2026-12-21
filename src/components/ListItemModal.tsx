import { useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { X, AlertCircle, Camera, Trash2, Upload } from 'lucide-react';
import { HOSTEL_BLOCKS, PROBLEM_CATEGORY_LABELS, PRODUCT_IMAGES } from '../data/seedData';
import type { DurationType, ProblemCategory, RentalListing, UserRecord } from '../types';
import { validateNewListing } from '../utils/validation';

function compressListingImage(file: File, maxDim = 900, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Image processing unavailable in this browser.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

interface Props {
  isOpen: boolean;
  currentUser: UserRecord;
  onClose: () => void;
  onSubmit: (data: Omit<RentalListing, 'id' | 'status' | 'created_at'>) => Promise<void>;
}

const IMAGE_PRESETS: { kind: RentalListing['image_kind']; label: string; url?: string }[] = [
  { kind: 'lab_coat', label: 'Lab Coat Photo', url: PRODUCT_IMAGES.labCoat },
  { kind: 'blazer', label: 'Navy Blazer Photo', url: PRODUCT_IMAGES.navyBlazer },
  { kind: 'drafter', label: 'Mini Drafter Photo', url: PRODUCT_IMAGES.miniDrafter },
  { kind: 'calculator', label: 'Calculator Photo', url: PRODUCT_IMAGES.calculator },
  { kind: 'kurta', label: 'Ethnic Kurta Photo', url: PRODUCT_IMAGES.ethnicKurta },
  { kind: 'books', label: 'RTU Books Artwork' },
];

export function ListItemModal({ isOpen, currentUser, onClose, onSubmit }: Props) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ProblemCategory>('URGENT_PRACTICAL');
  const [durationType, setDurationType] = useState<DurationType>('DAILY');
  const [price, setPrice] = useState('50');
  const [deposit, setDeposit] = useState('200');
  const [hostelBlock, setHostelBlock] = useState(HOSTEL_BLOCKS[0]);
  const [size, setSize] = useState('Standard');
  const [condition, setCondition] = useState<'New' | 'Like New' | 'Good' | 'Functional'>('Like New');
  const [imageKind, setImageKind] = useState<RentalListing['image_kind']>('lab_coat');
  const [customImageUrl, setCustomImageUrl] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [urgentPickup, setUrgentPickup] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const handleImageSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageError(null);
    if (!file.type.startsWith('image/')) {
      setImageError('Please select a valid image file (PNG/JPG/WebP).');
      return;
    }
    try {
      const dataUrl = await compressListingImage(file);
      setCustomImageUrl(dataUrl);
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'Unable to process image.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (cameraInputRef.current) cameraInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const numericPrice = Number(price);
    const numericDeposit = Number(deposit);

    const validationErrors = validateNewListing({
      title,
      description,
      problem_category: category,
      duration_type: durationType,
      price: numericPrice,
      deposit: numericDeposit,
      hostel_block: hostelBlock,
      size,
      condition,
      urgent_pickup: urgentPickup,
    });

    if (validationErrors.length > 0) {
      setErrors(validationErrors);
      return;
    }

    const preset = IMAGE_PRESETS.find((p) => p.kind === imageKind);

    setErrors([]);
    setSaving(true);
    try {
      await onSubmit({
        owner_roll_no: currentUser.roll_no,
        owner_name: currentUser.name,
        title: title.trim(),
        description:
          description.trim() || `Available for pickup at ${hostelBlock}. Message to coordinate.`,
        problem_category: category,
        duration_type: durationType,
        price: numericPrice,
        deposit: numericDeposit,
        hostel_block: hostelBlock,
        size: size.trim() || 'Standard',
        condition,
        urgent_pickup: urgentPickup,
        image_kind: imageKind,
        image_url: customImageUrl || preset?.url,
      });
      setTitle('');
      setDescription('');
      setPrice('50');
      setDeposit('200');
      setCustomImageUrl(null);
      setImageError(null);
      onClose();
    } catch (err) {
      setErrors([err instanceof Error ? err.message : 'Unable to create listing.']);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 flex items-end md:items-center justify-center p-0 md:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white border border-slate-200 rounded-t-3xl md:rounded-2xl w-full md:max-w-lg max-h-[90dvh] overflow-y-auto shadow-2xl pb-[env(safe-area-inset-bottom)]">
        <div className="pt-2.5 pb-1 flex justify-center md:hidden">
          <span className="w-10 h-1 rounded-full bg-slate-200" />
        </div>
        <div className="px-5 sm:px-6 py-3.5 sm:py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">List a Campus Rental Item</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Inserts into RENTAL_LISTINGS via parameterized SQL
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {errors.length > 0 && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                Please fix the following:
              </div>
              <ul className="list-disc pl-5 space-y-0.5">
                {errors.map((err) => (
                  <li key={err}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Item Title *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., White Lab Coat (Size M)"
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Product Photo Style
            </label>
            <select
              value={imageKind}
              onChange={(e) => setImageKind(e.target.value as RentalListing['image_kind'])}
              className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
            >
              {IMAGE_PRESETS.map((p) => (
                <option key={p.kind} value={p.kind}>
                  {p.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-semibold text-slate-700">
              Upload Item Photo <span className="font-normal text-slate-400">(Optional)</span>
            </label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageSelect}
              className="hidden"
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              onChange={handleImageSelect}
              className="hidden"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-indigo-600" />
                Upload Photo
              </button>
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-xs font-semibold text-indigo-700 transition-colors"
              >
                <Camera className="w-3.5 h-3.5" />
                Use Camera
              </button>
              {customImageUrl && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomImageUrl(null);
                    setImageError(null);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove
                </button>
              )}
            </div>
            {customImageUrl && (
              <div className="w-28 h-20 rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                <img
                  src={customImageUrl}
                  alt="Uploaded listing preview"
                  className="w-full h-full object-cover"
                />
              </div>
            )}
            {imageError && (
              <p className="text-[11px] font-medium text-rose-600">{imageError}</p>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Pickup Notes / Description
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Mention edition, condition quirks, or exam hours availability."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as ProblemCategory)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white text-slate-900"
              >
                {(Object.keys(PROBLEM_CATEGORY_LABELS) as ProblemCategory[]).map((key) => (
                  <option key={key} value={key}>
                    {PROBLEM_CATEGORY_LABELS[key]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Duration</label>
              <select
                value={durationType}
                onChange={(e) => setDurationType(e.target.value as DurationType)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm bg-white text-slate-900"
              >
                <option value="HOURLY">Hourly</option>
                <option value="DAILY">1 Day</option>
                <option value="WEEKLY">Weekly</option>
                <option value="EVENT_PASS">Event Pass</option>
                <option value="SEMESTER_PASS">Semester</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Price (₹) *</label>
              <input
                type="number"
                min={1}
                step="1"
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono text-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Deposit (₹) *</label>
              <input
                type="number"
                min={0}
                step="10"
                required
                value={deposit}
                onChange={(e) => setDeposit(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm font-mono text-slate-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Hostel</label>
              <select
                value={hostelBlock}
                onChange={(e) => setHostelBlock(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs bg-white text-slate-900"
              >
                {HOSTEL_BLOCKS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Size</label>
              <select
                value={size}
                onChange={(e) => setSize(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs bg-white text-slate-900"
              >
                {['Standard', 'S', 'M', 'L', 'XL'].map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Condition</label>
              <select
                value={condition}
                onChange={(e) =>
                  setCondition(e.target.value as 'New' | 'Like New' | 'Good' | 'Functional')
                }
                className="w-full rounded-xl border border-slate-200 px-2.5 py-2 text-xs bg-white text-slate-900"
              >
                <option value="New">New</option>
                <option value="Like New">Like New</option>
                <option value="Good">Good</option>
                <option value="Functional">Functional</option>
              </select>
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={urgentPickup}
              onChange={(e) => setUrgentPickup(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600"
            />
            Ready for Urgent Pickup (within 20 mins)
          </label>

          <div className="pt-3 border-t border-slate-100 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 rounded-xl"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-400 rounded-xl shadow-sm"
            >
              {saving ? 'Publishing...' : 'Publish Listing'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
