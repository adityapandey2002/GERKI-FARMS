import type {
  BuyerDetails,
  CartItem,
  Order,
  OrderItem,
  OrderStatus,
  Product,
  ProductCategory,
  SiteAssetType,
  WholesaleUnit,
} from '../types';

export const PRODUCT_CATEGORIES: ProductCategory[] = [
  'Leafy Greens',
  'Roots & Tubers',
  'Tomatoes & Peppers',
  'Onions & Alliums',
  'Gourds & Squash',
  'Crucifers & Pods',
];

export const DELIVERY_SLOTS = [
  '04:00 AM - 06:00 AM',
  '06:00 AM - 08:00 AM',
  '08:00 AM - 10:00 AM',
  '02:00 PM - 04:00 PM',
] as const;

export const FREE_DELIVERY_THRESHOLD_INR = 2500;
export const STANDARD_DELIVERY_FEE_INR = 120;
export const CRITICAL_STOCK_THRESHOLD_KG = 20;

export function isCriticalLowStock(product: Pick<Product, 'isAvailable' | 'stockKg'>): boolean {
  return product.isAvailable && product.stockKg > 0 && product.stockKg < CRITICAL_STOCK_THRESHOLD_KG;
}

export function formatInr(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(safe);
}

export function sanitizeText(value: string, maxLength: number): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

export const MAX_COMPRESSED_IMAGE_DATA_URL_LENGTH = 300_000;

export function isSafeAssetUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 500) return false;
  if (trimmed.startsWith('/src/assets/images/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafeCompressedImageDataUrl(url: string): boolean {
  const trimmed = url.trim();
  if (trimmed.length < 30 || trimmed.length > MAX_COMPRESSED_IMAGE_DATA_URL_LENGTH) {
    return false;
  }
  return /^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed);
}

export function isSafeSiteImageUrl(url: string): boolean {
  return isSafeAssetUrl(url) || isSafeCompressedImageDataUrl(url);
}

export function getEmbedVideoUrl(url: string): { kind: 'iframe' | 'video' | 'invalid'; src: string } {
  if (!isSafeAssetUrl(url)) {
    return { kind: 'invalid', src: '' };
  }
  const trimmed = url.trim();
  // YouTube watch or short links -> safe nocookie embed
  const ytWatch = trimmed.match(/^https:\/\/(?:www\.)?youtube\.com\/watch\?v=([a-zA-Z0-9_-]{11})/);
  if (ytWatch) {
    return { kind: 'iframe', src: `https://www.youtube-nocookie.com/embed/${ytWatch[1]}?rel=0` };
  }
  const ytShort = trimmed.match(/^https:\/\/youtu\.be\/([a-zA-Z0-9_-]{11})/);
  if (ytShort) {
    return { kind: 'iframe', src: `https://www.youtube-nocookie.com/embed/${ytShort[1]}?rel=0` };
  }
  const ytEmbed = trimmed.match(/^https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/([a-zA-Z0-9_-]{11})/);
  if (ytEmbed) {
    return { kind: 'iframe', src: `https://www.youtube-nocookie.com/embed/${ytEmbed[1]}?rel=0` };
  }
  const vimeo = trimmed.match(/^https:\/\/(?:www\.)?vimeo\.com\/(\d+)/);
  if (vimeo) {
    return { kind: 'iframe', src: `https://player.vimeo.com/video/${vimeo[1]}` };
  }
  if (/\.(mp4|webm|ogg)(\?.*)?$/i.test(trimmed)) {
    return { kind: 'video', src: trimmed };
  }
  return { kind: 'invalid', src: '' };
}

export function getUnitWeightKg(product: Product, unit: WholesaleUnit): number {
  if (unit === 'crate') return product.crateWeightKg;
  if (unit === 'quintal') return product.quintalWeightKg;
  return 1;
}

export function getUnitDiscountPct(product: Product, unit: WholesaleUnit): number {
  if (unit === 'crate') return product.crateDiscountPct;
  if (unit === 'quintal') return product.quintalDiscountPct;
  return 0;
}

export function getUnitEffectivePrice(product: Product, unit: WholesaleUnit): {
  weightKg: number;
  basePriceInr: number;
  discountPct: number;
  finalUnitPriceInr: number;
  effectivePerKgInr: number;
  savingsPerUnitInr: number;
} {
  const weightKg = getUnitWeightKg(product, unit);
  const discountPct = getUnitDiscountPct(product, unit);
  const basePriceInr = Math.round(product.pricePerKg * weightKg);
  const finalUnitPriceInr = Math.max(1, Math.round(basePriceInr * (1 - discountPct / 100)));
  const savingsPerUnitInr = Math.max(0, basePriceInr - finalUnitPriceInr);
  const effectivePerKgInr = Number((finalUnitPriceInr / weightKg).toFixed(2));
  return {
    weightKg,
    basePriceInr,
    discountPct,
    finalUnitPriceInr,
    effectivePerKgInr,
    savingsPerUnitInr,
  };
}

export function calculateLineItem(
  product: Product,
  unit: WholesaleUnit,
  quantity: number
): OrderItem & { baseLineTotalInr: number; lineSavingsInr: number } {
  const safeQty = Math.max(1, Math.min(500, Math.floor(quantity)));
  const pricing = getUnitEffectivePrice(product, unit);
  const totalKg = pricing.weightKg * safeQty;
  const baseLineTotalInr = pricing.basePriceInr * safeQty;
  const lineTotalInr = pricing.finalUnitPriceInr * safeQty;
  const lineSavingsInr = Math.max(0, baseLineTotalInr - lineTotalInr);

  return {
    productId: product.id,
    productName: product.name,
    unit,
    quantity: safeQty,
    totalKg,
    unitPriceInr: pricing.finalUnitPriceInr,
    discountPct: pricing.discountPct,
    lineTotalInr,
    baseLineTotalInr,
    lineSavingsInr,
  };
}

export function calculateCartSummary(cart: CartItem[], products: Product[]): {
  items: (OrderItem & { baseLineTotalInr: number; lineSavingsInr: number; stockKg: number; imageUrl: string })[];
  subtotalInr: number;
  bulkSavingsInr: number;
  deliveryFeeInr: number;
  totalInr: number;
  totalKg: number;
  hasStockIssue: boolean;
} {
  const productMap = new Map(products.map((p) => [p.id, p]));
  const items: (OrderItem & {
    baseLineTotalInr: number;
    lineSavingsInr: number;
    stockKg: number;
    imageUrl: string;
  })[] = [];

  let subtotalInr = 0;
  let bulkSavingsInr = 0;
  let totalKg = 0;
  let hasStockIssue = false;

  for (const cartEntry of cart) {
    const product = productMap.get(cartEntry.productId);
    if (!product) continue;
    const computed = calculateLineItem(product, cartEntry.unit, cartEntry.quantity);
    if (!product.isAvailable || computed.totalKg > product.stockKg) {
      hasStockIssue = true;
    }
    subtotalInr += computed.lineTotalInr;
    bulkSavingsInr += computed.lineSavingsInr;
    totalKg += computed.totalKg;
    items.push({
      ...computed,
      stockKg: product.stockKg,
      imageUrl: product.imageUrl,
    });
  }

  const deliveryFeeInr =
    items.length === 0 ? 0 : subtotalInr >= FREE_DELIVERY_THRESHOLD_INR ? 0 : STANDARD_DELIVERY_FEE_INR;
  const totalInr = subtotalInr + deliveryFeeInr;

  return {
    items,
    subtotalInr,
    bulkSavingsInr,
    deliveryFeeInr,
    totalInr,
    totalKg,
    hasStockIssue,
  };
}

export function generateOrderNumber(): string {
  const year = new Date().getFullYear();
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  const randomValues =
    typeof crypto !== 'undefined' && crypto.getRandomValues
      ? crypto.getRandomValues(new Uint32Array(6))
      : Array.from({ length: 6 }, () => Math.floor(Math.random() * 100000));
  for (let i = 0; i < 6; i++) {
    suffix += alphabet[randomValues[i] % alphabet.length];
  }
  return `GF-${year}-${suffix}`;
}

export function validatePasswordStrength(password: string): {
  valid: boolean;
  score: number;
  errors: string[];
} {
  const errors: string[] = [];
  if (password.length < 8) errors.push('Use at least 8 characters');
  if (!/[A-Z]/.test(password)) errors.push('Include an uppercase letter');
  if (!/[a-z]/.test(password)) errors.push('Include a lowercase letter');
  if (!/[0-9]/.test(password)) errors.push('Include at least one number');
  const score = 4 - errors.length;
  return { valid: errors.length === 0, score, errors };
}

export function validateCheckoutBuyer(details: BuyerDetails): string[] {
  const errors: string[] = [];
  if (sanitizeText(details.fullName, 100).length < 2) {
    errors.push('Full name must be at least 2 characters.');
  }
  const phoneDigits = details.phone.replace(/[^\d+]/g, '');
  if (!/^\+?\d{10,15}$/.test(phoneDigits)) {
    errors.push('Enter a valid 10-digit Indian phone number (or international format).');
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email.trim()) || details.email.trim().length > 150) {
    errors.push('Enter a valid email address.');
  }
  if (sanitizeText(details.address, 300).length < 5) {
    errors.push('Delivery address must be at least 5 characters.');
  }
  if (sanitizeText(details.city, 80).length < 2) {
    errors.push('City or mandi market name is required.');
  }
  if (details.gstNumber && details.gstNumber.trim().length > 0) {
    const gst = details.gstNumber.trim().toUpperCase();
    if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(gst)) {
      errors.push('GSTIN format looks invalid (expected 15-character Indian GSTIN).');
    }
  }
  return errors;
}

export function validateProductPayload(input: {
  name: string;
  origin: string;
  pricePerKg: number;
  crateWeightKg: number;
  crateDiscountPct: number;
  quintalWeightKg: number;
  quintalDiscountPct: number;
  stockKg: number;
  lowStockThresholdKg: number;
  minOrderKg: number;
  imageUrl: string;
  description: string;
}): string[] {
  const errors: string[] = [];
  if (sanitizeText(input.name, 100).length < 2) errors.push('Product name must be at least 2 characters.');
  if (sanitizeText(input.origin, 80).length < 2) errors.push('Farm origin must be at least 2 characters.');
  if (!Number.isFinite(input.pricePerKg) || input.pricePerKg < 1 || input.pricePerKg > 10000) {
    errors.push('Base price per kg must be between ₹1 and ₹10,000.');
  }
  if (!Number.isFinite(input.crateWeightKg) || input.crateWeightKg < 5 || input.crateWeightKg > 50) {
    errors.push('Crate weight must be between 5 kg and 50 kg.');
  }
  if (!Number.isFinite(input.crateDiscountPct) || input.crateDiscountPct < 0 || input.crateDiscountPct > 50) {
    errors.push('Crate discount must be between 0% and 50%.');
  }
  if (!Number.isFinite(input.quintalWeightKg) || input.quintalWeightKg < 50 || input.quintalWeightKg > 200) {
    errors.push('Quintal weight must be between 50 kg and 200 kg.');
  }
  if (!Number.isFinite(input.quintalDiscountPct) || input.quintalDiscountPct < 0 || input.quintalDiscountPct > 60) {
    errors.push('Quintal discount must be between 0% and 60%.');
  }
  if (!Number.isFinite(input.stockKg) || input.stockKg < 0 || input.stockKg > 1000000) {
    errors.push('Stock volume must be between 0 and 1,000,000 kg.');
  }
  if (!Number.isFinite(input.lowStockThresholdKg) || input.lowStockThresholdKg < 0 || input.lowStockThresholdKg > 100000) {
    errors.push('Low-stock threshold must be between 0 and 100,000 kg.');
  }
  if (!Number.isFinite(input.minOrderKg) || input.minOrderKg < 1 || input.minOrderKg > 1000) {
    errors.push('Minimum order must be between 1 kg and 1,000 kg.');
  }
  if (!isSafeAssetUrl(input.imageUrl)) {
    errors.push('Image URL must use https:// or a verified GerkiFarms studio asset.');
  }
  if (sanitizeText(input.description, 500).length < 5) {
    errors.push('Description must be at least 5 characters.');
  }
  return errors;
}

export function validateSiteAssetPayload(input: {
  assetType: SiteAssetType;
  title: string;
  mediaUrl: string;
  posterUrl?: string;
  sortOrder: number;
}): string[] {
  const errors: string[] = [];
  if (!['slideshow', 'video', 'story'].includes(input.assetType)) {
    errors.push('Invalid site asset type.');
  }
  if (sanitizeText(input.title, 120).length < 2) {
    errors.push('Title must be at least 2 characters.');
  }
  if (input.assetType === 'video') {
    if (!isSafeAssetUrl(input.mediaUrl) || getEmbedVideoUrl(input.mediaUrl).kind === 'invalid') {
      errors.push('Video URL must be a valid HTTPS YouTube, Vimeo, or direct .mp4/.webm stream.');
    }
  } else if (!isSafeSiteImageUrl(input.mediaUrl)) {
    errors.push(
      'Image must be a compressed upload (JPG/PNG/WebP), an https:// link, or a built-in GerkiFarms studio photo.'
    );
  }
  if (input.posterUrl && input.posterUrl.trim() !== '' && !isSafeSiteImageUrl(input.posterUrl)) {
    errors.push(
      'Poster image must be a compressed upload (JPG/PNG/WebP), an https:// link, or a built-in GerkiFarms studio photo.'
    );
  }
  if (!Number.isFinite(input.sortOrder) || input.sortOrder < 0 || input.sortOrder > 1000) {
    errors.push('Sort order must be between 0 and 1000.');
  }
  return errors;
}

export function isValidStatusTransition(prev: OrderStatus, next: OrderStatus): boolean {
  if (prev === next) return true;
  if (prev === 'delivered' || prev === 'cancelled') return false;
  const allowed: Record<OrderStatus, OrderStatus[]> = {
    placed: ['confirmed', 'cancelled'],
    confirmed: ['packed', 'cancelled'],
    packed: ['dispatched', 'cancelled'],
    dispatched: ['delivered'],
    delivered: [],
    cancelled: [],
  };
  return allowed[prev].includes(next);
}

export function getNextOrderStatus(current: OrderStatus): OrderStatus | null {
  switch (current) {
    case 'placed':
      return 'confirmed';
    case 'confirmed':
      return 'packed';
    case 'packed':
      return 'dispatched';
    case 'dispatched':
      return 'delivered';
    default:
      return null;
  }
}

export function toDateObject(value: unknown): Date {
  if (!value) return new Date();
  if (value instanceof Date) return value;
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate();
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  }
  return new Date();
}

export function getLowStockProducts(products: Product[]): Product[] {
  return products
    .filter((p) => p.stockKg <= p.lowStockThresholdKg)
    .sort((a, b) => a.stockKg - b.stockKg);
}

export interface DailySalesPoint {
  dateKey: string;
  label: string;
  revenueInr: number;
  orders: number;
  volumeKg: number;
}

export function computeDailySalesTrends(orders: Order[], days = 7, referenceDate = new Date()): DailySalesPoint[] {
  const buckets = new Map<string, DailySalesPoint>();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(referenceDate);
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    buckets.set(key, { dateKey: key, label, revenueInr: 0, orders: 0, volumeKg: 0 });
  }

  for (const order of orders) {
    if (order.status === 'cancelled') continue;
    const d = toDateObject(order.createdAt);
    const key = d.toISOString().slice(0, 10);
    const bucket = buckets.get(key);
    if (bucket) {
      bucket.revenueInr += order.totalInr;
      bucket.orders += 1;
      bucket.volumeKg += order.totalKg;
    }
  }

  return Array.from(buckets.values());
}

export interface CategoryStockPoint {
  category: string;
  stockKg: number;
  lowStockCount: number;
  skuCount: number;
}

export function computeCategoryStockHealth(products: Product[]): CategoryStockPoint[] {
  const map = new Map<string, CategoryStockPoint>();
  for (const category of PRODUCT_CATEGORIES) {
    map.set(category, { category, stockKg: 0, lowStockCount: 0, skuCount: 0 });
  }
  for (const product of products) {
    const entry = map.get(product.category) ?? {
      category: product.category,
      stockKg: 0,
      lowStockCount: 0,
      skuCount: 0,
    };
    entry.stockKg += product.stockKg;
    entry.skuCount += 1;
    if (product.stockKg <= product.lowStockThresholdKg) {
      entry.lowStockCount += 1;
    }
    map.set(product.category, entry);
  }
  return Array.from(map.values()).filter((item) => item.skuCount > 0);
}
