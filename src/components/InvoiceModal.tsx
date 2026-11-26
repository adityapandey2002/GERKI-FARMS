import React from 'react';
import { Printer, X } from 'lucide-react';
import { formatInr, toDateObject } from '../lib/pricingAndSecurity';
import type { Order } from '../types';
import { GerkiLogo } from './GerkiLogo';

interface InvoiceModalProps {
  order: Order | null;
  onClose: () => void;
}

const ORDER_STEPS = ['placed', 'confirmed', 'packed', 'dispatched', 'delivered'] as const;

export const InvoiceModal: React.FC<InvoiceModalProps> = ({ order, onClose }) => {
  if (!order) return null;

  const createdDate = toDateObject(order.createdAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  const activeStepIdx = ORDER_STEPS.indexOf(order.status as (typeof ORDER_STEPS)[number]);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1F2421]/65 flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invoice-title"
    >
      <div className="print-only-container bg-white border border-[#E5DED2] rounded-xl w-full max-w-3xl max-h-[92dvh] overflow-y-auto shadow-2xl">
        {/* Action Bar (hidden when printing) */}
        <div className="no-print px-6 py-3.5 border-b border-[#E5DED2] bg-[#FAF7F2] flex items-center justify-between gap-3 sticky top-0 z-10">
          <p className="text-xs font-medium text-[#5C655E]">
            Wholesale Tax Invoice · <span className="font-mono text-[#1F2421]">{order.orderNumber}</span>
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice"
              className="w-10 h-10 rounded-lg border border-[#E5DED2] bg-white hover:bg-[#F1ECE3] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Invoice Content */}
        <div className="p-6 sm:p-8 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E5DED2] pb-6">
            <div className="space-y-1.5">
              <GerkiLogo />
              <p className="text-xs text-[#5C655E]">
                GerkiFarms Agro Wholesale Hub · Direct Mandi Dispatch
              </p>
              <p className="text-xs text-[#5C655E]">
                Email: dispatch@gerkifarms.in · Verified Agricultural Produce (0% Fresh Veg GST)
              </p>
            </div>
            <div className="text-left sm:text-right space-y-1">
              <h2 id="invoice-title" className="font-display text-2xl font-semibold text-[#1F2421]">
                Wholesale Invoice
              </h2>
              <p className="font-mono text-sm font-semibold text-[#1B4332]">{order.orderNumber}</p>
              <p className="text-xs text-[#5C655E]">Issued: {createdDate}</p>
            </div>
          </div>

          {/* Live Order Progress Strip */}
          <div className="no-print p-4 rounded-lg bg-[#FAF7F2] border border-[#E5DED2] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[#1F2421]">
                Fulfillment Status:{' '}
                <span className="capitalize text-[#1B4332]">{order.status}</span>
              </span>
              <span className="text-[#5C655E]">
                Payment:{' '}
                <strong
                  className={
                    order.paymentStatus === 'verified' ? 'text-[#16A34A]' : 'text-[#D97706]'
                  }
                >
                  {order.paymentStatus === 'verified' ? 'Verified Paid' : 'Pending Settlement'}
                </strong>
              </span>
            </div>
            {order.status !== 'cancelled' ? (
              <div className="grid grid-cols-5 gap-1.5">
                {ORDER_STEPS.map((st, idx) => (
                  <div key={st} className="space-y-1">
                    <div
                      className={`h-1.5 rounded-full ${
                        idx <= activeStepIdx ? 'bg-[#1B4332]' : 'bg-[#E5DED2]'
                      }`}
                    />
                    <p
                      className={`text-[10px] capitalize truncate ${
                        idx <= activeStepIdx ? 'text-[#1F2421] font-semibold' : 'text-[#5C655E]'
                      }`}
                    >
                      {st}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs font-medium text-[#DC2626]">This order was cancelled.</p>
            )}
          </div>

          {/* Bill To & Dispatch Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 text-xs">
            <div className="space-y-1">
              <p className="font-semibold text-[#5C655E]">Billed & Delivered To</p>
              <p className="text-sm font-semibold text-[#1F2421]">
                {order.buyerDetails.businessName || order.buyerDetails.fullName}
              </p>
              <p className="text-[#1F2421]">{order.buyerDetails.fullName}</p>
              <p className="text-[#5C655E]">
                {order.buyerDetails.address}, {order.buyerDetails.city}
              </p>
              <p className="text-[#5C655E] font-mono">
                {order.buyerDetails.phone} · {order.buyerDetails.email}
              </p>
              {order.buyerDetails.gstNumber && (
                <p className="font-mono text-[#1F2421]">GSTIN: {order.buyerDetails.gstNumber}</p>
              )}
            </div>

            <div className="space-y-1 sm:text-right">
              <p className="font-semibold text-[#5C655E]">Dispatch Schedule & Settlement</p>
              <p className="text-sm font-semibold text-[#1F2421] font-mono">
                {order.deliveryDate}
              </p>
              <p className="text-[#1F2421]">{order.deliverySlot}</p>
              <p className="text-[#5C655E] capitalize">
                Mode: {order.paymentMethod.replace(/_/g, ' ')}
              </p>
              {order.paymentReference && (
                <p className="font-mono text-[#1F2421]">Ref/UTR: {order.paymentReference}</p>
              )}
              <p className="text-[#5C655E]">
                Account Type: {order.isGuest ? 'Guest Wholesale Order' : 'Verified Member Account'}
              </p>
            </div>
          </div>

          {/* Itemized Table */}
          <div className="overflow-x-auto border border-[#E5DED2] rounded-lg">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="bg-[#FAF7F2] border-b border-[#E5DED2] text-[#5C655E] text-xs">
                  <th className="py-3 px-4 font-semibold">Vegetable Lot</th>
                  <th className="py-3 px-3 font-semibold text-right">Pack / Qty</th>
                  <th className="py-3 px-3 font-semibold text-right">Net Weight</th>
                  <th className="py-3 px-3 font-semibold text-right">Unit Rate</th>
                  <th className="py-3 px-4 font-semibold text-right">Line Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5DED2]">
                {order.items.map((item, index) => (
                  <tr key={`${item.productId}_${index}`}>
                    <td className="py-3 px-4 font-medium text-[#1F2421]">
                      {item.productName}
                      {item.discountPct > 0 && (
                        <span className="block text-[11px] text-[#C85A32]">
                          {item.discountPct}% wholesale tier discount applied
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {item.quantity} × {item.unit}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {item.totalKg} kg
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatInr(item.unitPriceInr)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                      {formatInr(item.lineTotalInr)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals Summary */}
          <div className="flex flex-col sm:items-end space-y-2 text-sm">
            <div className="w-full sm:w-72 space-y-2">
              <div className="flex justify-between text-[#5C655E]">
                <span>Total Weight</span>
                <span className="font-mono tabular-nums text-[#1F2421]">{order.totalKg} kg</span>
              </div>
              <div className="flex justify-between text-[#5C655E]">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums text-[#1F2421]">
                  {formatInr(order.subtotalInr)}
                </span>
              </div>
              {order.bulkSavingsInr > 0 && (
                <div className="flex justify-between text-[#C85A32]">
                  <span>Wholesale Bulk Savings</span>
                  <span className="font-mono tabular-nums">
                    -{formatInr(order.bulkSavingsInr)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-[#5C655E]">
                <span>Dispatch / Delivery</span>
                <span className="font-mono tabular-nums text-[#1F2421]">
                  {order.deliveryFeeInr === 0 ? 'Free' : formatInr(order.deliveryFeeInr)}
                </span>
              </div>
              <div className="pt-2 border-t border-[#E5DED2] flex justify-between text-base font-bold text-[#1F2421]">
                <span>Grand Total</span>
                <span className="font-mono tabular-nums">{formatInr(order.totalInr)}</span>
              </div>
            </div>
          </div>

          {order.notes && (
            <div className="p-3.5 rounded-lg bg-[#FAF7F2] border border-[#E5DED2] text-xs text-[#5C655E]">
              <strong className="text-[#1F2421]">Buyer Notes:</strong> {order.notes}
            </div>
          )}

          <p className="text-[11px] text-[#5C655E] border-t border-[#E5DED2] pt-4">
            Save your Order ID <strong className="font-mono text-[#1F2421]">{order.orderNumber}</strong>{' '}
            to track live packing and morning mandi dispatch anytime on GerkiFarms.
          </p>
        </div>
      </div>
    </div>
  );
};
