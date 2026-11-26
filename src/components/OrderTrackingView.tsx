import React, { useState } from 'react';
import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { FileText, Search, ShieldCheck } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatInr, toDateObject } from '../lib/pricingAndSecurity';
import type { Order, OrderTracking } from '../types';

interface OrderTrackingViewProps {
  mode: 'track' | 'my_orders';
  myOrders: Order[];
  authUid: string | null;
  recentGuestOrders: Order[];
  onOpenAuth: () => void;
  onInspectInvoice: (order: Order) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

const TIMELINE = ['placed', 'confirmed', 'packed', 'dispatched', 'delivered'] as const;

export const OrderTrackingView: React.FC<OrderTrackingViewProps> = ({
  mode,
  myOrders,
  authUid,
  recentGuestOrders,
  onOpenAuth,
  onInspectInvoice,
  onNotify,
}) => {
  const [lookupCode, setLookupCode] = useState('');
  const [searching, setSearching] = useState(false);
  const [trackingResult, setTrackingResult] = useState<OrderTracking | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const handleTrackLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = lookupCode.trim().toUpperCase();
    setLookupError(null);
    setTrackingResult(null);

    if (!/^[A-Z0-9_-]{6,40}$/.test(code)) {
      setLookupError('Enter a valid GerkiFarms Order ID (e.g., GF-2026-A8K9P2).');
      return;
    }

    setSearching(true);
    try {
      const snap = await getDoc(doc(db, 'orderTracking', code));
      if (!snap.exists()) {
        setLookupError(`No dispatch record found for ${code}. Check your invoice and try again.`);
      } else {
        setTrackingResult(snap.data() as OrderTracking);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `orderTracking/${code}`);
    } finally {
      setSearching(false);
    }
  };

  const handleCancelPlacedOrder = async (order: Order) => {
    if (!authUid || order.status !== 'placed') return;
    setCancellingId(order.id);
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'orders', order.id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'orderTracking', order.orderNumber), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      onNotify('info', `Order ${order.orderNumber} cancelled.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Guest & Live Order ID Lookup */}
      <section className="bg-white border border-[#E5DED2] rounded-xl p-6 sm:p-8 space-y-5">
        <div className="max-w-xl space-y-1.5">
          <h1 className="font-display text-2xl sm:text-3xl font-semibold text-[#1F2421]">
            {mode === 'track' ? 'Track Wholesale Dispatch' : 'My Synced Wholesale Orders'}
          </h1>
          <p className="text-sm text-[#5C655E]">
            Look up any signed-in or guest order using its exact Order ID. For buyer privacy, public
            tracking displays only fulfillment status and schedule without exposing personal contact
            details.
          </p>
        </div>

        <form onSubmit={handleTrackLookup} className="flex flex-col sm:flex-row gap-3 max-w-xl">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-[#5C655E] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={lookupCode}
              onChange={(e) => setLookupCode(e.target.value.toUpperCase())}
              placeholder="Enter Order ID (e.g. GF-2026-XXXXXX)"
              maxLength={40}
              className="w-full min-h-[44px] pl-10 pr-4 py-2.5 text-sm font-mono bg-[#FAF7F2] border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="min-h-[44px] px-5 py-2.5 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60"
          >
            {searching ? 'Checking...' : 'Track Order'}
          </button>
        </form>

        {lookupError && (
          <p className="text-xs font-medium text-[#DC2626] bg-red-50 border border-red-200 rounded-lg px-4 py-3 max-w-xl">
            {lookupError}
          </p>
        )}

        {trackingResult && (
          <div className="p-5 rounded-xl bg-[#FAF7F2] border border-[#E5DED2] space-y-4 max-w-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-mono text-base font-bold text-[#1F2421]">
                  {trackingResult.orderNumber}
                </p>
                <p className="text-xs text-[#5C655E]">
                  Dispatch: <strong className="text-[#1F2421]">{trackingResult.deliveryDate}</strong> ·{' '}
                  {trackingResult.deliverySlot}
                </p>
              </div>
              <div className="text-right font-mono tabular-nums">
                <p className="text-sm font-bold text-[#1F2421]">
                  {formatInr(trackingResult.totalInr)}
                </p>
                <p className="text-xs text-[#5C655E]">
                  {trackingResult.itemCount} lot(s) · {trackingResult.totalKg} kg
                </p>
              </div>
            </div>

            {trackingResult.status === 'cancelled' ? (
              <p className="text-xs font-semibold text-[#DC2626]">Status: Order Cancelled</p>
            ) : (
              <div className="grid grid-cols-5 gap-2">
                {TIMELINE.map((st, idx) => {
                  const activeIdx = TIMELINE.indexOf(
                    trackingResult.status as (typeof TIMELINE)[number]
                  );
                  return (
                    <div key={st} className="space-y-1">
                      <div
                        className={`h-1.5 rounded-full ${
                          idx <= activeIdx ? 'bg-[#1B4332]' : 'bg-[#E5DED2]'
                        }`}
                      />
                      <p
                        className={`text-[11px] capitalize ${
                          idx <= activeIdx ? 'font-semibold text-[#1F2421]' : 'text-[#5C655E]'
                        }`}
                      >
                        {st}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between text-xs pt-2 border-t border-[#E5DED2] text-[#5C655E]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#1B4332]" />
                PII-protected live status feed
              </span>
              <span>
                Payment:{' '}
                <strong
                  className={
                    trackingResult.paymentStatus === 'verified'
                      ? 'text-[#16A34A]'
                      : 'text-[#D97706]'
                  }
                >
                  {trackingResult.paymentStatus === 'verified' ? 'Verified Paid' : 'Pending'}
                </strong>
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Signed-In Buyer Synced Order History */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#1F2421]">
              {authUid ? 'Your Account Orders' : 'Recent Guest Orders on This Device'}
            </h2>
            <p className="text-xs text-[#5C655E]">
              {authUid
                ? 'Synced across all phones and laptops signed into your GerkiFarms account'
                : 'Sign in to sync your order history permanently across devices'}
            </p>
          </div>
          {!authUid && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[40px] px-4 py-2 rounded-lg border border-[#1B4332] text-[#1B4332] text-xs font-semibold hover:bg-[#1B4332] hover:text-white transition-colors cursor-pointer"
            >
              Sign In to Sync Orders
            </button>
          )}
        </div>

        {(authUid ? myOrders : recentGuestOrders).length === 0 ? (
          <div className="bg-white border border-[#E5DED2] rounded-xl p-10 text-center space-y-2">
            <p className="text-base font-semibold text-[#1F2421]">No wholesale orders yet</p>
            <p className="text-sm text-[#5C655E]">
              Place an order from the catalog and your live status and printable GST invoice will
              appear right here.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {(authUid ? myOrders : recentGuestOrders).map((order) => (
              <div
                key={order.id}
                className="bg-white border border-[#E5DED2] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C655E]">
                    <span className="font-mono font-bold text-sm text-[#1F2421]">
                      {order.orderNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {toDateObject(order.createdAt).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize font-semibold text-[#1B4332]">{order.status}</span>
                  </div>
                  <p className="text-sm text-[#1F2421] truncate">
                    {order.items.map((i) => `${i.productName} (${i.totalKg} kg)`).join(', ')}
                  </p>
                  <p className="text-xs text-[#5C655E]">
                    Slot: {order.deliveryDate} · {order.deliverySlot} · Payment:{' '}
                    <span
                      className={
                        order.paymentStatus === 'verified'
                          ? 'text-[#16A34A] font-semibold'
                          : 'text-[#D97706] font-medium'
                      }
                    >
                      {order.paymentStatus === 'verified' ? 'Verified Paid' : 'Pending'}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  <div className="text-left sm:text-right font-mono tabular-nums mr-1">
                    <p className="text-base font-bold text-[#1F2421]">{formatInr(order.totalInr)}</p>
                    <p className="text-xs text-[#5C655E]">{order.totalKg} kg</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onInspectInvoice(order)}
                    className="min-h-[40px] px-3.5 py-2 rounded-lg border border-[#E5DED2] bg-[#FAF7F2] hover:bg-[#F1ECE3] text-xs font-semibold text-[#1F2421] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Invoice
                  </button>
                  {authUid && order.status === 'placed' && (
                    <button
                      type="button"
                      disabled={cancellingId === order.id}
                      onClick={() => handleCancelPlacedOrder(order)}
                      className="min-h-[40px] px-3.5 py-2 rounded-lg border border-red-200 text-xs font-semibold text-[#DC2626] hover:bg-red-50 cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      {cancellingId === order.id ? 'Cancelling...' : 'Cancel'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
