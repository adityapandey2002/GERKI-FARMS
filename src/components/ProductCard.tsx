import React, { useState } from 'react';
import { AlertTriangle, Check, Plus } from 'lucide-react';
import {
  formatInr,
  getUnitEffectivePrice,
  isCriticalLowStock,
} from '../lib/pricingAndSecurity';
import type { Product, WholesaleUnit } from '../types';
import { ResilientImage } from './ResilientImage';

interface ProductCardProps {
  product: Product;
  onAddToCart: (product: Product, unit: WholesaleUnit, quantity: number) => void;
  onInspect: (product: Product) => void;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  onAddToCart,
  onInspect,
}) => {
  const [unit, setUnit] = useState<WholesaleUnit>(() =>
    product.stockKg > 0 && product.stockKg < product.crateWeightKg ? 'kg' : 'crate'
  );
  const [justAdded, setJustAdded] = useState(false);

  const pricing = getUnitEffectivePrice(product, unit);
  const outOfStock = !product.isAvailable || product.stockKg <= 0;
  const criticalLowStock = isCriticalLowStock(product);
  const lowStock = !outOfStock && product.stockKg <= product.lowStockThresholdKg;
  const insufficientForUnit = pricing.weightKg > product.stockKg;

  const handleQuickAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (outOfStock) return;
    const chosenUnit = insufficientForUnit ? 'kg' : unit;
    const qty = chosenUnit === 'kg' ? Math.min(product.minOrderKg, product.stockKg) : 1;
    onAddToCart(product, chosenUnit, Math.max(1, qty));
    setJustAdded(true);
    window.setTimeout(() => setJustAdded(false), 1100);
  };

  return (
    <article
      className={`bg-white border rounded-xl overflow-hidden flex flex-col hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 ${
        criticalLowStock ? 'border-[#C85A32]/60' : 'border-[#E5DED2]'
      }`}
    >
      <button
        type="button"
        onClick={() => onInspect(product)}
        className="text-left focus-visible:outline-2 focus-visible:outline-[#1B4332] cursor-pointer"
      >
        <div className="aspect-[4/3] w-full bg-[#F1ECE3] overflow-hidden relative">
          <ResilientImage
            src={product.imageUrl}
            alt={`${product.name} — ${product.origin}`}
            className="w-full h-full object-cover"
            fallbackTitle={product.name}
          />
          {criticalLowStock && (
            <div
              role="status"
              aria-label={`Low stock alert: only ${product.stockKg} kg remaining`}
              className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#C85A32] text-white text-[11px] font-semibold shadow-sm whitespace-nowrap"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="font-mono tabular-nums">
                Low Stock · {product.stockKg} kg left
              </span>
            </div>
          )}
          {outOfStock && (
            <div className="absolute inset-0 bg-[#1F2421]/55 flex items-center justify-center">
              <span className="px-3 py-1.5 rounded-md bg-white text-xs font-semibold text-[#DC2626]">
                Out of Stock
              </span>
            </div>
          )}
        </div>

        <div className="p-5 pb-3 space-y-1.5">
          {/* Zero-pill clean inline metadata */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#5C655E]">
            <span>{product.category}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{product.origin}</span>
          </div>

          <h3 className="text-base font-semibold text-[#1F2421] leading-snug line-clamp-1">
            {product.name}
          </h3>

          <div className="flex items-center justify-between gap-2 text-xs pt-0.5">
            <span className="text-[#5C655E]">{product.grade}</span>
            <span
              className={`font-mono font-medium tabular-nums ${
                outOfStock
                  ? 'text-[#DC2626]'
                  : criticalLowStock
                    ? 'text-[#C85A32] font-semibold'
                    : lowStock
                      ? 'text-[#D97706]'
                      : 'text-[#16A34A]'
              }`}
            >
              {outOfStock
                ? '0 kg left'
                : criticalLowStock
                  ? `Urgent · ${product.stockKg} kg`
                  : lowStock
                    ? `Low · ${product.stockKg} kg`
                    : `${product.stockKg} kg ready`}
            </span>
          </div>
        </div>
      </button>

      {/* Interactive Bulk Unit Switcher */}
      <div className="px-5 pb-5 mt-auto space-y-3">
        <div className="grid grid-cols-3 gap-1 p-1 bg-[#FAF7F2] border border-[#E5DED2] rounded-lg">
          {(
            [
              { key: 'kg', label: '1 kg' },
              { key: 'crate', label: `Crate (${product.crateWeightKg}k)` },
              { key: 'quintal', label: 'Quintal' },
            ] as const
          ).map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => setUnit(option.key)}
              className={`py-1.5 px-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap truncate ${
                unit === option.key
                  ? 'bg-[#1B4332] text-white'
                  : 'text-[#5C655E] hover:text-[#1F2421]'
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        <div className="flex items-end justify-between gap-2 pt-1">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-lg font-semibold text-[#1F2421] tabular-nums">
                {formatInr(pricing.finalUnitPriceInr)}
              </span>
              {pricing.discountPct > 0 && (
                <span className="font-mono text-xs text-[#5C655E] line-through tabular-nums">
                  {formatInr(pricing.basePriceInr)}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#5C655E] font-mono tabular-nums">
              ₹{pricing.effectivePerKgInr}/kg
              {pricing.discountPct > 0 && (
                <span className="text-[#C85A32] font-semibold"> · Save {pricing.discountPct}%</span>
              )}
            </p>
          </div>

          <button
            type="button"
            disabled={outOfStock}
            onClick={handleQuickAdd}
            className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
              justAdded
                ? 'bg-[#16A34A] text-white'
                : 'bg-[#1B4332] hover:bg-[#143326] text-white'
            }`}
          >
            {justAdded ? (
              <>
                <Check className="w-3.5 h-3.5" />
                Added
              </>
            ) : (
              <>
                <Plus className="w-3.5 h-3.5" />
                {insufficientForUnit && !outOfStock ? 'Add kg' : 'Add'}
              </>
            )}
          </button>
        </div>
      </div>
    </article>
  );
};
