import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'buyer' | 'vendor' | 'admin';
export type VendorRequestStatus = 'none' | 'pending' | 'approved' | 'revoked';
export type BusinessType =
  | 'retailer'
  | 'restaurant'
  | 'mandi_vendor'
  | 'wholesaler'
  | 'caterer'
  | 'individual';

export type ProductCategory =
  | 'Leafy Greens'
  | 'Roots & Tubers'
  | 'Tomatoes & Peppers'
  | 'Onions & Alliums'
  | 'Gourds & Squash'
  | 'Crucifers & Pods';

export type ProductGrade =
  | 'A+ Export'
  | 'Grade A Mandi'
  | 'Organic Certified'
  | 'Farm Fresh';

export type WholesaleUnit = 'kg' | 'crate' | 'quintal';

export type DeliverySlot =
  | '04:00 AM - 06:00 AM'
  | '06:00 AM - 08:00 AM'
  | '08:00 AM - 10:00 AM'
  | '02:00 PM - 04:00 PM';

export type PaymentMethod = 'cod' | 'upi_on_delivery' | 'wholesale_credit';
export type PaymentStatus = 'pending' | 'verified' | 'failed';
export type OrderStatus =
  | 'placed'
  | 'confirmed'
  | 'packed'
  | 'dispatched'
  | 'delivered'
  | 'cancelled';

export type SiteAssetType = 'slideshow' | 'video' | 'story';

export type AuditAction =
  | 'product_create'
  | 'product_update'
  | 'product_delete'
  | 'stock_restock'
  | 'order_status_change'
  | 'payment_verified'
  | 'vendor_granted'
  | 'vendor_revoked'
  | 'admin_granted'
  | 'admin_revoked'
  | 'site_asset_change';

export interface UserProfile {
  uid: string;
  fullName: string;
  email: string;
  phone?: string;
  businessName?: string;
  businessType?: BusinessType;
  address?: string;
  city?: string;
  gstNumber?: string;
  role: UserRole;
  vendorRequestStatus: VendorRequestStatus;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface VendorRecord {
  uid: string;
  email: string;
  fullName: string;
  businessName?: string;
  approvedBy: string;
  active: boolean;
  createdAt?: Timestamp | Date | null;
}

export interface AdminRecord {
  uid: string;
  email: string;
  fullName: string;
  businessName?: string;
  grantedBy: string;
  active: boolean;
  createdAt?: Timestamp | Date | null;
}

export interface Product {
  id: string;
  name: string;
  variety?: string;
  category: ProductCategory;
  origin: string;
  grade: ProductGrade;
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
  isAvailable: boolean;
  lastOrderNumber?: string;
  vendorUid: string;
  vendorName: string;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface CartItem {
  productId: string;
  unit: WholesaleUnit;
  quantity: number;
}

export interface OrderItem {
  productId: string;
  productName: string;
  unit: WholesaleUnit;
  quantity: number;
  totalKg: number;
  unitPriceInr: number;
  discountPct: number;
  lineTotalInr: number;
}

export interface BuyerDetails {
  fullName: string;
  phone: string;
  email: string;
  businessName?: string;
  address: string;
  city: string;
  gstNumber?: string;
}

export interface Order {
  id: string;
  orderNumber: string;
  isGuest: boolean;
  buyerUid: string | null;
  buyerDetails: BuyerDetails;
  items: OrderItem[];
  subtotalInr: number;
  bulkSavingsInr: number;
  deliveryFeeInr: number;
  totalInr: number;
  totalKg: number;
  deliveryDate: string;
  deliverySlot: DeliverySlot;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  paymentReference?: string;
  status: OrderStatus;
  notes?: string;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface OrderTracking {
  orderId: string;
  orderNumber: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  deliveryDate: string;
  deliverySlot: DeliverySlot;
  itemCount: number;
  totalKg: number;
  totalInr: number;
  updatedAt?: Timestamp | Date | null;
}

export interface SiteAsset {
  id: string;
  assetType: SiteAssetType;
  title: string;
  subtitle?: string;
  mediaUrl: string;
  posterUrl?: string;
  ctaLabel?: string;
  tag?: string;
  durationLabel?: string;
  sortOrder: number;
  isActive: boolean;
  createdBy: string;
  createdAt?: Timestamp | Date | null;
  updatedAt?: Timestamp | Date | null;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: AuditAction;
  targetCollection: string;
  targetId: string;
  summary: string;
  createdAt?: Timestamp | Date | null;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}
