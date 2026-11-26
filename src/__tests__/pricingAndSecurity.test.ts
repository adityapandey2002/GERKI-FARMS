import { describe, expect, it } from 'vitest';
import {
  calculateCartSummary,
  calculateLineItem,
  computeCategoryStockHealth,
  computeDailySalesTrends,
  FREE_DELIVERY_THRESHOLD_INR,
  generateOrderNumber,
  getEmbedVideoUrl,
  getLowStockProducts,
  getUnitEffectivePrice,
  isCriticalLowStock,
  isSafeAssetUrl,
  isValidStatusTransition,
  STANDARD_DELIVERY_FEE_INR,
  validateCheckoutBuyer,
  validatePasswordStrength,
  validateProductPayload,
  validateSiteAssetPayload,
} from '../lib/pricingAndSecurity';
import type { Order, Product } from '../types';

const sampleOnion: Product = {
  id: 'prod_onion',
  name: 'Nashik Red Onion',
  category: 'Onions & Alliums',
  origin: 'Lasalgaon',
  grade: 'A+ Export',
  pricePerKg: 40,
  crateWeightKg: 20,
  crateDiscountPct: 10,
  quintalWeightKg: 100,
  quintalDiscountPct: 15,
  stockKg: 500,
  lowStockThresholdKg: 100,
  minOrderKg: 5,
  imageUrl: '/src/assets/images/veg_onion_potato_1795661860265.jpg',
  description: 'Sun cured export onions',
  isAvailable: true,
  vendorUid: 'vendor_1',
  vendorName: 'GerkiFarms',
};

const sampleLowSpinach: Product = {
  ...sampleOnion,
  id: 'prod_palak',
  name: 'Fresh Green Palak',
  category: 'Leafy Greens',
  pricePerKg: 50,
  stockKg: 40,
  lowStockThresholdKg: 80,
};

describe('Tiered INR Wholesale Pricing', () => {
  it('calculates kg, crate, and quintal tier discounts accurately', () => {
    const kg = getUnitEffectivePrice(sampleOnion, 'kg');
    expect(kg.weightKg).toBe(1);
    expect(kg.finalUnitPriceInr).toBe(40);
    expect(kg.savingsPerUnitInr).toBe(0);

    const crate = getUnitEffectivePrice(sampleOnion, 'crate');
    expect(crate.weightKg).toBe(20);
    expect(crate.basePriceInr).toBe(800);
    expect(crate.finalUnitPriceInr).toBe(720);
    expect(crate.savingsPerUnitInr).toBe(80);
    expect(crate.effectivePerKgInr).toBe(36);

    const quintal = getUnitEffectivePrice(sampleOnion, 'quintal');
    expect(quintal.weightKg).toBe(100);
    expect(quintal.basePriceInr).toBe(4000);
    expect(quintal.finalUnitPriceInr).toBe(3400);
    expect(quintal.savingsPerUnitInr).toBe(600);
  });

  it('applies free delivery threshold and detects insufficient stock in cart summary', () => {
    const smallOrder = calculateCartSummary(
      [{ productId: 'prod_onion', unit: 'crate', quantity: 2 }],
      [sampleOnion, sampleLowSpinach]
    );
    expect(smallOrder.subtotalInr).toBe(1440);
    expect(smallOrder.bulkSavingsInr).toBe(160);
    expect(smallOrder.deliveryFeeInr).toBe(STANDARD_DELIVERY_FEE_INR);
    expect(smallOrder.totalInr).toBe(1440 + STANDARD_DELIVERY_FEE_INR);
    expect(smallOrder.hasStockIssue).toBe(false);

    const freeDeliveryOrder = calculateCartSummary(
      [{ productId: 'prod_onion', unit: 'quintal', quantity: 1 }],
      [sampleOnion]
    );
    expect(freeDeliveryOrder.subtotalInr).toBeGreaterThanOrEqual(FREE_DELIVERY_THRESHOLD_INR);
    expect(freeDeliveryOrder.deliveryFeeInr).toBe(0);

    const oversoldOrder = calculateCartSummary(
      [{ productId: 'prod_palak', unit: 'quintal', quantity: 1 }],
      [sampleLowSpinach]
    );
    expect(oversoldOrder.hasStockIssue).toBe(true);
  });

  it('clamps line item quantities safely within bounds [1, 500]', () => {
    const clampedHigh = calculateLineItem(sampleOnion, 'kg', 99999);
    expect(clampedHigh.quantity).toBe(500);
    const clampedLow = calculateLineItem(sampleOnion, 'kg', -5);
    expect(clampedLow.quantity).toBe(1);
  });
});

describe('Security Validation, URL Hygiene & Input Guards', () => {
  it('blocks XSS javascript:, data:, and insecure http:// URLs', () => {
    expect(isSafeAssetUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeAssetUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeAssetUrl('http://insecure.example.com/veg.jpg')).toBe(false);
    expect(isSafeAssetUrl('https://cdn.gerkifarms.in/photo.jpg')).toBe(true);
    expect(isSafeAssetUrl('/src/assets/images/veg_onion_potato_1795661860265.jpg')).toBe(true);
  });

  it('sanitizes YouTube, Vimeo, and direct MP4 video URLs safely', () => {
    expect(getEmbedVideoUrl('https://www.youtube.com/watch?v=aqz-KE-bpKQ')).toEqual({
      kind: 'iframe',
      src: 'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?rel=0',
    });
    expect(getEmbedVideoUrl('https://cdn.gerkifarms.in/packhouse.mp4')).toEqual({
      kind: 'video',
      src: 'https://cdn.gerkifarms.in/packhouse.mp4',
    });
    expect(getEmbedVideoUrl('javascript:alert(1)').kind).toBe('invalid');
  });

  it('enforces strong password rules on email registration', () => {
    expect(validatePasswordStrength('weak').valid).toBe(false);
    expect(validatePasswordStrength('alllowercase1').valid).toBe(false);
    expect(validatePasswordStrength('GerkiFarm2026').valid).toBe(true);
  });

  it('validates checkout buyer details including phone and optional GSTIN', () => {
    expect(
      validateCheckoutBuyer({
        fullName: 'Ramesh Jadhav',
        phone: '+919822012345',
        email: 'ramesh@mandi.in',
        address: 'Shop 12, Market Yard',
        city: 'Pune',
        gstNumber: '27ABCDE1234F1Z5',
      })
    ).toEqual([]);

    const badErrors = validateCheckoutBuyer({
      fullName: 'A',
      phone: '123',
      email: 'not-an-email',
      address: 'No',
      city: '',
      gstNumber: 'BADGST',
    });
    expect(badErrors.length).toBeGreaterThanOrEqual(5);
  });

  it('rejects negative stock, invalid pricing, and unsafe URLs on product & site asset registration', () => {
    const prodErrors = validateProductPayload({
      name: 'X',
      origin: '',
      pricePerKg: -10,
      crateWeightKg: 2,
      crateDiscountPct: 90,
      quintalWeightKg: 10,
      quintalDiscountPct: 90,
      stockKg: -5,
      lowStockThresholdKg: -1,
      minOrderKg: 0,
      imageUrl: 'javascript:alert(1)',
      description: 'no',
    });
    expect(prodErrors.length).toBeGreaterThanOrEqual(8);

    const assetErrors = validateSiteAssetPayload({
      assetType: 'video',
      title: 'Farm Tour',
      mediaUrl: 'https://example.com/not-a-video',
      sortOrder: 1,
    });
    expect(assetErrors.length).toBe(1);
  });

  it('generates valid GerkiFarms order numbers matching security rule regex', () => {
    const code = generateOrderNumber();
    expect(code).toMatch(/^GF-\d{4}-[A-Z0-9]{6}$/);
  });
});

describe('Order State Machine & Analytics Aggregators', () => {
  it('enforces forward-only fulfillment transitions and terminal state locks', () => {
    expect(isValidStatusTransition('placed', 'confirmed')).toBe(true);
    expect(isValidStatusTransition('confirmed', 'packed')).toBe(true);
    expect(isValidStatusTransition('packed', 'dispatched')).toBe(true);
    expect(isValidStatusTransition('dispatched', 'delivered')).toBe(true);

    // State shortcutting & terminal rollbacks must fail
    expect(isValidStatusTransition('placed', 'delivered')).toBe(false);
    expect(isValidStatusTransition('delivered', 'placed')).toBe(false);
    expect(isValidStatusTransition('cancelled', 'confirmed')).toBe(false);
    expect(isValidStatusTransition('dispatched', 'cancelled')).toBe(false);
  });

  it('computes daily revenue trends excluding cancelled orders and detects low stock', () => {
    const refDate = new Date('2026-11-25T10:00:00Z');
    const mockOrders: Order[] = [
      {
        id: 'o1',
        orderNumber: 'GF-2026-AAA111',
        isGuest: false,
        buyerUid: 'u1',
        buyerDetails: {
          fullName: 'A',
          phone: '9999999999',
          email: 'a@b.in',
          address: 'Mandi',
          city: 'Pune',
        },
        items: [],
        subtotalInr: 4000,
        bulkSavingsInr: 200,
        deliveryFeeInr: 0,
        totalInr: 4000,
        totalKg: 100,
        deliveryDate: '2026-11-26',
        deliverySlot: '04:00 AM - 06:00 AM',
        paymentMethod: 'cod',
        paymentStatus: 'verified',
        status: 'delivered',
        createdAt: new Date('2026-11-25T06:00:00Z'),
      },
      {
        id: 'o2',
        orderNumber: 'GF-2026-BBB222',
        isGuest: true,
        buyerUid: null,
        buyerDetails: {
          fullName: 'B',
          phone: '9999999999',
          email: 'b@b.in',
          address: 'Mandi',
          city: 'Pune',
        },
        items: [],
        subtotalInr: 9999,
        bulkSavingsInr: 0,
        deliveryFeeInr: 0,
        totalInr: 9999,
        totalKg: 200,
        deliveryDate: '2026-11-26',
        deliverySlot: '04:00 AM - 06:00 AM',
        paymentMethod: 'cod',
        paymentStatus: 'pending',
        status: 'cancelled',
        createdAt: new Date('2026-11-25T07:00:00Z'),
      },
    ];

    const trends = computeDailySalesTrends(mockOrders, 7, refDate);
    expect(trends).toHaveLength(7);
    const todayBucket = trends[trends.length - 1];
    expect(todayBucket.revenueInr).toBe(4000);
    expect(todayBucket.orders).toBe(1);

    const low = getLowStockProducts([sampleOnion, sampleLowSpinach]);
    expect(low.map((p) => p.id)).toEqual(['prod_palak']);

    const catHealth = computeCategoryStockHealth([sampleOnion, sampleLowSpinach]);
    expect(catHealth).toHaveLength(2);
  });

  it('triggers the dynamic critical low-stock badge strictly when available stock is below 20kg', () => {
    expect(isCriticalLowStock({ isAvailable: true, stockKg: 19 })).toBe(true);
    expect(isCriticalLowStock({ isAvailable: true, stockKg: 1 })).toBe(true);
    expect(isCriticalLowStock({ isAvailable: true, stockKg: 20 })).toBe(false);
    expect(isCriticalLowStock({ isAvailable: true, stockKg: 0 })).toBe(false);
    expect(isCriticalLowStock({ isAvailable: false, stockKg: 12 })).toBe(false);
  });
});
