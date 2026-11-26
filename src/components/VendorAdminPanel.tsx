import React, { useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Edit2,
  FileText,
  Images,
  Package,
  Plus,
  PlusCircle,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ADMIN_EMAIL, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  computeCategoryStockHealth,
  computeDailySalesTrends,
  formatInr,
  getLowStockProducts,
  getNextOrderStatus,
  PRODUCT_CATEGORIES,
  sanitizeText,
  toDateObject,
  validateProductPayload,
} from '../lib/pricingAndSecurity';
import { STARTER_PRODUCTS, STUDIO_IMAGE_PRESETS } from '../lib/seedData';
import type {
  AdminRecord,
  AuditAction,
  AuditLog,
  Order,
  OrderStatus,
  Product,
  ProductCategory,
  ProductGrade,
  SiteAsset,
  UserProfile,
  VendorRecord,
} from '../types';
import { ResilientImage } from './ResilientImage';
import { SiteAssetsManager } from './SiteAssetsManager';

interface VendorAdminPanelProps {
  products: Product[];
  orders: Order[];
  siteAssets: SiteAsset[];
  auditLogs: AuditLog[];
  allUsers: UserProfile[];
  vendorRecords: VendorRecord[];
  adminRecords: AdminRecord[];
  currentUser: UserProfile;
  isAdmin: boolean;
  onInspectInvoice: (order: Order) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

type AdminTab = 'analytics' | 'inventory' | 'register' | 'orders' | 'assets' | 'security';

const EMPTY_PRODUCT_FORM = {
  name: '',
  variety: '',
  category: 'Tomatoes & Peppers' as ProductCategory,
  origin: 'Gerki Valley Farms',
  grade: 'Grade A Mandi' as ProductGrade,
  pricePerKg: 40,
  crateWeightKg: 20,
  crateDiscountPct: 6,
  quintalWeightKg: 100,
  quintalDiscountPct: 12,
  stockKg: 300,
  lowStockThresholdKg: 80,
  minOrderKg: 5,
  imageUrl: STUDIO_IMAGE_PRESETS[2].url as string,
  description: '',
  isAvailable: true,
};

export const VendorAdminPanel: React.FC<VendorAdminPanelProps> = ({
  products,
  orders,
  siteAssets,
  auditLogs,
  allUsers,
  vendorRecords,
  adminRecords,
  currentUser,
  isAdmin,
  onInspectInvoice,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('analytics');
  const [trendDays, setTrendDays] = useState<7 | 14 | 30>(7);
  const [invSearch, setInvSearch] = useState('');
  const [orderFilter, setOrderFilter] = useState<'all' | OrderStatus>('all');
  const [customRestockMap, setCustomRestockMap] = useState<Record<string, string>>({});
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [productForm, setProductForm] = useState(EMPTY_PRODUCT_FORM);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [savingProduct, setSavingProduct] = useState(false);
  const [seedingCatalog, setSeedingCatalog] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmSuperadminUid, setConfirmSuperadminUid] = useState<string | null>(null);
  const [confirmRevokeAdminUid, setConfirmRevokeAdminUid] = useState<string | null>(null);

  const logAudit = async (
    action: AuditAction,
    targetCollection: string,
    targetId: string,
    summary: string
  ) => {
    try {
      await addDoc(collection(db, 'auditLogs'), {
        actorUid: currentUser.uid,
        actorEmail: sanitizeText(currentUser.email, 150),
        action,
        targetCollection: sanitizeText(targetCollection, 40),
        targetId: sanitizeText(targetId, 128),
        summary: sanitizeText(summary, 300),
        createdAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking audit write fallback
    }
  };

  // Analytics derived client-side (zero extra Firestore reads)
  const lowStockProducts = useMemo(() => getLowStockProducts(products), [products]);
  const dailyTrends = useMemo(
    () => computeDailySalesTrends(orders, trendDays),
    [orders, trendDays]
  );
  const categoryStock = useMemo(() => computeCategoryStockHealth(products), [products]);

  const kpis = useMemo(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    let todayRevenue = 0;
    let totalRevenue = 0;
    let pendingOrders = 0;
    for (const ord of orders) {
      if (ord.status !== 'cancelled') {
        totalRevenue += ord.totalInr;
        if (toDateObject(ord.createdAt).toISOString().slice(0, 10) === todayKey) {
          todayRevenue += ord.totalInr;
        }
      }
      if (['placed', 'confirmed', 'packed'].includes(ord.status)) {
        pendingOrders += 1;
      }
    }
    const totalStockKg = products.reduce((sum, p) => sum + p.stockKg, 0);
    return {
      todayRevenue,
      totalRevenue,
      pendingOrders,
      totalStockKg,
      lowStockCount: lowStockProducts.length,
    };
  }, [orders, products, lowStockProducts.length]);

  const filteredInventory = useMemo(() => {
    const q = invSearch.trim().toLowerCase();
    return products
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q) ||
          p.origin.toLowerCase().includes(q)
      )
      .sort((a, b) => a.stockKg - b.stockKg);
  }, [products, invSearch]);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => orderFilter === 'all' || o.status === orderFilter);
  }, [orders, orderFilter]);

  const activeVendorSet = useMemo(
    () => new Set(vendorRecords.filter((v) => v.active).map((v) => v.uid)),
    [vendorRecords]
  );

  const activeAdminSet = useMemo(
    () => new Set(adminRecords.filter((a) => a.active).map((a) => a.uid)),
    [adminRecords]
  );

  const handleSeedStarterProducts = async () => {
    setSeedingCatalog(true);
    try {
      for (const item of STARTER_PRODUCTS) {
        const ref = await addDoc(collection(db, 'products'), {
          ...item,
          vendorUid: currentUser.uid,
          vendorName: sanitizeText(currentUser.businessName || currentUser.fullName || 'GerkiFarms', 100),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await logAudit('product_create', 'products', ref.id, `Seeded starter lot: ${item.name}`);
      }
      onNotify('success', 'Loaded 8 starter GerkiFarms vegetable lots to live Firestore.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'products');
    } finally {
      setSeedingCatalog(false);
    }
  };

  const handleQuickRestock = async (product: Product, addKg: number) => {
    if (!Number.isFinite(addKg) || addKg <= 0) return;
    const nextStock = Math.min(1000000, product.stockKg + Math.round(addKg));
    setBusyId(product.id);
    try {
      await updateDoc(doc(db, 'products', product.id), {
        stockKg: nextStock,
        isAvailable: nextStock > 0,
        updatedAt: serverTimestamp(),
      });
      await logAudit(
        'stock_restock',
        'products',
        product.id,
        `Restocked ${product.name}: +${Math.round(addKg)} kg (now ${nextStock} kg)`
      );
      setCustomRestockMap((prev) => ({ ...prev, [product.id]: '' }));
      onNotify('success', `Restocked ${product.name}`, `Stock updated to ${nextStock} kg.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `products/${product.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleProductAvailability = async (product: Product) => {
    setBusyId(product.id);
    try {
      await updateDoc(doc(db, 'products', product.id), {
        isAvailable: !product.isAvailable,
        updatedAt: serverTimestamp(),
      });
      await logAudit(
        'product_update',
        'products',
        product.id,
        `Marked ${product.name} as ${!product.isAvailable ? 'Available' : 'Paused'}`
      );
      onNotify('info', `${product.name} is now ${!product.isAvailable ? 'live' : 'paused'}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `products/${product.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteProduct = async (product: Product) => {
    setBusyId(product.id);
    try {
      await deleteDoc(doc(db, 'products', product.id));
      await logAudit('product_delete', 'products', product.id, `Deleted product: ${product.name}`);
      onNotify('info', `Deleted ${product.name} from catalog.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `products/${product.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const startEditProduct = (product: Product) => {
    setEditingProductId(product.id);
    setFormErrors([]);
    setProductForm({
      name: product.name,
      variety: product.variety || '',
      category: product.category,
      origin: product.origin,
      grade: product.grade,
      pricePerKg: product.pricePerKg,
      crateWeightKg: product.crateWeightKg,
      crateDiscountPct: product.crateDiscountPct,
      quintalWeightKg: product.quintalWeightKg,
      quintalDiscountPct: product.quintalDiscountPct,
      stockKg: product.stockKg,
      lowStockThresholdKg: product.lowStockThresholdKg,
      minOrderKg: product.minOrderKg,
      imageUrl: product.imageUrl,
      description: product.description,
      isAvailable: product.isAvailable,
    });
    setActiveTab('register');
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErrors([]);

    const validation = validateProductPayload({
      name: productForm.name,
      origin: productForm.origin,
      pricePerKg: Number(productForm.pricePerKg),
      crateWeightKg: Number(productForm.crateWeightKg),
      crateDiscountPct: Number(productForm.crateDiscountPct),
      quintalWeightKg: Number(productForm.quintalWeightKg),
      quintalDiscountPct: Number(productForm.quintalDiscountPct),
      stockKg: Number(productForm.stockKg),
      lowStockThresholdKg: Number(productForm.lowStockThresholdKg),
      minOrderKg: Number(productForm.minOrderKg),
      imageUrl: productForm.imageUrl,
      description: productForm.description,
    });

    if (validation.length > 0) {
      setFormErrors(validation);
      return;
    }

    setSavingProduct(true);
    const payload = {
      name: sanitizeText(productForm.name, 100),
      variety: sanitizeText(productForm.variety, 80),
      category: productForm.category,
      origin: sanitizeText(productForm.origin, 80),
      grade: productForm.grade,
      pricePerKg: Number(productForm.pricePerKg),
      crateWeightKg: Number(productForm.crateWeightKg),
      crateDiscountPct: Number(productForm.crateDiscountPct),
      quintalWeightKg: Number(productForm.quintalWeightKg),
      quintalDiscountPct: Number(productForm.quintalDiscountPct),
      stockKg: Number(productForm.stockKg),
      lowStockThresholdKg: Number(productForm.lowStockThresholdKg),
      minOrderKg: Number(productForm.minOrderKg),
      imageUrl: productForm.imageUrl.trim().slice(0, 500),
      description: sanitizeText(productForm.description, 500),
      isAvailable: productForm.isAvailable && Number(productForm.stockKg) > 0,
      updatedAt: serverTimestamp(),
    };

    try {
      if (editingProductId) {
        await updateDoc(doc(db, 'products', editingProductId), payload);
        await logAudit(
          'product_update',
          'products',
          editingProductId,
          `Updated ${payload.name} (₹${payload.pricePerKg}/kg, ${payload.stockKg} kg)`
        );
        onNotify('success', `Updated "${payload.name}" across all connected storefronts.`);
      } else {
        const ref = await addDoc(collection(db, 'products'), {
          ...payload,
          vendorUid: currentUser.uid,
          vendorName: sanitizeText(
            currentUser.businessName || currentUser.fullName || 'GerkiFarms',
            100
          ),
          createdAt: serverTimestamp(),
        });
        await logAudit(
          'product_create',
          'products',
          ref.id,
          `Registered new vegetable: ${payload.name} at ₹${payload.pricePerKg}/kg`
        );
        onNotify('success', `Registered "${payload.name}" in live GerkiFarms catalog.`);
      }
      setEditingProductId(null);
      setProductForm(EMPTY_PRODUCT_FORM);
      setActiveTab('inventory');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'products');
    } finally {
      setSavingProduct(false);
    }
  };

  const handleAdvanceOrderStatus = async (order: Order, nextStatus: OrderStatus) => {
    setBusyId(order.id);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', order.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'orderTracking', order.orderNumber), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await logAudit(
        'order_status_change',
        'orders',
        order.id,
        `Order ${order.orderNumber}: ${order.status} → ${nextStatus}`
      );
      onNotify('success', `Order ${order.orderNumber} marked as ${nextStatus}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleVerifyPayment = async (order: Order) => {
    setBusyId(order.id);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', order.id), {
        paymentStatus: 'verified',
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'orderTracking', order.orderNumber), {
        paymentStatus: 'verified',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await logAudit(
        'payment_verified',
        'orders',
        order.id,
        `Verified payment (${formatInr(order.totalInr)}) for ${order.orderNumber}`
      );
      onNotify('success', `Payment verified for ${order.orderNumber}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleGrantVendor = async (targetUser: UserProfile) => {
    if (!isAdmin) return;
    setBusyId(targetUser.uid);
    try {
      await setDoc(doc(db, 'vendors', targetUser.uid), {
        uid: targetUser.uid,
        email: targetUser.email,
        fullName: targetUser.fullName,
        businessName: targetUser.businessName || '',
        approvedBy: currentUser.email,
        active: true,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'users', targetUser.uid), {
        role: 'vendor',
        vendorRequestStatus: 'approved',
        updatedAt: serverTimestamp(),
      });
      await logAudit(
        'vendor_granted',
        'vendors',
        targetUser.uid,
        `Granted vendor panel access to ${targetUser.email}`
      );
      onNotify('success', `Approved ${targetUser.fullName} as GerkiFarms Vendor.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `vendors/${targetUser.uid}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeVendor = async (targetUser: UserProfile) => {
    if (!isAdmin) return;
    setBusyId(targetUser.uid);
    try {
      await deleteDoc(doc(db, 'vendors', targetUser.uid));
      await updateDoc(doc(db, 'users', targetUser.uid), {
        role: 'buyer',
        vendorRequestStatus: 'revoked',
        updatedAt: serverTimestamp(),
      });
      await logAudit(
        'vendor_revoked',
        'vendors',
        targetUser.uid,
        `Revoked vendor panel access for ${targetUser.email}`
      );
      onNotify('info', `Revoked vendor access for ${targetUser.fullName}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `vendors/${targetUser.uid}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleGrantSuperadmin = async (targetUser: UserProfile) => {
    if (!isAdmin) return;
    setBusyId(targetUser.uid);
    try {
      await setDoc(doc(db, 'admins', targetUser.uid), {
        uid: targetUser.uid,
        email: sanitizeText(targetUser.email, 150),
        fullName: sanitizeText(targetUser.fullName, 100),
        businessName: sanitizeText(targetUser.businessName || '', 120),
        grantedBy: sanitizeText(currentUser.email, 150),
        active: true,
        createdAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'users', targetUser.uid), {
        role: 'admin',
        vendorRequestStatus: 'approved',
        updatedAt: serverTimestamp(),
      });
      await logAudit(
        'admin_granted',
        'admins',
        targetUser.uid,
        `Granted Superadmin access to ${targetUser.email}`
      );
      setConfirmSuperadminUid(null);
      onNotify(
        'success',
        `Granted Superadmin access to ${targetUser.fullName}.`,
        'They can sign in via Email & Password (verified) or Google.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admins/${targetUser.uid}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeSuperadmin = async (targetUser: UserProfile) => {
    if (!isAdmin) return;
    if (
      targetUser.uid === currentUser.uid ||
      targetUser.email.toLowerCase() === ADMIN_EMAIL
    ) {
      return;
    }
    setBusyId(targetUser.uid);
    try {
      await deleteDoc(doc(db, 'admins', targetUser.uid));
      const remainsVendor = activeVendorSet.has(targetUser.uid);
      await updateDoc(doc(db, 'users', targetUser.uid), {
        role: remainsVendor ? 'vendor' : 'buyer',
        vendorRequestStatus: remainsVendor ? 'approved' : 'none',
        updatedAt: serverTimestamp(),
      });
      await logAudit(
        'admin_revoked',
        'admins',
        targetUser.uid,
        `Revoked Superadmin access for ${targetUser.email}`
      );
      setConfirmRevokeAdminUid(null);
      onNotify('info', `Revoked Superadmin access for ${targetUser.fullName}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `admins/${targetUser.uid}`);
    } finally {
      setBusyId(null);
    }
  };

  const navItems: { id: AdminTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'analytics', label: 'Sales & Analytics', icon: <BarChart3 className="w-4 h-4" /> },
    {
      id: 'inventory',
      label: 'Inventory & Restock',
      icon: <Package className="w-4 h-4" />,
      badge: lowStockProducts.length || undefined,
    },
    { id: 'register', label: editingProductId ? 'Edit Product' : 'Register Product', icon: <PlusCircle className="w-4 h-4" /> },
    {
      id: 'orders',
      label: 'Orders & Payments',
      icon: <ClipboardList className="w-4 h-4" />,
      badge: kpis.pendingOrders || undefined,
    },
    { id: 'assets', label: 'Site Assets', icon: <Images className="w-4 h-4" /> },
    { id: 'security', label: 'Access & Audit Log', icon: <ShieldCheck className="w-4 h-4" /> },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Responsive Sidebar / Horizontal Mobile Tabs */}
      <aside className="lg:col-span-3 bg-white border border-[#E5DED2] rounded-xl p-4 space-y-4 lg:sticky lg:top-20">
        <div className="px-2">
          <p className="text-xs font-medium text-[#C85A32]">
            {isAdmin
              ? currentUser.email.toLowerCase() === ADMIN_EMAIL
                ? 'Superadmin · Primary Owner'
                : 'Superadmin · Delegated Admin'
              : 'Verified Market Vendor'}
          </p>
          <h1 className="font-display text-xl font-semibold text-[#1F2421] truncate">
            GerkiFarms Operations
          </h1>
          <p className="text-xs text-[#5C655E] truncate">{currentUser.email}</p>
        </div>

        <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`min-h-[42px] px-3 py-2 rounded-lg text-xs sm:text-sm font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === item.id
                  ? 'bg-[#1B4332] text-white'
                  : 'text-[#5C655E] hover:bg-[#FAF7F2] hover:text-[#1F2421]'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                {item.icon}
                {item.label}
              </span>
              {item.badge !== undefined && (
                <span
                  className={`font-mono text-[11px] font-semibold tabular-nums ${
                    activeTab === item.id ? 'text-[#95D5B2]' : 'text-[#C85A32]'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          ))}
        </nav>
      </aside>

      {/* Main Operations Viewport */}
      <div className="lg:col-span-9 min-w-0 space-y-6">
        {/* Global Low-Stock Alert Banner */}
        {lowStockProducts.length > 0 && activeTab !== 'assets' && activeTab !== 'security' && (
          <div className="bg-[#FBF1EC] border border-[#C85A32]/35 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#C85A32] shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm">
                <p className="font-semibold text-[#1F2421]">
                  Low-Stock Alert: {lowStockProducts.length} vegetable lot
                  {lowStockProducts.length === 1 ? '' : 's'} below reorder threshold
                </p>
                <p className="text-[#5C655E]">
                  {lowStockProducts
                    .slice(0, 3)
                    .map((p) => `${p.name} (${p.stockKg} kg)`)
                    .join(' · ')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('inventory')}
              className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#C85A32] hover:bg-[#b54d28] text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              Quick Restock
            </button>
          </div>
        )}

        {/* TAB 1: ANALYTICS */}
        {activeTab === 'analytics' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#1F2421]">
                  Daily Sales & Stock Analytics
                </h2>
                <p className="text-xs sm:text-sm text-[#5C655E]">
                  Real-time wholesale performance synced across mobile and desktop checkouts
                </p>
              </div>
              <div className="inline-flex p-1 bg-white border border-[#E5DED2] rounded-lg">
                {([7, 14, 30] as const).map((days) => (
                  <button
                    key={days}
                    type="button"
                    onClick={() => setTrendDays(days)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
                      trendDays === days
                        ? 'bg-[#1B4332] text-white'
                        : 'text-[#5C655E] hover:text-[#1F2421]'
                    }`}
                  >
                    {days}D
                  </button>
                ))}
              </div>
            </div>

            {/* 4-Column KPI Strip */}
            <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="bg-white border border-[#E5DED2] rounded-xl p-5 space-y-1">
                <p className="text-xs text-[#5C655E]">Today’s Sales</p>
                <p className="font-mono text-2xl font-bold text-[#1F2421] tabular-nums">
                  {formatInr(kpis.todayRevenue)}
                </p>
                <p className="text-xs text-[#5C655E] font-mono tabular-nums">
                  Total: {formatInr(kpis.totalRevenue)}
                </p>
              </div>
              <div className="bg-white border border-[#E5DED2] rounded-xl p-5 space-y-1">
                <p className="text-xs text-[#5C655E]">Pending Dispatch</p>
                <p className="font-mono text-2xl font-bold text-[#1B4332] tabular-nums">
                  {kpis.pendingOrders}
                </p>
                <p className="text-xs text-[#5C655E] font-mono tabular-nums">
                  Of {orders.length} total orders
                </p>
              </div>
              <div className="bg-white border border-[#E5DED2] rounded-xl p-5 space-y-1">
                <p className="text-xs text-[#5C655E]">Live Stock Volume</p>
                <p className="font-mono text-2xl font-bold text-[#1F2421] tabular-nums">
                  {kpis.totalStockKg.toLocaleString('en-IN')} kg
                </p>
                <p className="text-xs text-[#5C655E] font-mono tabular-nums">
                  {products.length} active SKUs
                </p>
              </div>
              <div className="bg-white border border-[#E5DED2] rounded-xl p-5 space-y-1">
                <p className="text-xs text-[#5C655E]">Low-Stock Alerts</p>
                <p
                  className={`font-mono text-2xl font-bold tabular-nums ${
                    kpis.lowStockCount > 0 ? 'text-[#C85A32]' : 'text-[#16A34A]'
                  }`}
                >
                  {kpis.lowStockCount}
                </p>
                <p className="text-xs text-[#5C655E]">
                  {kpis.lowStockCount > 0 ? 'Needs restock soon' : 'All lots healthy'}
                </p>
              </div>
            </div>

            {/* Charts */}
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              <div className="xl:col-span-7 bg-white border border-[#E5DED2] rounded-xl p-5 space-y-4 min-w-0">
                <div>
                  <h3 className="text-sm font-semibold text-[#1F2421]">
                    Daily Revenue Trend (₹ · Last {trendDays} Days)
                  </h3>
                  <p className="text-xs text-[#5C655E]">
                    Completed & active wholesale orders excluding cancelled lots
                  </p>
                </div>
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={dailyTrends} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="gerkiRevenueGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#1B4332" stopOpacity={0.28} />
                          <stop offset="95%" stopColor="#1B4332" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E5DED2" />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#5C655E' }} />
                      <YAxis
                        tick={{ fontSize: 11, fill: '#5C655E' }}
                        tickFormatter={(val) => `₹${val}`}
                        width={56}
                      />
                      <Tooltip
                        formatter={(value: unknown) => [formatInr(Number(value || 0)), 'Revenue']}
                        contentStyle={{
                          borderRadius: '8px',
                          borderColor: '#E5DED2',
                          fontSize: '12px',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="revenueInr"
                        stroke="#1B4332"
                        strokeWidth={2}
                        fill="url(#gerkiRevenueGrad)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="xl:col-span-5 bg-white border border-[#E5DED2] rounded-xl p-5 space-y-4 min-w-0">
                <div>
                  <h3 className="text-sm font-semibold text-[#1F2421]">
                    Stock Volume by Category (kg)
                  </h3>
                  <p className="text-xs text-[#5C655E]">Live available produce weight per category</p>
                </div>
                {categoryStock.length === 0 ? (
                  <div className="h-64 flex items-center justify-center text-xs text-[#5C655E]">
                    Register vegetables to view category stock levels.
                  </div>
                ) : (
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={categoryStock}
                        layout="vertical"
                        margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke="#E5DED2" />
                        <XAxis type="number" tick={{ fontSize: 11, fill: '#5C655E' }} />
                        <YAxis
                          type="category"
                          dataKey="category"
                          width={110}
                          tick={{ fontSize: 11, fill: '#1F2421' }}
                        />
                        <Tooltip
                          formatter={(value: unknown) => [`${Number(value || 0)} kg`, 'Available Stock']}
                          contentStyle={{
                            borderRadius: '8px',
                            borderColor: '#E5DED2',
                            fontSize: '12px',
                          }}
                        />
                        <Bar dataKey="stockKg" fill="#C85A32" radius={[0, 6, 6, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: INVENTORY & QUICK RESTOCK */}
        {activeTab === 'inventory' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#1F2421]">
                  Inventory & Quick Restock
                </h2>
                <p className="text-xs sm:text-sm text-[#5C655E]">
                  Instant restock actions, low-stock alerts, and live catalog control
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {products.length === 0 && (
                  <button
                    type="button"
                    disabled={seedingCatalog}
                    onClick={handleSeedStarterProducts}
                    className="min-h-[40px] px-4 py-2 rounded-lg border border-[#1B4332] text-[#1B4332] hover:bg-[#1B4332] hover:text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {seedingCatalog ? 'Loading...' : 'Load Starter 8 Vegetables'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditingProductId(null);
                    setProductForm(EMPTY_PRODUCT_FORM);
                    setActiveTab('register');
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  Register New Vegetable
                </button>
              </div>
            </div>

            <div className="relative max-w-md">
              <Search className="w-4 h-4 text-[#5C655E] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={invSearch}
                onChange={(e) => setInvSearch(e.target.value)}
                placeholder="Filter inventory by vegetable, category, or farm origin..."
                className="w-full min-h-[42px] pl-10 pr-4 py-2 text-sm bg-white border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
              />
            </div>

            {filteredInventory.length === 0 ? (
              <div className="bg-white border border-[#E5DED2] rounded-xl p-10 text-center space-y-3">
                <p className="text-base font-semibold text-[#1F2421]">No vegetables in inventory yet</p>
                <p className="text-xs text-[#5C655E]">
                  Register your first harvest lot or load the 8 starter GerkiFarms vegetables in one
                  click.
                </p>
              </div>
            ) : (
              <div className="bg-white border border-[#E5DED2] rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-[#FAF7F2] border-b border-[#E5DED2] text-[#5C655E] text-xs">
                        <th className="py-3 px-4 font-semibold">Vegetable Lot</th>
                        <th className="py-3 px-3 font-semibold text-right">Base Rate</th>
                        <th className="py-3 px-3 font-semibold text-right">Live Stock</th>
                        <th className="py-3 px-3 font-semibold">Quick Restock</th>
                        <th className="py-3 px-4 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5DED2]">
                      {filteredInventory.map((p) => {
                        const isLow = p.stockKg <= p.lowStockThresholdKg;
                        return (
                          <tr key={p.id} className="hover:bg-[#FAF7F2]/60">
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-3 min-w-[180px]">
                                <div className="w-11 h-11 rounded-lg overflow-hidden border border-[#E5DED2] shrink-0">
                                  <ResilientImage src={p.imageUrl} alt={p.name} />
                                </div>
                                <div className="min-w-0">
                                  <p className="font-semibold text-[#1F2421] truncate">{p.name}</p>
                                  <p className="text-xs text-[#5C655E] truncate">
                                    {p.category} · {p.origin}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <p className="font-semibold text-[#1F2421]">₹{p.pricePerKg}/kg</p>
                              <p className="text-[11px] text-[#5C655E]">
                                -{p.crateDiscountPct}% / -{p.quintalDiscountPct}%
                              </p>
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <p
                                className={`font-semibold ${
                                  p.stockKg === 0
                                    ? 'text-[#DC2626]'
                                    : isLow
                                      ? 'text-[#D97706]'
                                      : 'text-[#16A34A]'
                                }`}
                              >
                                {p.stockKg} kg
                              </p>
                              <p className="text-[11px] text-[#5C655E]">
                                Min alert: {p.lowStockThresholdKg} kg
                              </p>
                            </td>
                            <td className="py-3 px-3">
                              <div className="flex items-center gap-1.5 whitespace-nowrap">
                                <button
                                  type="button"
                                  disabled={busyId === p.id}
                                  onClick={() => handleQuickRestock(p, 20)}
                                  className="px-2.5 py-1.5 rounded-md border border-[#E5DED2] bg-[#FAF7F2] hover:bg-[#1B4332] hover:text-white text-xs font-mono font-medium transition-colors cursor-pointer"
                                >
                                  +20 kg
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === p.id}
                                  onClick={() => handleQuickRestock(p, 100)}
                                  className="px-2.5 py-1.5 rounded-md border border-[#E5DED2] bg-[#FAF7F2] hover:bg-[#1B4332] hover:text-white text-xs font-mono font-medium transition-colors cursor-pointer"
                                >
                                  +100 kg
                                </button>
                                <input
                                  type="number"
                                  min={1}
                                  max={50000}
                                  placeholder="kg"
                                  value={customRestockMap[p.id] || ''}
                                  onChange={(e) =>
                                    setCustomRestockMap((prev) => ({
                                      ...prev,
                                      [p.id]: e.target.value,
                                    }))
                                  }
                                  className="w-16 px-2 py-1 text-xs font-mono border border-[#E5DED2] rounded-md"
                                />
                                {Number(customRestockMap[p.id]) > 0 && (
                                  <button
                                    type="button"
                                    disabled={busyId === p.id}
                                    onClick={() =>
                                      handleQuickRestock(p, Number(customRestockMap[p.id]))
                                    }
                                    className="px-2 py-1.5 rounded-md bg-[#C85A32] text-white text-xs font-semibold cursor-pointer"
                                  >
                                    Add
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleToggleProductAvailability(p)}
                                  className="px-2.5 py-1.5 rounded-md border border-[#E5DED2] text-xs font-medium text-[#1F2421] hover:bg-[#FAF7F2] cursor-pointer"
                                >
                                  {p.isAvailable ? 'Pause' : 'Activate'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => startEditProduct(p)}
                                  aria-label={`Edit ${p.name}`}
                                  className="p-2 rounded-md border border-[#E5DED2] hover:bg-[#FAF7F2] text-[#1F2421] cursor-pointer"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteProduct(p)}
                                  aria-label={`Delete ${p.name}`}
                                  className="p-2 rounded-md border border-red-200 hover:bg-red-50 text-[#DC2626] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: REGISTER / EDIT PRODUCT */}
        {activeTab === 'register' && (
          <form
            onSubmit={handleSaveProduct}
            className="bg-white border border-[#E5DED2] rounded-xl p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#1F2421]">
                  {editingProductId ? 'Edit Vegetable Lot' : 'Register New Vegetable Product'}
                </h2>
                <p className="text-xs sm:text-sm text-[#5C655E]">
                  Configure INR base pricing, crate/quintal bulk discounts, and opening harvest stock
                </p>
              </div>
              {editingProductId && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingProductId(null);
                    setProductForm(EMPTY_PRODUCT_FORM);
                  }}
                  className="text-xs font-semibold text-[#C85A32] hover:underline cursor-pointer"
                >
                  Switch to New Product
                </button>
              )}
            </div>

            {formErrors.length > 0 && (
              <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-1">
                {formErrors.map((err) => (
                  <p key={err}>{err}</p>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#5C655E] mb-1">
                  Vegetable Name *
                </label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={productForm.name}
                  onChange={(e) => setProductForm((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Nashik Red Onion (Garwa)"
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C655E] mb-1">
                  Variety / Sizing Spec
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={productForm.variety}
                  onChange={(e) => setProductForm((p) => ({ ...p, variety: e.target.value }))}
                  placeholder="55mm+ Export Bulb"
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#5C655E] mb-1">Category *</label>
                <select
                  value={productForm.category}
                  onChange={(e) =>
                    setProductForm((p) => ({ ...p, category: e.target.value as ProductCategory }))
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                >
                  {PRODUCT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C655E] mb-1">
                  Farm Origin *
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={productForm.origin}
                  onChange={(e) => setProductForm((p) => ({ ...p, origin: e.target.value }))}
                  placeholder="Lasalgaon, Maharashtra"
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C655E] mb-1">
                  Quality Grade *
                </label>
                <select
                  value={productForm.grade}
                  onChange={(e) =>
                    setProductForm((p) => ({ ...p, grade: e.target.value as ProductGrade }))
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                >
                  <option value="A+ Export">A+ Export</option>
                  <option value="Grade A Mandi">Grade A Mandi</option>
                  <option value="Organic Certified">Organic Certified</option>
                  <option value="Farm Fresh">Farm Fresh</option>
                </select>
              </div>
            </div>

            {/* Pricing & Bulk Tiers */}
            <div className="p-4 rounded-xl bg-[#FAF7F2] border border-[#E5DED2] space-y-3">
              <p className="text-xs font-semibold text-[#1F2421]">
                INR Pricing & Tiered Bulk Discounts
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#5C655E] mb-1">
                    Base ₹/kg *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={10000}
                    value={productForm.pricePerKg}
                    onChange={(e) =>
                      setProductForm((p) => ({ ...p, pricePerKg: Number(e.target.value) }))
                    }
                    className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono bg-white border border-[#E5DED2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5C655E] mb-1">
                    Crate (kg)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={50}
                    value={productForm.crateWeightKg}
                    onChange={(e) =>
                      setProductForm((p) => ({ ...p, crateWeightKg: Number(e.target.value) }))
                    }
                    className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono bg-white border border-[#E5DED2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5C655E] mb-1">
                    Crate Disc %
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    value={productForm.crateDiscountPct}
                    onChange={(e) =>
                      setProductForm((p) => ({ ...p, crateDiscountPct: Number(e.target.value) }))
                    }
                    className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono bg-white border border-[#E5DED2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5C655E] mb-1">
                    Quintal (kg)
                  </label>
                  <input
                    type="number"
                    min={50}
                    max={200}
                    value={productForm.quintalWeightKg}
                    onChange={(e) =>
                      setProductForm((p) => ({ ...p, quintalWeightKg: Number(e.target.value) }))
                    }
                    className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono bg-white border border-[#E5DED2] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#5C655E] mb-1">
                    Quintal Disc %
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={productForm.quintalDiscountPct}
                    onChange={(e) =>
                      setProductForm((p) => ({ ...p, quintalDiscountPct: Number(e.target.value) }))
                    }
                    className="w-full min-h-[40px] px-3 py-1.5 text-sm font-mono bg-white border border-[#E5DED2] rounded-lg"
                  />
                </div>
              </div>
            </div>

            {/* Stock & Thresholds */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#5C655E] mb-1">
                  Available Stock (kg) *
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  max={1000000}
                  value={productForm.stockKg}
                  onChange={(e) =>
                    setProductForm((p) => ({ ...p, stockKg: Number(e.target.value) }))
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-[#E5DED2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C655E] mb-1">
                  Low-Stock Alert Threshold (kg)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100000}
                  value={productForm.lowStockThresholdKg}
                  onChange={(e) =>
                    setProductForm((p) => ({ ...p, lowStockThresholdKg: Number(e.target.value) }))
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-[#E5DED2] rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C655E] mb-1">
                  Min Loose Order (kg)
                </label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={productForm.minOrderKg}
                  onChange={(e) =>
                    setProductForm((p) => ({ ...p, minOrderKg: Number(e.target.value) }))
                  }
                  className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-[#E5DED2] rounded-lg"
                />
              </div>
            </div>

            {/* Product Photo */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#5C655E] mb-1">
                  Studio Produce Photo Preset
                </label>
                <select
                  value={
                    STUDIO_IMAGE_PRESETS.some((p) => p.url === productForm.imageUrl)
                      ? productForm.imageUrl
                      : ''
                  }
                  onChange={(e) => {
                    if (e.target.value) {
                      setProductForm((p) => ({ ...p, imageUrl: e.target.value }));
                    }
                  }}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg"
                >
                  <option value="">Custom HTTPS URL</option>
                  {STUDIO_IMAGE_PRESETS.slice(2).map((preset) => (
                    <option key={preset.url} value={preset.url}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C655E] mb-1">
                  Image URL (HTTPS or Studio Preset) *
                </label>
                <input
                  type="text"
                  required
                  maxLength={500}
                  value={productForm.imageUrl}
                  onChange={(e) => setProductForm((p) => ({ ...p, imageUrl: e.target.value }))}
                  className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-[#E5DED2] rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5C655E] mb-1">
                Harvest Notes & Quality Description *
              </label>
              <textarea
                rows={3}
                required
                maxLength={500}
                value={productForm.description}
                onChange={(e) => setProductForm((p) => ({ ...p, description: e.target.value }))}
                placeholder="Describe shelf life, grading size, curing, and ideal wholesale buyers..."
                className="w-full px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingProduct}
                className="min-h-[44px] px-6 py-2.5 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
              >
                {savingProduct
                  ? 'Saving Product...'
                  : editingProductId
                    ? 'Save Product Updates'
                    : 'Register Product Live'}
              </button>
            </div>
          </form>
        )}

        {/* TAB 4: ORDERS & PAYMENT RECONCILIATION */}
        {activeTab === 'orders' && (
          <div className="space-y-5">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#1F2421]">
                Orders & Payment Reconciliation
              </h2>
              <p className="text-xs sm:text-sm text-[#5C655E]">
                Progress orders step-by-step, verify COD/UPI settlements, and print dispatch invoices
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {(['all', 'placed', 'confirmed', 'packed', 'dispatched', 'delivered', 'cancelled'] as const).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setOrderFilter(st)}
                    className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium capitalize cursor-pointer whitespace-nowrap ${
                      orderFilter === st
                        ? 'bg-[#1B4332] text-white'
                        : 'bg-white border border-[#E5DED2] text-[#5C655E] hover:text-[#1F2421]'
                    }`}
                  >
                    {st}
                  </button>
                )
              )}
            </div>

            {filteredOrders.length === 0 ? (
              <div className="bg-white border border-[#E5DED2] rounded-xl p-10 text-center text-sm text-[#5C655E]">
                No wholesale orders match this status filter.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredOrders.map((order) => {
                  const nextStatus = getNextOrderStatus(order.status);
                  const isTerminal = order.status === 'delivered' || order.status === 'cancelled';
                  return (
                    <div
                      key={order.id}
                      className="bg-white border border-[#E5DED2] rounded-xl p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C655E]">
                            <span className="font-mono font-bold text-sm text-[#1F2421]">
                              {order.orderNumber}
                            </span>
                            <span>·</span>
                            <span className="capitalize font-semibold text-[#1B4332]">
                              {order.status}
                            </span>
                            <span>·</span>
                            <span>{order.isGuest ? 'Guest Buyer' : 'Verified Member'}</span>
                          </div>
                          <p className="text-sm font-medium text-[#1F2421]">
                            {order.buyerDetails.businessName
                              ? `${order.buyerDetails.businessName} (${order.buyerDetails.fullName})`
                              : order.buyerDetails.fullName}{' '}
                            · <span className="font-mono text-xs">{order.buyerDetails.phone}</span>
                          </p>
                          <p className="text-xs text-[#5C655E]">
                            Slot: <strong>{order.deliveryDate}</strong> ({order.deliverySlot}) ·{' '}
                            {order.buyerDetails.city}
                          </p>
                        </div>

                        <div className="text-left sm:text-right font-mono tabular-nums">
                          <p className="text-base font-bold text-[#1F2421]">
                            {formatInr(order.totalInr)}
                          </p>
                          <p className="text-xs text-[#5C655E]">
                            {order.totalKg} kg · {order.paymentMethod.replace(/_/g, ' ')}
                          </p>
                          <p
                            className={`text-xs font-semibold ${
                              order.paymentStatus === 'verified'
                                ? 'text-[#16A34A]'
                                : 'text-[#D97706]'
                            }`}
                          >
                            Payment: {order.paymentStatus === 'verified' ? 'Verified Paid' : 'Pending'}
                          </p>
                        </div>
                      </div>

                      <div className="text-xs text-[#5C655E] bg-[#FAF7F2] rounded-lg px-3.5 py-2.5">
                        {order.items
                          .map((i) => `${i.productName} (${i.quantity} ${i.unit} / ${i.totalKg} kg)`)
                          .join(' · ')}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => onInspectInvoice(order)}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-[#E5DED2] bg-[#FAF7F2] hover:bg-[#F1ECE3] text-xs font-semibold text-[#1F2421] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          View / Print Invoice
                        </button>

                        <div className="flex flex-wrap items-center gap-2">
                          {order.paymentStatus !== 'verified' && order.status !== 'cancelled' && (
                            <button
                              type="button"
                              disabled={busyId === order.id}
                              onClick={() => handleVerifyPayment(order)}
                              className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-[#16A34A] text-[#16A34A] hover:bg-[#16A34A] hover:text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Verify Paid
                            </button>
                          )}

                          {nextStatus && !isTerminal && (
                            <button
                              type="button"
                              disabled={busyId === order.id}
                              onClick={() => handleAdvanceOrderStatus(order, nextStatus)}
                              className="min-h-[38px] px-4 py-1.5 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-xs font-semibold capitalize cursor-pointer disabled:opacity-50"
                            >
                              Mark {nextStatus}
                            </button>
                          )}

                          {['placed', 'confirmed', 'packed'].includes(order.status) && (
                            <button
                              type="button"
                              disabled={busyId === order.id}
                              onClick={() => handleAdvanceOrderStatus(order, 'cancelled')}
                              className="min-h-[38px] px-3 py-1.5 rounded-lg border border-red-200 text-[#DC2626] hover:bg-red-50 text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 5: SITE ASSETS MANAGER (SLIDESHOW, VIDEO, STORIES) */}
        {activeTab === 'assets' && (
          <SiteAssetsManager
            assets={siteAssets}
            actorUid={currentUser.uid}
            actorEmail={currentUser.email}
            onLogAudit={logAudit}
            onNotify={onNotify}
          />
        )}

        {/* TAB 6: ACCESS CONTROL & IMMUTABLE AUDIT LOG */}
        {activeTab === 'security' && (
          <div className="space-y-6">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#1F2421]">
                Vendor Access Control & Audit Trail
              </h2>
              <p className="text-xs sm:text-sm text-[#5C655E]">
                Zero-trust RBAC approvals and append-only security log of all operations
              </p>
            </div>

            {isAdmin && (
              <div className="bg-white border border-[#E5DED2] rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E5DED2]">
                  <h3 className="text-sm font-semibold text-[#1F2421]">
                    Registered Accounts, Vendor &amp; Superadmin Access ({allUsers.length})
                  </h3>
                  <p className="text-xs text-[#5C655E]">
                    Approve market vendors or delegate Superadmin access to trusted accounts.
                    Promoted Superadmins can sign in with Email &amp; Password (verified) or Google.
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className="bg-[#FAF7F2] border-b border-[#E5DED2] text-[#5C655E] text-xs">
                        <th className="py-3 px-4 font-semibold">User & Business</th>
                        <th className="py-3 px-3 font-semibold">Role / Request</th>
                        <th className="py-3 px-4 font-semibold text-right">Access Control</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5DED2]">
                      {allUsers.map((u) => {
                        const isBootstrapOwner = u.email.toLowerCase() === ADMIN_EMAIL;
                        const isDelegatedAdmin = activeAdminSet.has(u.uid);
                        const isTargetAdmin = isBootstrapOwner || isDelegatedAdmin;
                        const isSelf = u.uid === currentUser.uid;
                        const isVendor = activeVendorSet.has(u.uid) || u.role === 'vendor';
                        const isConfirmingGrant = confirmSuperadminUid === u.uid;
                        const isConfirmingRevoke = confirmRevokeAdminUid === u.uid;
                        return (
                          <tr key={u.uid}>
                            <td className="py-3 px-4">
                              <p className="font-semibold text-[#1F2421]">{u.fullName}</p>
                              <p className="text-xs text-[#5C655E] font-mono">
                                {u.email}
                                {u.businessName ? ` · ${u.businessName}` : ''}
                              </p>
                            </td>
                            <td className="py-3 px-3 text-xs">
                              <span
                                className={`font-semibold ${
                                  isTargetAdmin ? 'text-[#1B4332]' : 'text-[#1F2421] capitalize'
                                }`}
                              >
                                {isBootstrapOwner
                                  ? 'Primary Owner'
                                  : isDelegatedAdmin
                                    ? 'Superadmin'
                                    : isVendor
                                      ? 'Vendor'
                                      : 'Buyer'}
                              </span>
                              {u.vendorRequestStatus === 'pending' && !isVendor && !isTargetAdmin && (
                                <span className="ml-2 text-[#C85A32] font-semibold">
                                  · Vendor Request Pending
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              {isBootstrapOwner ? (
                                <span className="text-xs text-[#1B4332] font-semibold">
                                  Primary Owner · Protected
                                </span>
                              ) : isDelegatedAdmin ? (
                                isSelf ? (
                                  <span className="text-xs text-[#1B4332] font-semibold">
                                    Superadmin (You)
                                  </span>
                                ) : isConfirmingRevoke ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={busyId === u.uid}
                                      onClick={() => handleRevokeSuperadmin(u)}
                                      className="px-2.5 py-1.5 rounded-lg bg-[#DC2626] hover:bg-red-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                                    >
                                      Confirm Revoke
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmRevokeAdminUid(null)}
                                      className="px-2.5 py-1.5 rounded-lg border border-[#E5DED2] text-xs font-medium text-[#5C655E] hover:bg-[#FAF7F2] cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busyId === u.uid}
                                    onClick={() => {
                                      setConfirmSuperadminUid(null);
                                      setConfirmRevokeAdminUid(u.uid);
                                    }}
                                    className="px-3 py-1.5 rounded-lg border border-red-200 text-xs font-semibold text-[#DC2626] hover:bg-red-50 cursor-pointer disabled:opacity-50"
                                  >
                                    Revoke Superadmin
                                  </button>
                                )
                              ) : isConfirmingGrant ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={busyId === u.uid}
                                    onClick={() => handleGrantSuperadmin(u)}
                                    className="px-2.5 py-1.5 rounded-lg bg-[#C85A32] hover:bg-[#b54d28] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                                  >
                                    Confirm Superadmin
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmSuperadminUid(null)}
                                    className="px-2.5 py-1.5 rounded-lg border border-[#E5DED2] text-xs font-medium text-[#5C655E] hover:bg-[#FAF7F2] cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <div className="inline-flex items-center gap-2">
                                  {isVendor ? (
                                    <button
                                      type="button"
                                      disabled={busyId === u.uid}
                                      onClick={() => handleRevokeVendor(u)}
                                      className="px-3 py-1.5 rounded-lg border border-red-200 text-xs font-semibold text-[#DC2626] hover:bg-red-50 cursor-pointer disabled:opacity-50"
                                    >
                                      Revoke Vendor
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={busyId === u.uid}
                                      onClick={() => handleGrantVendor(u)}
                                      className="px-3 py-1.5 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                                    >
                                      Approve as Vendor
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={busyId === u.uid}
                                    onClick={() => {
                                      setConfirmRevokeAdminUid(null);
                                      setConfirmSuperadminUid(u.uid);
                                    }}
                                    className="px-3 py-1.5 rounded-lg border border-[#1B4332] text-[#1B4332] hover:bg-[#1B4332] hover:text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
                                  >
                                    Make Superadmin
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Immutable Audit Log */}
            <div className="bg-white border border-[#E5DED2] rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E5DED2]">
                <h3 className="text-sm font-semibold text-[#1F2421]">
                  Immutable Security Audit Trail ({auditLogs.length})
                </h3>
                <p className="text-xs text-[#5C655E]">
                  Append-only ledger enforced by Firestore Security Rules (cannot be edited or
                  deleted)
                </p>
              </div>
              {auditLogs.length === 0 ? (
                <p className="p-6 text-xs text-[#5C655E] text-center">
                  Operations audit events will appear here as you manage products, stock, orders,
                  and site assets.
                </p>
              ) : (
                <div className="divide-y divide-[#E5DED2] max-h-96 overflow-y-auto">
                  {auditLogs.map((log) => (
                    <div
                      key={log.id}
                      className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <p className="font-medium text-[#1F2421]">{log.summary}</p>
                        <p className="text-[#5C655E] font-mono truncate">
                          {log.action} · {log.actorEmail}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-[#5C655E] whitespace-nowrap shrink-0">
                        {toDateObject(log.createdAt).toLocaleString('en-IN', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
