import React, { useEffect, useState } from 'react';
import { doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { Calendar, Clock, Minus, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  calculateCartSummary,
  DELIVERY_SLOTS,
  formatInr,
  FREE_DELIVERY_THRESHOLD_INR,
  generateOrderNumber,
  sanitizeText,
  validateCheckoutBuyer,
} from '../lib/pricingAndSecurity';
import type {
  BuyerDetails,
  CartItem,
  DeliverySlot,
  Order,
  PaymentMethod,
  Product,
  UserProfile,
} from '../types';
import { ResilientImage } from './ResilientImage';

interface CartCheckoutDrawerProps {
  open: boolean;
  onClose: () => void;
  cart: CartItem[];
  products: Product[];
  userProfile: UserProfile | null;
  authUid: string | null;
  onUpdateQty: (productId: string, unit: CartItem['unit'], delta: number) => void;
  onRemoveItem: (productId: string, unit: CartItem['unit']) => void;
  onClearCart: () => void;
  onOpenAuth: () => void;
  onOrderCreated: (order: Order) => void;
}

function getTomorrowIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

export const CartCheckoutDrawer: React.FC<CartCheckoutDrawerProps> = ({
  open,
  onClose,
  cart,
  products,
  userProfile,
  authUid,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onOpenAuth,
  onOrderCreated,
}) => {
  const [step, setStep] = useState<'cart' | 'checkout'>('cart');
  const [checkoutAsGuest, setCheckoutAsGuest] = useState(!authUid);
  const [buyerDetails, setBuyerDetails] = useState<BuyerDetails>({
    fullName: '',
    phone: '',
    email: '',
    businessName: '',
    address: '',
    city: '',
    gstNumber: '',
  });
  const [deliveryDate, setDeliveryDate] = useState(getTomorrowIso());
  const [deliverySlot, setDeliverySlot] = useState<DeliverySlot>('04:00 AM - 06:00 AM');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cod');
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  useEffect(() => {
    if (authUid && userProfile) {
      setCheckoutAsGuest(false);
      setBuyerDetails({
        fullName: userProfile.fullName || '',
        phone: userProfile.phone || '',
        email: userProfile.email || '',
        businessName: userProfile.businessName || '',
        address: userProfile.address || '',
        city: userProfile.city || '',
        gstNumber: userProfile.gstNumber || '',
      });
    } else if (!authUid) {
      setCheckoutAsGuest(true);
      if (paymentMethod === 'wholesale_credit') {
        setPaymentMethod('cod');
      }
    }
  }, [authUid, userProfile, paymentMethod]);

  if (!open) return null;

  const summary = calculateCartSummary(cart, products);

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setValidationErrors([]);

    if (summary.items.length === 0) {
      setValidationErrors(['Your wholesale cart is empty.']);
      return;
    }
    if (summary.hasStockIssue) {
      setValidationErrors(['One or more items exceed available live stock. Adjust quantities first.']);
      return;
    }

    const errors = validateCheckoutBuyer(buyerDetails);
    if (!deliveryDate || deliveryDate < new Date().toISOString().slice(0, 10)) {
      errors.push('Select today or an upcoming delivery date.');
    }
    const isGuest = !authUid || checkoutAsGuest;
    if (isGuest && paymentMethod === 'wholesale_credit') {
      errors.push('Wholesale credit requires a signed-in account. Choose COD or UPI on Delivery.');
    }
    if (errors.length > 0) {
      setValidationErrors(errors);
      return;
    }

    setSubmitting(true);
    const orderNumber = generateOrderNumber();
    const orderId = `ord_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const sanitizedBuyer: BuyerDetails = {
      fullName: sanitizeText(buyerDetails.fullName, 100),
      phone: sanitizeText(buyerDetails.phone, 20),
      email: sanitizeText(buyerDetails.email.toLowerCase(), 150),
      businessName: sanitizeText(buyerDetails.businessName || '', 120),
      address: sanitizeText(buyerDetails.address, 300),
      city: sanitizeText(buyerDetails.city, 80),
      gstNumber: sanitizeText((buyerDetails.gstNumber || '').toUpperCase(), 20),
    };

    // Group required kg per product to validate & deduct atomically
    const requiredKgByProduct = new Map<string, number>();
    for (const item of summary.items) {
      requiredKgByProduct.set(
        item.productId,
        (requiredKgByProduct.get(item.productId) || 0) + item.totalKg
      );
    }

    const orderItems = summary.items.map((item) => ({
      productId: item.productId,
      productName: sanitizeText(item.productName, 100),
      unit: item.unit,
      quantity: item.quantity,
      totalKg: item.totalKg,
      unitPriceInr: item.unitPriceInr,
      discountPct: item.discountPct,
      lineTotalInr: item.lineTotalInr,
    }));

    try {
      await runTransaction(db, async (transaction) => {
        // 1. Read all affected product documents first (Firestore transaction requirement)
        const productDocs: { id: string; stockKg: number; name: string }[] = [];
        for (const [productId, neededKg] of requiredKgByProduct.entries()) {
          const pRef = doc(db, 'products', productId);
          const pSnap = await transaction.get(pRef);
          if (!pSnap.exists()) {
            throw new Error('A product in your cart is no longer available.');
          }
          const data = pSnap.data();
          const currentStock = Number(data.stockKg ?? 0);
          if (currentStock < neededKg) {
            throw new Error(
              `Insufficient live stock for ${data.name || 'item'} (${currentStock} kg available, ${neededKg} kg requested).`
            );
          }
          productDocs.push({ id: productId, stockKg: currentStock, name: String(data.name || '') });
        }

        // 2. Write private /orders/{orderId}
        const orderRef = doc(db, 'orders', orderId);
        transaction.set(orderRef, {
          orderNumber,
          isGuest,
          buyerUid: isGuest ? null : authUid,
          buyerDetails: sanitizedBuyer,
          items: orderItems,
          subtotalInr: summary.subtotalInr,
          bulkSavingsInr: summary.bulkSavingsInr,
          deliveryFeeInr: summary.deliveryFeeInr,
          totalInr: summary.totalInr,
          totalKg: summary.totalKg,
          deliveryDate,
          deliverySlot,
          paymentMethod,
          paymentStatus: 'pending',
          paymentReference: sanitizeText(paymentReference, 80),
          status: 'placed',
          notes: sanitizeText(notes, 300),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        // 3. Write PII-free /orderTracking/{orderNumber} mirror atomically
        const trackingRef = doc(db, 'orderTracking', orderNumber);
        transaction.set(trackingRef, {
          orderId,
          orderNumber,
          status: 'placed',
          paymentStatus: 'pending',
          deliveryDate,
          deliverySlot,
          itemCount: orderItems.length,
          totalKg: summary.totalKg,
          totalInr: summary.totalInr,
          updatedAt: serverTimestamp(),
        });

        // 4. Atomically decrement product stock linked to this orderNumber
        for (const pInfo of productDocs) {
          const neededKg = requiredKgByProduct.get(pInfo.id) || 0;
          const nextStock = Math.max(0, pInfo.stockKg - neededKg);
          const pRef = doc(db, 'products', pInfo.id);
          transaction.update(pRef, {
            stockKg: nextStock,
            isAvailable: nextStock > 0,
            lastOrderNumber: orderNumber,
            updatedAt: serverTimestamp(),
          });
        }
      });

      const createdOrder: Order = {
        id: orderId,
        orderNumber,
        isGuest,
        buyerUid: isGuest ? null : authUid,
        buyerDetails: sanitizedBuyer,
        items: orderItems,
        subtotalInr: summary.subtotalInr,
        bulkSavingsInr: summary.bulkSavingsInr,
        deliveryFeeInr: summary.deliveryFeeInr,
        totalInr: summary.totalInr,
        totalKg: summary.totalKg,
        deliveryDate,
        deliverySlot,
        paymentMethod,
        paymentStatus: 'pending',
        paymentReference: sanitizeText(paymentReference, 80),
        status: 'placed',
        notes: sanitizeText(notes, 300),
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      onClearCart();
      setStep('cart');
      setPaymentReference('');
      setNotes('');
      onOrderCreated(createdOrder);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission')) {
        handleFirestoreError(err, OperationType.WRITE, `orders/${orderId}`);
      } else {
        setValidationErrors([msg]);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1F2421]/55 backdrop-blur-[2px] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Wholesale Cart and Checkout"
    >
      <div className="w-full max-w-xl bg-white h-full flex flex-col shadow-2xl border-l border-[#E5DED2]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#E5DED2] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#1F2421]">
              {step === 'cart' ? 'Wholesale Cart' : 'Checkout & Morning Slot'}
            </h2>
            <p className="text-xs text-[#5C655E] font-mono tabular-nums">
              {summary.items.length} lot{summary.items.length === 1 ? '' : 's'} · {summary.totalKg} kg total
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart drawer"
            className="w-10 h-10 rounded-lg flex items-center justify-center text-[#5C655E] hover:bg-[#F1ECE3] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {summary.items.length === 0 ? (
            <div className="py-16 text-center space-y-3">
              <p className="font-display text-xl font-semibold text-[#1F2421]">
                Your wholesale basket is empty
              </p>
              <p className="text-sm text-[#5C655E] max-w-xs mx-auto">
                Choose kg, 20 kg crates, or 100 kg quintals from today’s GerkiFarms lots to unlock
                automatic bulk savings.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-[#1B4332] text-white text-sm font-semibold cursor-pointer"
              >
                Browse Produce Catalog
              </button>
            </div>
          ) : step === 'cart' ? (
            <>
              <div className="space-y-3">
                {summary.items.map((item) => {
                  const exceeds = item.totalKg > item.stockKg;
                  return (
                    <div
                      key={`${item.productId}_${item.unit}`}
                      className="p-4 rounded-xl border border-[#E5DED2] bg-[#FAF7F2]/60 flex gap-3.5"
                    >
                      <div className="w-16 h-16 rounded-lg overflow-hidden border border-[#E5DED2] bg-white shrink-0">
                        <ResilientImage src={item.imageUrl} alt={item.productName} />
                      </div>
                      <div className="flex-1 min-w-0 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#1F2421] truncate">
                              {item.productName}
                            </p>
                            <p className="text-xs text-[#5C655E] font-mono tabular-nums">
                              {item.quantity} × {item.unit} ({item.totalKg} kg)
                              {item.discountPct > 0 && (
                                <span className="text-[#C85A32]"> · -{item.discountPct}%</span>
                              )}
                            </p>
                          </div>
                          <button
                            type="button"
                            aria-label={`Remove ${item.productName}`}
                            onClick={() => onRemoveItem(item.productId, item.unit)}
                            className="p-1.5 text-[#5C655E] hover:text-[#DC2626] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        {exceeds && (
                          <p className="text-xs text-[#DC2626] font-medium">
                            Only {item.stockKg} kg available in stock.
                          </p>
                        )}

                        <div className="flex items-center justify-between pt-1">
                          <div className="inline-flex items-center border border-[#E5DED2] rounded-lg bg-white">
                            <button
                              type="button"
                              aria-label="Decrease item quantity"
                              onClick={() => onUpdateQty(item.productId, item.unit, -1)}
                              className="w-8 h-8 flex items-center justify-center hover:bg-[#F1ECE3] cursor-pointer"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <span className="w-9 text-center font-mono text-xs font-semibold tabular-nums">
                              {item.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label="Increase item quantity"
                              onClick={() => onUpdateQty(item.productId, item.unit, 1)}
                              className="w-8 h-8 flex items-center justify-center hover:bg-[#F1ECE3] cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="text-right font-mono tabular-nums">
                            <p className="text-sm font-semibold text-[#1F2421]">
                              {formatInr(item.lineTotalInr)}
                            </p>
                            {item.lineSavingsInr > 0 && (
                              <p className="text-[11px] text-[#C85A32]">
                                Saved {formatInr(item.lineSavingsInr)}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="p-4 rounded-xl bg-[#FAF7F2] border border-[#E5DED2] space-y-2 text-sm">
                <div className="flex justify-between text-[#5C655E]">
                  <span>Wholesale Subtotal</span>
                  <span className="font-mono tabular-nums text-[#1F2421]">
                    {formatInr(summary.subtotalInr)}
                  </span>
                </div>
                {summary.bulkSavingsInr > 0 && (
                  <div className="flex justify-between text-[#C85A32] font-medium">
                    <span>Tiered Bulk Savings</span>
                    <span className="font-mono tabular-nums">
                      -{formatInr(summary.bulkSavingsInr)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between text-[#5C655E]">
                  <span>
                    Mandi Delivery{' '}
                    <span className="text-xs">
                      (Free above {formatInr(FREE_DELIVERY_THRESHOLD_INR)})
                    </span>
                  </span>
                  <span className="font-mono tabular-nums text-[#1F2421]">
                    {summary.deliveryFeeInr === 0 ? 'Free' : formatInr(summary.deliveryFeeInr)}
                  </span>
                </div>
                <div className="pt-2 border-t border-[#E5DED2] flex justify-between font-semibold text-base text-[#1F2421]">
                  <span>Total Payable</span>
                  <span className="font-mono tabular-nums">{formatInr(summary.totalInr)}</span>
                </div>
              </div>
            </>
          ) : (
            <form id="checkout-form" onSubmit={handlePlaceOrder} className="space-y-5">
              {/* Signed-In vs Guest Selector */}
              <div className="p-3.5 rounded-xl bg-[#FAF7F2] border border-[#E5DED2] space-y-2">
                {authUid ? (
                  <div className="flex items-center justify-between gap-3">
                    <div className="text-xs">
                      <p className="font-semibold text-[#1F2421]">
                        Signed in as {userProfile?.fullName || buyerDetails.email}
                      </p>
                      <p className="text-[#5C655E]">
                        Order and printable invoice will sync to your account across devices.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCheckoutAsGuest((prev) => !prev)}
                      className="text-xs font-medium text-[#1B4332] underline whitespace-nowrap cursor-pointer"
                    >
                      {checkoutAsGuest ? 'Use Account' : 'Order as Guest'}
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs">
                      <p className="font-semibold text-[#1F2421]">Checking out as Guest</p>
                      <p className="text-[#5C655E]">
                        Want synced order history and wholesale credit?
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenAuth}
                      className="px-3 py-1.5 rounded-lg border border-[#1B4332] text-[#1B4332] text-xs font-semibold hover:bg-[#1B4332] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Sign In / Register
                    </button>
                  </div>
                )}
              </div>

              {validationErrors.length > 0 && (
                <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-1">
                  {validationErrors.map((err) => (
                    <p key={err}>{err}</p>
                  ))}
                </div>
              )}

              {/* Buyer Details */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-[#1F2421]">Buyer & Delivery Details</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#5C655E] mb-1">
                      Contact Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={100}
                      value={buyerDetails.fullName}
                      onChange={(e) =>
                        setBuyerDetails((prev) => ({ ...prev, fullName: e.target.value }))
                      }
                      placeholder="Suresh Patil"
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5C655E] mb-1">
                      Mobile Number *
                    </label>
                    <input
                      type="tel"
                      required
                      maxLength={20}
                      value={buyerDetails.phone}
                      onChange={(e) =>
                        setBuyerDetails((prev) => ({ ...prev, phone: e.target.value }))
                      }
                      placeholder="+91 9823012345"
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#5C655E] mb-1">
                      Email Address *
                    </label>
                    <input
                      type="email"
                      required
                      maxLength={150}
                      value={buyerDetails.email}
                      onChange={(e) =>
                        setBuyerDetails((prev) => ({ ...prev, email: e.target.value }))
                      }
                      placeholder="orders@greenbazaar.in"
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5C655E] mb-1">
                      Shop / Mandi Stall Name
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={buyerDetails.businessName || ''}
                      onChange={(e) =>
                        setBuyerDetails((prev) => ({ ...prev, businessName: e.target.value }))
                      }
                      placeholder="Patil Sabzi Bhandar"
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5C655E] mb-1">
                    Delivery Street / Market Yard Address *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={300}
                    value={buyerDetails.address}
                    onChange={(e) =>
                      setBuyerDetails((prev) => ({ ...prev, address: e.target.value }))
                    }
                    placeholder="Gala No. 22, APMC Vegetable Market"
                    className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#5C655E] mb-1">
                      City / Hub *
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      value={buyerDetails.city}
                      onChange={(e) =>
                        setBuyerDetails((prev) => ({ ...prev, city: e.target.value }))
                      }
                      placeholder="Pune"
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5C655E] mb-1">
                      GSTIN (Optional for Invoice)
                    </label>
                    <input
                      type="text"
                      maxLength={20}
                      value={buyerDetails.gstNumber || ''}
                      onChange={(e) =>
                        setBuyerDetails((prev) => ({
                          ...prev,
                          gstNumber: e.target.value.toUpperCase(),
                        }))
                      }
                      placeholder="27ABCDE1234F1Z5"
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                </div>
              </div>

              {/* Delivery Date & Early-Morning Slot Picker */}
              <div className="space-y-3 pt-2 border-t border-[#E5DED2]">
                <h3 className="text-sm font-semibold text-[#1F2421]">
                  Delivery Date & Morning Mandi Slot
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#5C655E] mb-1">
                      <Calendar className="w-3.5 h-3.5 inline mr-1" />
                      Dispatch Date *
                    </label>
                    <input
                      type="date"
                      required
                      min={new Date().toISOString().slice(0, 10)}
                      value={deliveryDate}
                      onChange={(e) => setDeliveryDate(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5C655E] mb-1">
                      <Clock className="w-3.5 h-3.5 inline mr-1" />
                      Time Slot *
                    </label>
                    <select
                      value={deliverySlot}
                      onChange={(e) => setDeliverySlot(e.target.value as DeliverySlot)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                    >
                      {DELIVERY_SLOTS.map((slot) => (
                        <option key={slot} value={slot}>
                          {slot}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* PCI-Safe Settlement Method */}
              <div className="space-y-3 pt-2 border-t border-[#E5DED2]">
                <h3 className="text-sm font-semibold text-[#1F2421]">Settlement Mode</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'cod', label: 'Cash on Delivery', desc: 'Pay upon crate weigh-in' },
                      { id: 'upi_on_delivery', label: 'UPI on Delivery', desc: 'Scan verified QR at drop' },
                      {
                        id: 'wholesale_credit',
                        label: 'Account Credit',
                        desc: authUid && !checkoutAsGuest ? '7-day verified ledger' : 'Sign in required',
                      },
                    ] as const
                  ).map((method) => {
                    const disabled = method.id === 'wholesale_credit' && (!authUid || checkoutAsGuest);
                    return (
                      <button
                        key={method.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => setPaymentMethod(method.id)}
                        className={`p-3 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          paymentMethod === method.id
                            ? 'border-[#1B4332] bg-[#FAF7F2]'
                            : 'border-[#E5DED2] bg-white hover:bg-[#FAF7F2]/60'
                        }`}
                      >
                        <p className="text-xs font-semibold text-[#1F2421]">{method.label}</p>
                        <p className="text-[11px] text-[#5C655E] mt-0.5">{method.desc}</p>
                      </button>
                    );
                  })}
                </div>

                {paymentMethod === 'upi_on_delivery' && (
                  <div>
                    <label className="block text-xs font-medium text-[#5C655E] mb-1">
                      Optional UPI UTR / Transaction Reference (Never enter PIN)
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                      placeholder="UTR402918273645 (optional)"
                      className="w-full min-h-[40px] px-3 py-2 text-sm font-mono border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[#5C655E] mb-1">
                    Crate / Grading Notes (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="E.g. Pack semi-ripe tomatoes for 2-day shelf life"
                    className="w-full min-h-[40px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                  />
                </div>
              </div>

              <div className="flex items-start gap-2 text-xs text-[#5C655E] bg-[#FAF7F2] p-3 rounded-lg border border-[#E5DED2]">
                <ShieldCheck className="w-4 h-4 text-[#1B4332] shrink-0 mt-0.5" />
                <span>
                  Stock is reserved atomically on confirmation. Payment status starts as{' '}
                  <strong>Pending</strong> and is verified by GerkiFarms upon dispatch settlement.
                </span>
              </div>
            </form>
          )}
        </div>

        {/* Footer CTA */}
        {summary.items.length > 0 && (
          <div className="px-6 py-4 border-t border-[#E5DED2] bg-[#FAF7F2] flex items-center justify-between gap-3 shrink-0">
            {step === 'checkout' ? (
              <>
                <button
                  type="button"
                  onClick={() => setStep('cart')}
                  className="min-h-[44px] px-4 py-2.5 rounded-lg border border-[#E5DED2] bg-white text-sm font-medium text-[#1F2421] hover:bg-[#F1ECE3] cursor-pointer whitespace-nowrap"
                >
                  Back to Cart
                </button>
                <button
                  type="submit"
                  form="checkout-form"
                  disabled={submitting || summary.hasStockIssue}
                  className="flex-1 min-h-[44px] px-5 py-2.5 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  {submitting
                    ? 'Confirming Stock & Placing Order...'
                    : `Place Order · ${formatInr(summary.totalInr)}`}
                </button>
              </>
            ) : (
              <>
                <div>
                  <p className="text-xs text-[#5C655E]">Total Payable</p>
                  <p className="font-mono text-lg font-bold text-[#1F2421] tabular-nums">
                    {formatInr(summary.totalInr)}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={summary.hasStockIssue}
                  onClick={() => setStep('checkout')}
                  className="min-h-[44px] px-6 py-2.5 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  Proceed to Checkout
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
