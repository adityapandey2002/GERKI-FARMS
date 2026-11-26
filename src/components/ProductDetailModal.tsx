import React, { useState } from 'react';
import { Minus, Plus, ShoppingBasket, X } from 'lucide-react';
import { formatInr, getUnitEffectivePrice } from '../lib/pricingAndSecurity';
import type { Product, WholesaleUnit } from '../types';
import { ResilientImage } from './ResilientImage';

interface ProductDetailModalProps {
  product: Product | null;
  onClose: () => void;
  onAddToCart: (product: Product, unit: WholesaleUnit, quantity: number) => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product,
  onClose,
  onAddToCart,
}) => {
  const [unit, setUnit] = useState<WholesaleUnit>('crate');
  const [quantity, setQuantity] = useState(1);

  if (!product) return null;

  const tiers: { unit: WholesaleUnit; label: string; detail: string }[] = [
    { unit: 'kg', label: 'Loose Kilogram', detail: `Min ${product.minOrderKg} kg` },
    { unit: 'crate', label: `Wholesale Crate (${product.crateWeightKg} kg)`, detail: `${product.crateDiscountPct}% bulk discount` },
    { unit: 'quintal', label: `Mandi Quintal (${product.quintalWeightKg} kg)`, detail: `${product.quintalDiscountPct}% bulk discount` },
  ];

  const pricing = getUnitEffectivePrice(product, unit);
  const totalKg = pricing.weightKg * quantity;
  const totalInr = pricing.finalUnitPriceInr * quantity;
  const totalSavings = pricing.savingsPerUnitInr * quantity;
  const exceedsStock = totalKg > product.stockKg;
  const outOfStock = !product.isAvailable || product.stockKg <= 0;

  const handleConfirmAdd = () => {
    if (outOfStock || exceedsStock) return;
    onAddToCart(product, unit, quantity);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1F2421]/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdp-title"
    >
      <div className="bg-white border border-[#E5DED2] rounded-xl w-full max-w-3xl max-h-[92dvh] overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5DED2] sticky top-0 bg-white z-10">
          <div className="text-xs text-[#5C655E] flex items-center gap-1.5 truncate">
            <span>{product.category}</span>
            <span>·</span>
            <span>{product.origin}</span>
            <span>·</span>
            <span>{product.grade}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close product details"
            className="w-10 h-10 rounded-lg flex items-center justify-center text-[#5C655E] hover:bg-[#F1ECE3] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          <div className="md:col-span-5 space-y-4">
            <div className="aspect-[4/3] rounded-xl overflow-hidden border border-[#E5DED2] bg-[#F1ECE3]">
              <ResilientImage
                src={product.imageUrl}
                alt={product.name}
                className="w-full h-full object-cover"
                fallbackTitle={product.name}
              />
            </div>
            <div className="p-4 rounded-lg bg-[#FAF7F2] border border-[#E5DED2] space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[#5C655E]">Farm Origin</span>
                <span className="font-medium text-[#1F2421]">{product.origin}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5C655E]">Variety / Spec</span>
                <span className="font-medium text-[#1F2421]">{product.variety || product.grade}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5C655E]">Available Stock</span>
                <span className="font-mono font-semibold text-[#1B4332] tabular-nums">
                  {product.stockKg} kg
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5C655E]">Supplier</span>
                <span className="font-medium text-[#1F2421]">{product.vendorName}</span>
              </div>
            </div>
          </div>

          <div className="md:col-span-7 space-y-5">
            <div>
              <h2 id="pdp-title" className="font-display text-2xl sm:text-3xl font-semibold text-[#1F2421]">
                {product.name}
              </h2>
              <p className="text-sm text-[#5C655E] mt-2 leading-relaxed">{product.description}</p>
            </div>

            {/* Wholesale Tier Selection */}
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#1F2421]">Select Wholesale Pack Tier</p>
              <div className="space-y-2">
                {tiers.map((tier) => {
                  const tp = getUnitEffectivePrice(product, tier.unit);
                  const selected = unit === tier.unit;
                  return (
                    <button
                      key={tier.unit}
                      type="button"
                      onClick={() => {
                        setUnit(tier.unit);
                        setQuantity(tier.unit === 'kg' ? Math.max(1, product.minOrderKg) : 1);
                      }}
                      className={`w-full p-3.5 rounded-lg border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#1B4332] bg-[#FAF7F2]'
                          : 'border-[#E5DED2] bg-white hover:bg-[#FAF7F2]/60'
                      }`}
                    >
                      <div>
                        <p className="text-sm font-semibold text-[#1F2421]">{tier.label}</p>
                        <p className="text-xs text-[#5C655E]">
                          ₹{tp.effectivePerKgInr}/kg ·{' '}
                          <span className={tp.discountPct > 0 ? 'text-[#C85A32] font-medium' : ''}>
                            {tier.detail}
                          </span>
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <p className="text-sm font-semibold text-[#1F2421]">
                          {formatInr(tp.finalUnitPriceInr)}
                        </p>
                        {tp.discountPct > 0 && (
                          <p className="text-[11px] text-[#5C655E] line-through">
                            {formatInr(tp.basePriceInr)}
                          </p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quantity & Live Total */}
            <div className="pt-4 border-t border-[#E5DED2] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-[#5C655E]">Quantity</span>
                  <div className="inline-flex items-center border border-[#E5DED2] rounded-lg bg-[#FAF7F2]">
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      className="w-10 h-10 flex items-center justify-center text-[#1F2421] hover:bg-[#F1ECE3] rounded-l-lg cursor-pointer"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={500}
                      value={quantity}
                      onChange={(e) =>
                        setQuantity(Math.max(1, Math.min(500, Number(e.target.value) || 1)))
                      }
                      className="w-14 text-center font-mono text-sm font-semibold bg-transparent focus:outline-none tabular-nums"
                    />
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      onClick={() => setQuantity((q) => Math.min(500, q + 1))}
                      className="w-10 h-10 flex items-center justify-center text-[#1F2421] hover:bg-[#F1ECE3] rounded-r-lg cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="text-right">
                  <p className="font-mono text-xl font-bold text-[#1F2421] tabular-nums">
                    {formatInr(totalInr)}
                  </p>
                  <p className="text-xs text-[#5C655E] font-mono tabular-nums">
                    {totalKg} kg total
                    {totalSavings > 0 && (
                      <span className="text-[#C85A32] font-semibold">
                        {' '}
                        · You save {formatInr(totalSavings)}
                      </span>
                    )}
                  </p>
                </div>
              </div>

              {exceedsStock && !outOfStock && (
                <p className="text-xs text-[#DC2626] font-medium">
                  Requested {totalKg} kg exceeds available stock ({product.stockKg} kg). Reduce
                  quantity or pick a smaller unit.
                </p>
              )}

              <button
                type="button"
                disabled={outOfStock || exceedsStock}
                onClick={handleConfirmAdd}
                className="w-full min-h-[46px] px-5 py-3 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <ShoppingBasket className="w-4 h-4" />
                {outOfStock ? 'Currently Out of Stock' : `Add ${quantity} ${unit}${quantity > 1 ? 's' : ''} to Wholesale Cart`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
