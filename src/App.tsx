import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, sendEmailVerification, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Menu,
  Search,
  ShoppingBasket,
  SlidersHorizontal,
  Sparkles,
  User as UserIcon,
  X,
} from 'lucide-react';
import { AuthModal } from './components/AuthModal';
import { CartCheckoutDrawer } from './components/CartCheckoutDrawer';
import { GerkiLogo } from './components/GerkiLogo';
import { HeroAndStories } from './components/HeroAndStories';
import { InvoiceModal } from './components/InvoiceModal';
import { OrderTrackingView } from './components/OrderTrackingView';
import { ProductCard } from './components/ProductCard';
import { ProductDetailModal } from './components/ProductDetailModal';
import { ProfileModal } from './components/ProfileModal';
import { VendorAdminPanel } from './components/VendorAdminPanel';
import {
  ADMIN_EMAIL,
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import { PRODUCT_CATEGORIES, sanitizeText } from './lib/pricingAndSecurity';
import { DEFAULT_SITE_ASSETS, STARTER_PRODUCTS } from './lib/seedData';
import type {
  AdminRecord,
  AuditLog,
  CartItem,
  Order,
  Product,
  ProductCategory,
  SiteAsset,
  ToastMessage,
  UserProfile,
  VendorRecord,
  WholesaleUnit,
} from './types';

type AppView = 'catalog' | 'track' | 'my_orders' | 'admin';

const CART_STORAGE_KEY = 'gerkifarms_cart_v1';
const GUEST_ORDERS_KEY = 'gerkifarms_guest_orders_v1';

export default function App() {
  const [view, setView] = useState<AppView>('catalog');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Auth & Profile state
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [isApprovedVendor, setIsApprovedVendor] = useState(false);
  const [isDelegatedAdminDoc, setIsDelegatedAdminDoc] = useState(false);

  // Live Firestore Data (Free-Tier optimized shared listeners)
  const [products, setProducts] = useState<Product[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(true);
  const [firestoreAssets, setFirestoreAssets] = useState<SiteAsset[]>([]);
  const [myOrders, setMyOrders] = useState<Order[]>([]);
  const [allOrders, setAllOrders] = useState<Order[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [allUsers, setAllUsers] = useState<UserProfile[]>([]);
  const [vendorRecords, setVendorRecords] = useState<VendorRecord[]>([]);
  const [adminRecords, setAdminRecords] = useState<AdminRecord[]>([]);

  // Storefront Filter & UI state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'All' | ProductCategory>('All');
  const [sortBy, setSortBy] = useState<'featured' | 'price_asc' | 'price_desc' | 'stock_desc'>('featured');
  const [inspectProduct, setInspectProduct] = useState<Product | null>(null);
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [seedingQuick, setSeedingQuick] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const catalogRef = useRef<HTMLElement | null>(null);

  // Local persisted cart & recent guest order receipts
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(CART_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as CartItem[]) : [];
    } catch {
      return [];
    }
  });

  const [recentGuestOrders, setRecentGuestOrders] = useState<Order[]>(() => {
    try {
      const saved = localStorage.getItem(GUEST_ORDERS_KEY);
      return saved ? (JSON.parse(saved) as Order[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota errors
    }
  }, [cart]);

  useEffect(() => {
    try {
      localStorage.setItem(GUEST_ORDERS_KEY, JSON.stringify(recentGuestOrders.slice(0, 10)));
    } catch {
      // Ignore storage quota errors
    }
  }, [recentGuestOrders]);

  const notify = useCallback(
    (type: ToastMessage['type'], title: string, description?: string) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, title, description }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const isOwnerEmail = Boolean(authUser?.email?.toLowerCase() === ADMIN_EMAIL);
  const isAdminCandidate = isOwnerEmail || isDelegatedAdminDoc;
  const isAdmin = Boolean(isAdminCandidate && authUser?.emailVerified);
  const isVendorOrAdmin = isAdmin || isApprovedVendor;

  // 1. Auth Listener & Auto-Profile Bootstrap
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      setAuthReady(true);
      if (!user) {
        setUserProfile(null);
        setIsApprovedVendor(false);
        setIsDelegatedAdminDoc(false);
        return;
      }

      // Ensure user profile exists on first sign-in
      try {
        const ref = doc(db, 'users', user.uid);
        const snap = await getDoc(ref);
        if (!snap.exists()) {
          const isOwner = user.email?.toLowerCase() === ADMIN_EMAIL && user.emailVerified;
          await setDoc(ref, {
            uid: user.uid,
            fullName: sanitizeText(user.displayName || user.email?.split('@')[0] || 'GerkiFarms Buyer', 100),
            email: sanitizeText((user.email || '').toLowerCase(), 150),
            phone: '',
            businessName: '',
            businessType: 'retailer',
            address: '',
            city: '',
            gstNumber: '',
            role: isOwner ? 'admin' : 'buyer',
            vendorRequestStatus: isOwner ? 'approved' : 'none',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else if (
          user.email?.toLowerCase() === ADMIN_EMAIL &&
          user.emailVerified &&
          snap.data()?.role !== 'admin'
        ) {
          await updateDoc(ref, {
            role: 'admin',
            vendorRequestStatus: 'approved',
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        console.error('Profile bootstrap note:', err);
      }
    });
    return () => unsub();
  }, []);

  // 2. Public Real-Time Catalog & Site Assets Listeners (Shared across app to minimize free-tier reads)
  useEffect(() => {
    const prodQ = query(collection(db, 'products'), orderBy('createdAt', 'desc'), limit(100));
    const unsubProducts = onSnapshot(
      prodQ,
      (snap) => {
        setProducts(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Product, 'id'>) })));
        setLoadingProducts(false);
      },
      (err) => {
        setLoadingProducts(false);
        handleFirestoreError(err, OperationType.LIST, 'products');
      }
    );

    const assetsQ = query(collection(db, 'siteAssets'), limit(40));
    const unsubAssets = onSnapshot(
      assetsQ,
      (snap) => {
        setFirestoreAssets(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SiteAsset, 'id'>) }))
        );
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'siteAssets');
      }
    );

    return () => {
      unsubProducts();
      unsubAssets();
    };
  }, []);

  // 3. Authenticated User Profile & Vendor Status Listeners
  useEffect(() => {
    if (!authReady || !authUser) return;

    const unsubProfile = onSnapshot(
      doc(db, 'users', authUser.uid),
      (snap) => {
        if (snap.exists()) {
          setUserProfile(snap.data() as UserProfile);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${authUser.uid}`)
    );

    const unsubVendorCheck = onSnapshot(
      doc(db, 'vendors', authUser.uid),
      (snap) => {
        setIsApprovedVendor(snap.exists() && Boolean(snap.data()?.active));
      },
      () => {
        setIsApprovedVendor(false);
      }
    );

    const unsubAdminCheck = onSnapshot(
      doc(db, 'admins', authUser.uid),
      (snap) => {
        setIsDelegatedAdminDoc(snap.exists() && Boolean(snap.data()?.active));
      },
      () => {
        setIsDelegatedAdminDoc(false);
      }
    );

    const myOrdersQ = query(
      collection(db, 'orders'),
      where('buyerUid', '==', authUser.uid),
      limit(50)
    );
    const unsubMyOrders = onSnapshot(
      myOrdersQ,
      (snap) => {
        const docs = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) }))
          .sort((a, b) => {
            const ta = a.createdAt && 'toMillis' in a.createdAt ? a.createdAt.toMillis() : 0;
            const tb = b.createdAt && 'toMillis' in b.createdAt ? b.createdAt.toMillis() : 0;
            return tb - ta;
          });
        setMyOrders(docs);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'orders')
    );

    return () => {
      unsubProfile();
      unsubVendorCheck();
      unsubAdminCheck();
      unsubMyOrders();
    };
  }, [authReady, authUser]);

  // Keep verified Superadmin user profile role synchronized automatically
  useEffect(() => {
    if (!authReady || !authUser || !isAdmin || !userProfile) return;
    if (userProfile.role === 'admin' && userProfile.vendorRequestStatus === 'approved') return;
    updateDoc(doc(db, 'users', authUser.uid), {
      role: 'admin',
      vendorRequestStatus: 'approved',
      updatedAt: serverTimestamp(),
    }).catch(() => {
      // Non-fatal sync fallback
    });
  }, [authReady, authUser, isAdmin, userProfile]);

  // 4. Vendor / Admin Operations Listeners (Only attached when authorized)
  useEffect(() => {
    if (!authReady || !authUser || !isVendorOrAdmin) {
      setAllOrders([]);
      setAuditLogs([]);
      setAllUsers([]);
      setVendorRecords([]);
      setAdminRecords([]);
      return;
    }

    const unsubs: (() => void)[] = [];

    const ordersQ = query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(150));
    unsubs.push(
      onSnapshot(
        ordersQ,
        (snap) => {
          setAllOrders(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) })));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'orders')
      )
    );

    const logsQ = query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(80));
    unsubs.push(
      onSnapshot(
        logsQ,
        (snap) => {
          setAuditLogs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) })));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'auditLogs')
      )
    );

    if (isAdmin) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'users'), limit(100)),
          (snap) => {
            setAllUsers(snap.docs.map((d) => d.data() as UserProfile));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'users')
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'vendors'), limit(100)),
          (snap) => {
            setVendorRecords(snap.docs.map((d) => d.data() as VendorRecord));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'vendors')
        )
      );
      unsubs.push(
        onSnapshot(
          query(collection(db, 'admins'), limit(100)),
          (snap) => {
            setAdminRecords(snap.docs.map((d) => d.data() as AdminRecord));
          },
          (err) => handleFirestoreError(err, OperationType.LIST, 'admins')
        )
      );
    }

    return () => {
      for (const fn of unsubs) fn();
    };
  }, [authReady, authUser, isVendorOrAdmin, isAdmin]);

  // Effective storefront site assets (live Firestore overrides default brand assets)
  const effectiveAssets: SiteAsset[] = useMemo(() => {
    if (firestoreAssets.length > 0) return firestoreAssets;
    return DEFAULT_SITE_ASSETS as SiteAsset[];
  }, [firestoreAssets]);

  const slides = useMemo(
    () => effectiveAssets.filter((a) => a.assetType === 'slideshow'),
    [effectiveAssets]
  );
  const stories = useMemo(
    () => effectiveAssets.filter((a) => a.assetType === 'story'),
    [effectiveAssets]
  );
  const videos = useMemo(
    () => effectiveAssets.filter((a) => a.assetType === 'video'),
    [effectiveAssets]
  );

  // Filtered storefront catalog
  const visibleProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      if (selectedCategory !== 'All' && p.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.origin.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.variety || '').toLowerCase().includes(q)
      );
    });
    if (sortBy === 'price_asc') return [...list].sort((a, b) => a.pricePerKg - b.pricePerKg);
    if (sortBy === 'price_desc') return [...list].sort((a, b) => b.pricePerKg - a.pricePerKg);
    if (sortBy === 'stock_desc') return [...list].sort((a, b) => b.stockKg - a.stockKg);
    return list;
  }, [products, searchQuery, selectedCategory, sortBy]);

  const totalCartLines = useMemo(
    () => cart.reduce((acc, item) => acc + item.quantity, 0),
    [cart]
  );

  const totalStockTonnes = useMemo(() => {
    const kg = products.reduce((sum, p) => sum + p.stockKg, 0);
    return (kg / 1000).toFixed(1);
  }, [products]);

  const handleAddToCart = (product: Product, unit: WholesaleUnit, quantity: number) => {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.productId === product.id && i.unit === unit);
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = {
          ...updated[idx],
          quantity: Math.min(500, updated[idx].quantity + quantity),
        };
        return updated;
      }
      return [...prev, { productId: product.id, unit, quantity }];
    });
    notify('success', `Added ${product.name}`, `${quantity} × ${unit} added to wholesale cart.`);
  };

  const handleUpdateCartQty = (productId: string, unit: WholesaleUnit, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.productId === productId && item.unit === unit
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleRemoveCartItem = (productId: string, unit: WholesaleUnit) => {
    setCart((prev) => prev.filter((item) => !(item.productId === productId && item.unit === unit)));
  };

  const handleQuickSeedFromStorefront = async () => {
    if (!authUser || !isVendorOrAdmin) return;
    setSeedingQuick(true);
    try {
      for (const item of STARTER_PRODUCTS) {
        await addDoc(collection(db, 'products'), {
          ...item,
          vendorUid: authUser.uid,
          vendorName: sanitizeText(
            userProfile?.businessName || userProfile?.fullName || 'GerkiFarms',
            100
          ),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      notify('success', 'Starter GerkiFarms catalog published live to Firestore!');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'products');
    } finally {
      setSeedingQuick(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (!auth.currentUser) return;
    await auth.currentUser.reload();
    await auth.currentUser.getIdToken(true);
    setAuthUser({ ...auth.currentUser } as User);
    if (auth.currentUser.emailVerified) {
      const qualifiesForAdmin =
        auth.currentUser.email?.toLowerCase() === ADMIN_EMAIL || isDelegatedAdminDoc;
      if (qualifiesForAdmin) {
        try {
          await updateDoc(doc(db, 'users', auth.currentUser.uid), {
            role: 'admin',
            vendorRequestStatus: 'approved',
            updatedAt: serverTimestamp(),
          });
        } catch {
          // Handled on next snapshot if needed
        }
        notify('success', 'Email verified — Superadmin access is now active!');
      } else {
        notify('success', 'Email verified successfully!');
      }
    } else {
      notify('info', 'Still waiting for email verification click in your inbox.');
    }
  };

  const handleResendVerificationFromBanner = async () => {
    if (!auth.currentUser) return;
    try {
      await sendEmailVerification(auth.currentUser);
      notify('success', 'Verification link sent to your email inbox.');
    } catch {
      notify('info', 'Verification email was sent recently. Check your inbox or spam folder.');
    }
  };

  const navLinks: { id: AppView; label: string }[] = [
    { id: 'catalog', label: 'Catalog' },
    { id: 'track', label: 'Track Order' },
    { id: 'my_orders', label: 'My Orders' },
    { id: 'admin', label: 'Vendor Panel' },
  ];

  return (
    <div className="min-h-dvh flex flex-col bg-[#FAF7F2] text-[#1F2421]">
      {/* Strict 3-Zone Top Bar Contract (<= 64px height, <= 15% mobile sticky cap) */}
      <header className="no-print sticky top-0 z-40 h-16 bg-white/95 backdrop-blur-sm border-b border-[#E5DED2]">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-6">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => {
              setView('catalog');
              setMobileMenuOpen(false);
            }}
            className="cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1B4332] rounded-lg"
          >
            <GerkiLogo />
          </button>

          {/* Zone 2: 4 Clean Single-Line Nav Links */}
          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-7">
            {navLinks.map((link) => (
              <button
                key={link.id}
                type="button"
                onClick={() => setView(link.id)}
                className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                  view === link.id
                    ? 'text-[#1B4332] border-[#1B4332]'
                    : 'text-[#5C655E] border-transparent hover:text-[#1F2421]'
                }`}
              >
                {link.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Primary Action Area */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => (authUser ? setProfileModalOpen(true) : setAuthModalOpen(true))}
              className="min-h-[40px] px-3 py-2 rounded-lg border border-[#E5DED2] bg-[#FAF7F2] hover:bg-[#F1ECE3] text-xs sm:text-sm font-medium text-[#1F2421] inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <UserIcon className="w-4 h-4 text-[#1B4332]" />
              <span className="hidden sm:inline max-w-[110px] truncate">
                {authUser ? userProfile?.fullName?.split(' ')[0] || 'Account' : 'Sign In'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ShoppingBasket className="w-4 h-4" />
              <span>Cart</span>
              {totalCartLines > 0 && (
                <span className="font-mono text-xs bg-white/20 px-1.5 py-0.5 rounded tabular-nums">
                  {totalCartLines}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label="Toggle navigation menu"
              className="md:hidden w-10 h-10 rounded-lg border border-[#E5DED2] bg-white flex items-center justify-center text-[#1F2421] cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="no-print md:hidden bg-white border-b border-[#E5DED2] px-4 py-3 space-y-1">
          {navLinks.map((link) => (
            <button
              key={link.id}
              type="button"
              onClick={() => {
                setView(link.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-lg text-left text-sm font-medium cursor-pointer ${
                view === link.id
                  ? 'bg-[#1B4332] text-white'
                  : 'text-[#1F2421] hover:bg-[#FAF7F2]'
              }`}
            >
              {link.label}
            </button>
          ))}
        </div>
      )}

      {/* Main Content Canvas */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 lg:py-10">
        {view === 'catalog' && (
          <div className="space-y-12">
            {/* Dynamic Slideshow + Harvest Stories + Farm Showcase Video */}
            <HeroAndStories
              slides={slides}
              stories={stories}
              videos={videos}
              totalCatalogCount={products.length}
              totalStockTonnes={totalStockTonnes}
              onExploreCatalog={() =>
                catalogRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }
            />

            {/* Wholesale Vegetable Catalog */}
            <section ref={catalogRef} id="wholesale-catalog" className="space-y-6 scroll-mt-20">
              <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#E5DED2] pb-5">
                <div>
                  <p className="text-xs font-medium text-[#C85A32]">
                    Live Mandi Rates · INR (₹) · Guest & Verified Checkout
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#1F2421] mt-1">
                    Today’s Wholesale Vegetable Lots
                  </h2>
                </div>

                {/* Search & Sort Controls */}
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
                  <div className="relative flex-1 sm:w-72">
                    <Search className="w-4 h-4 text-[#5C655E] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search onion, tomato, palak, farm..."
                      className="w-full min-h-[42px] pl-10 pr-4 py-2 text-sm bg-white border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div className="relative">
                    <SlidersHorizontal className="w-4 h-4 text-[#5C655E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <select
                      aria-label="Sort catalog"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                      className="w-full sm:w-auto min-h-[42px] pl-9 pr-4 py-2 text-sm bg-white border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                    >
                      <option value="featured">Sort: Latest Harvest</option>
                      <option value="price_asc">Price: Low to High</option>
                      <option value="price_desc">Price: High to Low</option>
                      <option value="stock_desc">Highest Stock First</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Interactive Category Filter Bar */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {(['All', ...PRODUCT_CATEGORIES] as const).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`min-h-[38px] px-4 py-2 rounded-lg text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      selectedCategory === cat
                        ? 'bg-[#1B4332] text-white'
                        : 'bg-white border border-[#E5DED2] text-[#5C655E] hover:text-[#1F2421]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {/* Product Grid with Loading, Empty, and Populated States */}
              {loadingProducts ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="bg-white border border-[#E5DED2] rounded-xl overflow-hidden animate-pulse"
                    >
                      <div className="aspect-[4/3] bg-[#F1ECE3]" />
                      <div className="p-5 space-y-3">
                        <div className="h-3 w-2/3 bg-[#F1ECE3] rounded" />
                        <div className="h-5 w-4/5 bg-[#F1ECE3] rounded" />
                        <div className="h-9 w-full bg-[#F1ECE3] rounded-lg" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : visibleProducts.length === 0 ? (
                <div className="bg-white border border-[#E5DED2] rounded-xl p-10 text-center space-y-4">
                  <h3 className="font-display text-2xl font-semibold text-[#1F2421]">
                    {products.length === 0
                      ? 'Ready to publish today’s GerkiFarms harvest lots'
                      : 'No vegetables match your search'}
                  </h3>
                  <p className="text-sm text-[#5C655E] max-w-md mx-auto">
                    {products.length === 0
                      ? isVendorOrAdmin
                        ? 'Load our curated 8 Indian wholesale vegetable lots in one click or register custom lots from the Vendor Panel.'
                        : 'Sign in with your GerkiFarms Owner or approved Vendor account to publish live vegetables into Firestore.'
                      : 'Try clearing your search or selecting another produce category.'}
                  </p>
                  {products.length === 0 ? (
                    isVendorOrAdmin ? (
                      <div className="flex flex-wrap justify-center gap-3 pt-2">
                        <button
                          type="button"
                          disabled={seedingQuick}
                          onClick={handleQuickSeedFromStorefront}
                          className="min-h-[44px] px-5 py-2.5 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
                        >
                          <Sparkles className="w-4 h-4" />
                          {seedingQuick ? 'Publishing Catalog...' : 'Publish 8 Starter Vegetable Lots'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setView('admin')}
                          className="min-h-[44px] px-5 py-2.5 rounded-lg border border-[#E5DED2] bg-[#FAF7F2] text-sm font-semibold text-[#1F2421] cursor-pointer"
                        >
                          Open Vendor Panel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setAuthModalOpen(true)}
                        className="min-h-[44px] px-5 py-2.5 rounded-lg bg-[#1B4332] text-white text-sm font-semibold cursor-pointer"
                      >
                        Sign In as Owner / Vendor
                      </button>
                    )
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedCategory('All');
                      }}
                      className="min-h-[42px] px-4 py-2 rounded-lg border border-[#E5DED2] text-sm font-medium text-[#1F2421] hover:bg-[#FAF7F2] cursor-pointer"
                    >
                      Reset Filters
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                  {visibleProducts.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      onAddToCart={handleAddToCart}
                      onInspect={(p) => setInspectProduct(p)}
                    />
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {(view === 'track' || view === 'my_orders') && (
          <OrderTrackingView
            mode={view}
            myOrders={myOrders}
            authUid={authUser?.uid ?? null}
            recentGuestOrders={recentGuestOrders}
            onOpenAuth={() => setAuthModalOpen(true)}
            onInspectInvoice={(ord) => setInvoiceOrder(ord)}
            onNotify={notify}
          />
        )}

        {view === 'admin' && (
          <>
            {!authUser ? (
              <div className="max-w-lg mx-auto bg-white border border-[#E5DED2] rounded-xl p-8 text-center space-y-4 my-8">
                <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
                  Sign in to access GerkiFarms Vendor Panel
                </h1>
                <p className="text-sm text-[#5C655E] leading-relaxed">
                  Manage wholesale vegetable lots, monitor daily sales analytics, restock crates,
                  verify payments, and edit storefront slides, videos, and harvest stories.
                </p>
                <button
                  type="button"
                  onClick={() => setAuthModalOpen(true)}
                  className="min-h-[44px] px-6 py-2.5 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-sm font-semibold cursor-pointer"
                >
                  Sign In / Create Account
                </button>
              </div>
            ) : isAdminCandidate && !authUser.emailVerified ? (
              <div className="max-w-lg mx-auto bg-white border border-[#E5DED2] rounded-xl p-8 text-center space-y-4 my-8">
                <p className="text-xs font-semibold text-[#C85A32]">Superadmin Verification Step</p>
                <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
                  Verify your email to unlock Superadmin
                </h1>
                <p className="text-sm text-[#5C655E] leading-relaxed">
                  Your account (<span className="font-mono text-[#1F2421]">{authUser.email}</span>) has
                  Superadmin privileges assigned. For zero-trust security, Firestore requires a verified
                  email before unlocking Superadmin controls. Click the verification link in your inbox,
                  then tap Activate below.
                </p>
                <div className="flex flex-wrap justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleRefreshVerification}
                    className="min-h-[44px] px-5 py-2.5 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-sm font-semibold cursor-pointer"
                  >
                    I’ve Verified — Activate Superadmin
                  </button>
                  <button
                    type="button"
                    onClick={handleResendVerificationFromBanner}
                    className="min-h-[44px] px-5 py-2.5 rounded-lg border border-[#E5DED2] bg-[#FAF7F2] text-sm font-medium text-[#1F2421] cursor-pointer"
                  >
                    Resend Verification Email
                  </button>
                </div>
                <p className="text-xs text-[#5C655E] pt-1">
                  Tip: Once verified, you can sign in anytime using Email &amp; Password or Google.
                </p>
              </div>
            ) : !isVendorOrAdmin ? (
              <div className="max-w-lg mx-auto bg-white border border-[#E5DED2] rounded-xl p-8 text-center space-y-4 my-8">
                <h1 className="font-display text-2xl font-semibold text-[#1F2421]">
                  Vendor Panel Access Protected
                </h1>
                <p className="text-sm text-[#5C655E] leading-relaxed">
                  Your account (<span className="font-mono">{authUser.email}</span>) is currently
                  set to <strong>Buyer</strong>. For security, vendor or Superadmin privileges require
                  Superadmin approval.
                </p>
                <div className="flex flex-wrap justify-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setProfileModalOpen(true)}
                    className="min-h-[44px] px-5 py-2.5 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-sm font-semibold cursor-pointer"
                  >
                    Open Profile & Request Vendor Access
                  </button>
                  <button
                    type="button"
                    onClick={() => setView('catalog')}
                    className="min-h-[44px] px-5 py-2.5 rounded-lg border border-[#E5DED2] text-sm font-medium text-[#1F2421] cursor-pointer"
                  >
                    Return to Catalog
                  </button>
                </div>
              </div>
            ) : userProfile ? (
              <VendorAdminPanel
                products={products}
                orders={allOrders}
                siteAssets={firestoreAssets}
                auditLogs={auditLogs}
                allUsers={allUsers}
                vendorRecords={vendorRecords}
                adminRecords={adminRecords}
                currentUser={userProfile}
                isAdmin={isAdmin}
                onInspectInvoice={(ord) => setInvoiceOrder(ord)}
                onNotify={notify}
              />
            ) : (
              <div className="py-16 text-center text-sm text-[#5C655E]">
                Syncing your GerkiFarms operations workspace...
              </div>
            )}
          </>
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="no-print mt-12 border-t border-[#E5DED2] bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-[#5C655E]">
          <div className="space-y-1">
            <GerkiLogo />
            <p>Direct farm-to-mandi wholesale vegetables · Real-time cross-device sync</p>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <button
              type="button"
              onClick={() => setView('catalog')}
              className="hover:text-[#1F2421] cursor-pointer"
            >
              Wholesale Catalog
            </button>
            <button
              type="button"
              onClick={() => setView('track')}
              className="hover:text-[#1F2421] cursor-pointer"
            >
              Track Dispatch
            </button>
            <button
              type="button"
              onClick={() => setView('admin')}
              className="hover:text-[#1F2421] cursor-pointer"
            >
              Vendor Portal
            </button>
            <span>© {new Date().getFullYear()} GerkiFarms</span>
          </div>
        </div>
      </footer>

      {/* Modals & Slide-Over Drawers */}
      <ProductDetailModal
        product={inspectProduct}
        onClose={() => setInspectProduct(null)}
        onAddToCart={handleAddToCart}
      />

      <CartCheckoutDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        cart={cart}
        products={products}
        userProfile={userProfile}
        authUid={authUser?.uid ?? null}
        onUpdateQty={handleUpdateCartQty}
        onRemoveItem={handleRemoveCartItem}
        onClearCart={() => setCart([])}
        onOpenAuth={() => {
          setCartOpen(false);
          setAuthModalOpen(true);
        }}
        onOrderCreated={(createdOrder) => {
          if (createdOrder.isGuest) {
            setRecentGuestOrders((prev) => [createdOrder, ...prev.slice(0, 9)]);
          }
          setCartOpen(false);
          setInvoiceOrder(createdOrder);
          notify(
            'success',
            `Order ${createdOrder.orderNumber} placed!`,
            'Stock reserved and printable wholesale invoice ready.'
          );
        }}
      />

      <InvoiceModal order={invoiceOrder} onClose={() => setInvoiceOrder(null)} />

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={(msg) => notify('success', msg)}
      />

      <ProfileModal
        open={profileModalOpen}
        onClose={() => setProfileModalOpen(false)}
        profile={userProfile}
        emailVerified={Boolean(authUser?.emailVerified)}
        isAdmin={isAdmin}
        isAdminCandidate={isAdminCandidate}
        isVendorOrAdmin={isVendorOrAdmin}
        onRefreshVerification={handleRefreshVerification}
        onNotify={notify}
      />

      {/* Non-intrusive Toast Notifications */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="no-print fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)]"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`rounded-lg border px-4 py-3 shadow-lg text-xs ${
                t.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : t.type === 'success'
                    ? 'bg-[#1B4332] border-[#143326] text-white'
                    : 'bg-white border-[#E5DED2] text-[#1F2421]'
              }`}
            >
              <p className="font-semibold">{t.title}</p>
              {t.description && (
                <p className={t.type === 'success' ? 'text-white/85 mt-0.5' : 'text-[#5C655E] mt-0.5'}>
                  {t.description}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
