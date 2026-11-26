import React, { useEffect, useState } from 'react';
import { sendEmailVerification, signOut } from 'firebase/auth';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { LogOut, MailCheck, ShieldCheck, X } from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { sanitizeText } from '../lib/pricingAndSecurity';
import type { BusinessType, UserProfile } from '../types';

interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile | null;
  emailVerified: boolean;
  isAdmin: boolean;
  isAdminCandidate: boolean;
  isVendorOrAdmin: boolean;
  onRefreshVerification: () => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  open,
  onClose,
  profile,
  emailVerified,
  isAdmin,
  isAdminCandidate,
  isVendorOrAdmin,
  onRefreshVerification,
  onNotify,
}) => {
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('retailer');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (profile) {
      setFullName(profile.fullName || '');
      setPhone(profile.phone || '');
      setBusinessName(profile.businessName || '');
      setBusinessType(profile.businessType || 'retailer');
      setAddress(profile.address || '');
      setCity(profile.city || '');
      setGstNumber(profile.gstNumber || '');
    }
  }, [profile]);

  if (!open || !profile) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sanitizeText(fullName, 100).length < 2) {
      onNotify('error', 'Name must be at least 2 characters.');
      return;
    }
    setSaving(true);
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        fullName: sanitizeText(fullName, 100),
        phone: sanitizeText(phone, 20),
        businessName: sanitizeText(businessName, 120),
        businessType,
        address: sanitizeText(address, 300),
        city: sanitizeText(city, 80),
        gstNumber: sanitizeText(gstNumber.toUpperCase(), 20),
        updatedAt: serverTimestamp(),
      });
      onNotify('success', 'Business profile synced across your devices.');
      onClose();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    } finally {
      setSaving(false);
    }
  };

  const handleRequestVendor = async () => {
    setSaving(true);
    try {
      await updateDoc(doc(db, 'users', profile.uid), {
        vendorRequestStatus: 'pending',
        updatedAt: serverTimestamp(),
      });
      onNotify(
        'info',
        'Vendor access request submitted.',
        'The GerkiFarms Owner/Admin can approve your account in Access & Audit.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${profile.uid}`);
    } finally {
      setSaving(false);
    }
  };

  const handleResendVerification = async () => {
    if (!auth.currentUser) return;
    try {
      await sendEmailVerification(auth.currentUser);
      onNotify('success', 'Verification link sent to your email inbox.');
    } catch {
      onNotify('error', 'Verification email was sent recently. Please check your spam/inbox.');
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    onNotify('info', 'Signed out of GerkiFarms.');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1F2421]/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
    >
      <div className="bg-white border border-[#E5DED2] rounded-xl w-full max-w-lg max-h-[92dvh] overflow-y-auto shadow-xl">
        <div className="px-6 py-4 border-b border-[#E5DED2] flex items-center justify-between sticky top-0 bg-white z-10">
          <div>
            <h2 id="profile-modal-title" className="font-display text-xl font-semibold text-[#1F2421]">
              Account & Business Profile
            </h2>
            <p className="text-xs text-[#5C655E] font-mono">{profile.email}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile dialog"
            className="w-10 h-10 rounded-lg hover:bg-[#F1ECE3] flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Email verification & role status */}
          <div className="p-4 rounded-xl bg-[#FAF7F2] border border-[#E5DED2] space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#5C655E]">Account Role</span>
              <span className="font-semibold text-[#1B4332]">
                {isAdmin
                  ? 'Superadmin · Full Access'
                  : isAdminCandidate && !emailVerified
                    ? 'Superadmin · Verify Email to Activate'
                    : isVendorOrAdmin
                      ? 'Vendor · Vendor Panel Active'
                      : 'Buyer'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#5C655E]">Email Security</span>
              <span className={emailVerified ? 'text-[#16A34A] font-semibold' : 'text-[#D97706] font-semibold'}>
                {emailVerified ? 'Verified Email' : 'Verification Pending'}
              </span>
            </div>
            {!emailVerified && (
              <div className="pt-2 border-t border-[#E5DED2] flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleResendVerification}
                  className="px-3 py-1.5 rounded-md bg-white border border-[#E5DED2] font-medium text-[#1F2421] hover:bg-[#F1ECE3] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <MailCheck className="w-3.5 h-3.5" />
                  Resend Verification Email
                </button>
                <button
                  type="button"
                  onClick={onRefreshVerification}
                  className="px-3 py-1.5 rounded-md bg-[#1B4332] text-white font-medium cursor-pointer"
                >
                  I’ve Verified — Refresh
                </button>
              </div>
            )}
          </div>

          <form onSubmit={handleSave} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#5C655E] mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C655E] mb-1">Phone Number</label>
                <input
                  type="tel"
                  maxLength={20}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#5C655E] mb-1">
                  Shop / Business Name
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C655E] mb-1">
                  Stakeholder Type
                </label>
                <select
                  value={businessType}
                  onChange={(e) => setBusinessType(e.target.value as BusinessType)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                >
                  <option value="retailer">Retail Greengrocer</option>
                  <option value="mandi_vendor">Mandi Vendor</option>
                  <option value="restaurant">Restaurant / Hotel Kitchen</option>
                  <option value="wholesaler">Bulk Wholesaler</option>
                  <option value="caterer">Caterer / Institutional</option>
                  <option value="individual">Direct Bulk Buyer</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5C655E] mb-1">
                Default Delivery Address
              </label>
              <input
                type="text"
                maxLength={300}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#5C655E] mb-1">City / Market</label>
                <input
                  type="text"
                  maxLength={80}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#5C655E] mb-1">GSTIN</label>
                <input
                  type="text"
                  maxLength={20}
                  value={gstNumber}
                  onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                  className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full min-h-[44px] px-5 py-2.5 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving Profile...' : 'Save Business Details'}
            </button>
          </form>

          {/* Vendor Access Request */}
          {!isVendorOrAdmin && !isAdminCandidate && (
            <div className="p-4 rounded-xl border border-[#E5DED2] bg-[#FAF7F2] space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1F2421]">
                <ShieldCheck className="w-4 h-4 text-[#1B4332]" />
                Are you a GerkiFarms Market Vendor?
              </div>
              {profile.vendorRequestStatus === 'pending' ? (
                <p className="text-xs text-[#D97706] font-medium">
                  Your Vendor Panel request is pending Owner/Admin approval.
                </p>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-[#5C655E]">
                    Request verified access to register products, restock lots, and fulfill orders.
                  </p>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleRequestVendor}
                    className="px-3.5 py-2 rounded-lg border border-[#1B4332] text-[#1B4332] hover:bg-[#1B4332] hover:text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    Request Vendor Access
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="pt-3 border-t border-[#E5DED2] flex justify-end">
            <button
              type="button"
              onClick={handleSignOut}
              className="min-h-[40px] px-4 py-2 rounded-lg border border-red-200 text-xs font-semibold text-[#DC2626] hover:bg-red-50 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              Sign Out
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
