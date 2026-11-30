import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesContent = fs.readFileSync(rulesPath, 'utf-8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf-8')) as {
  firestore: Record<string, unknown>;
  entities: Record<string, unknown>;
};

describe('Firestore Security Rules — Eight Pillars & Dirty Dozen Verification', () => {
  it('declares rules_version 2 and an explicit global default-deny catch-all at top', () => {
    expect(rulesContent).toContain("rules_version = '2';");
    expect(rulesContent).toMatch(/match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
  });

  it('secures every collection declared in firebase-blueprint.json', () => {
    const expectedCollections = [
      'match /users/{uid}',
      'match /vendors/{uid}',
      'match /admins/{uid}',
      'match /products/{productId}',
      'match /orders/{orderId}',
      'match /orderTracking/{orderNumber}',
      'match /siteAssets/{assetId}',
      'match /auditLogs/{logId}',
    ];
    expect(Object.keys(blueprint.firestore).length).toBe(expectedCollections.length);
    for (const block of expectedCollections) {
      expect(rulesContent).toContain(block);
    }
  });

  it('Dirty Dozen #1 & #2: prevents self-privilege escalation on user create and update', () => {
    // Users cannot self-assign role='vendor' or 'admin' (except verified admin)
    expect(rulesContent).toContain("incoming().role == 'buyer' || (isAdmin() && incoming().role == 'admin')");
    // Users cannot mutate their own role on update
    expect(rulesContent).toContain('incoming().role == existing().role');
  });

  it('Dirty Dozen #3: blocks shadow / ghost field injection via hasAll & hasOnly allowlists', () => {
    expect(rulesContent).toContain('isValidUserProfile(incoming())');
    expect(rulesContent).toContain('isValidProduct(incoming())');
    expect(rulesContent).toContain('isValidOrder(incoming())');
    expect(rulesContent).toContain('isValidSiteAsset(incoming())');
    expect(rulesContent).toContain('isValidAuditLog(incoming())');
    expect(rulesContent).toContain('affectedKeys().hasOnly(');
  });

  it('Dirty Dozen #4 & #5: enforces strict PII isolation and blocks order/tracking enumeration', () => {
    // /users/{uid} get restricted to owner or admin
    expect(rulesContent).toContain('allow get: if isValidId(uid) && isSignedIn() && (request.auth.uid == uid || isAdmin());');
    // /orderTracking strictly forbids list queries
    expect(rulesContent).toMatch(/match \/orderTracking\/\{orderNumber\}[\s\S]*?allow list: if false;/);
    // /orders list restricts non-vendor buyers strictly via resource.data.buyerUid == request.auth.uid
    expect(rulesContent).toContain('resource.data.buyerUid == request.auth.uid');
  });

  it('Dirty Dozen #6 & #7: locks initial paymentStatus=pending, status=placed, and freezes financial totals', () => {
    expect(rulesContent).toContain("incoming().status == 'placed'");
    expect(rulesContent).toContain("incoming().paymentStatus == 'pending'");
    expect(rulesContent).toContain("incoming().paymentMethod != 'wholesale_credit'");
    expect(rulesContent).toContain('incoming().subtotalInr == existing().subtotalInr');
    expect(rulesContent).toContain('incoming().totalInr == existing().totalInr');
    expect(rulesContent).toContain('incoming().items == existing().items');
  });

  it('Dirty Dozen #8: locks terminal order states (delivered / cancelled) and enforces state machine', () => {
    expect(rulesContent).toContain("!(existing().status in ['delivered', 'cancelled'])");
    expect(rulesContent).toContain('isValidStatusTransition(existing().status, incoming().status)');
  });

  it('Dirty Dozen #9 & #10: prevents unauthorized price edits, negative stock, and ID poisoning', () => {
    expect(rulesContent).toContain("id.matches('^[a-zA-Z0-9_\\\\-]+$')");
    expect(rulesContent).toContain('data.stockKg is number && data.stockKg >= 0');
    expect(rulesContent).toContain('incoming().stockKg < existing().stockKg');
    expect(rulesContent).toContain('existsAfter(/databases/$(database)/documents/orderTracking/$(incoming().lastOrderNumber))');
  });

  it('Dirty Dozen #11: blocks unverified admin email spoofing', () => {
    expect(rulesContent).toContain('request.auth.token.email_verified == true');
    expect(rulesContent).toMatch(/function isAdmin\(\)[\s\S]*?isVerifiedEmail\(\)/);
  });

  it('Dirty Dozen #12: guarantees auditLogs are strictly append-only (update/delete denied)', () => {
    expect(rulesContent).toMatch(
      /match \/auditLogs\/\{logId\}[\s\S]*?allow update: if false;\s*allow delete: if false;/
    );
  });

  it('Delegated Superadmin Registry: enforces verified email, admin-only writes, and blocks self-lockout', () => {
    expect(rulesContent).toContain('isValidAdminRecord(incoming())');
    expect(rulesContent).toMatch(/function isDelegatedAdmin\(\)[\s\S]*?isVerifiedEmail\(\)/);
    expect(rulesContent).toMatch(/match \/admins\/\{uid\}[\s\S]*?allow create: if isValidId\(uid\) && isAdmin\(\)/);
    expect(rulesContent).toMatch(/match \/admins\/\{uid\}[\s\S]*?allow delete: if isValidId\(uid\) && isAdmin\(\) && uid != request\.auth\.uid;/);
    expect(rulesContent).toContain("'admin_granted', 'admin_revoked'");
  });

  it('Site Assets Image Compression Guard: allows only bounded JPEG/WebP base64 data URLs and keeps video streams HTTPS-only', () => {
    expect(rulesContent).toContain("url.matches('^data:image/(jpeg|webp);base64,[A-Za-z0-9+/=]+$')");
    expect(rulesContent).toContain('url.size() <= 300000');
    expect(rulesContent).toContain("data.assetType == 'video' && isSafeUrl(data.mediaUrl)");
    expect(rulesContent).toContain("data.assetType in ['slideshow', 'story'] && isSafeSiteImageUrl(data.mediaUrl)");
  });
});
