import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Eye, EyeOff, Lock, Mail, ShieldCheck, X } from 'lucide-react';
import {
  ADMIN_EMAIL,
  auth,
  db,
  FIREBASE_PROJECT_ID,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { sanitizeText, validatePasswordStrength } from '../lib/pricingAndSecurity';
import type { BusinessType } from '../types';
import { GerkiLogo } from './GerkiLogo';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onSuccess }) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Full user details stored in Firestore on signup
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [businessType, setBusinessType] = useState<BusinessType>('retailer');
  const [city, setCity] = useState('');
  const [address, setAddress] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [requestVendorAccess, setRequestVendorAccess] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [providerHelpNeeded, setProviderHelpNeeded] = useState(false);

  if (!open) return null;

  const passwordCheck = validatePasswordStrength(password);

  const ensureUserProfile = async (
    uid: string,
    userEmail: string,
    emailVerified: boolean,
    fallbackName: string,
    extra?: {
      phone?: string;
      businessName?: string;
      businessType?: BusinessType;
      city?: string;
      address?: string;
      gstNumber?: string;
      requestVendorAccess?: boolean;
    }
  ) => {
    const profileRef = doc(db, 'users', uid);
    try {
      const existingSnap = await getDoc(profileRef);
      if (existingSnap.exists()) return;

      const isOwnerAdmin = userEmail.toLowerCase() === ADMIN_EMAIL && emailVerified;
      await setDoc(profileRef, {
        uid,
        fullName: sanitizeText(fallbackName || userEmail.split('@')[0] || 'GerkiFarms Member', 100),
        email: sanitizeText(userEmail.toLowerCase(), 150),
        phone: sanitizeText(extra?.phone || '', 20),
        businessName: sanitizeText(extra?.businessName || '', 120),
        businessType: extra?.businessType || 'retailer',
        address: sanitizeText(extra?.address || '', 300),
        city: sanitizeText(extra?.city || '', 80),
        gstNumber: sanitizeText((extra?.gstNumber || '').toUpperCase(), 20),
        role: isOwnerAdmin ? 'admin' : 'buyer',
        vendorRequestStatus: isOwnerAdmin
          ? 'approved'
          : extra?.requestVendorAccess
            ? 'pending'
            : 'none',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setProviderHelpNeeded(false);
    setSubmitting(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      await ensureUserProfile(
        result.user.uid,
        result.user.email || '',
        result.user.emailVerified,
        result.user.displayName || 'GerkiFarms Member'
      );
      onSuccess(`Signed in as ${result.user.displayName || result.user.email}`);
      onClose();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setErrorMsg('Google sign-in popup was closed before finishing.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in with Google.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordReset = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    const trimmedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMsg('Enter your email address above first, then click Forgot / Set Password.');
      return;
    }
    setSubmitting(true);
    try {
      await sendPasswordResetEmail(auth, trimmedEmail);
      setInfoMsg(
        `Password link sent to ${trimmedEmail}. Use it to reset or set a password for Email Sign-In (also works for Google-registered Superadmin accounts).`
      );
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/too-many-requests') {
        setErrorMsg('Too many reset requests. Please wait a minute before trying again.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to send password reset email.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setProviderHelpNeeded(false);

    const trimmedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    if (mode === 'signup') {
      if (sanitizeText(fullName, 100).length < 2) {
        setErrorMsg('Full name must be at least 2 characters.');
        return;
      }
      if (!passwordCheck.valid) {
        setErrorMsg(`Stronger password required: ${passwordCheck.errors.join(', ')}.`);
        return;
      }
      if (phone.trim() && !/^\+?\d{10,15}$/.test(phone.replace(/[^\d+]/g, ''))) {
        setErrorMsg('Enter a valid 10-digit mobile number.');
        return;
      }
    } else if (password.length < 6) {
      setErrorMsg('Enter your account password.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'signin') {
        const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
        await ensureUserProfile(
          cred.user.uid,
          cred.user.email || trimmedEmail,
          cred.user.emailVerified,
          cred.user.displayName || trimmedEmail.split('@')[0]
        );
        onSuccess('Signed in to GerkiFarms.');
        onClose();
      } else {
        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        await updateProfile(cred.user, { displayName: sanitizeText(fullName, 100) });
        await ensureUserProfile(cred.user.uid, trimmedEmail, cred.user.emailVerified, fullName, {
          phone,
          businessName,
          businessType,
          city,
          address,
          gstNumber,
          requestVendorAccess,
        });
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // Non-fatal if verification email rate-limited
        }
        onSuccess(
          requestVendorAccess
            ? 'Account created and saved. Check your email to verify; your vendor access request is awaiting admin approval.'
            : 'Account created and synced! Please check your email inbox to verify your address.'
        );
        onClose();
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setProviderHelpNeeded(true);
        setErrorMsg(
          'Email/Password sign-in is not yet enabled in your Firebase Console. You can sign in instantly with Google below or enable Email/Password in 10 seconds.'
        );
      } else if (code === 'auth/email-already-in-use') {
        setErrorMsg('This email is already registered. Switch to Sign In instead.');
      } else if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
        setErrorMsg('Invalid email or password. Please double-check and try again.');
      } else if (code === 'auth/too-many-requests') {
        setErrorMsg('Too many attempts detected. Please wait a minute before trying again.');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Authentication failed.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1F2421]/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="bg-white border border-[#E5DED2] rounded-xl w-full max-w-lg max-h-[92dvh] overflow-y-auto shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5DED2] sticky top-0 bg-white z-10">
          <GerkiLogo />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="w-10 h-10 rounded-lg flex items-center justify-center text-[#5C655E] hover:bg-[#F1ECE3] hover:text-[#1F2421] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div>
            <h2 id="auth-modal-title" className="font-display text-2xl font-semibold text-[#1F2421]">
              {mode === 'signin' ? 'Sign in to GerkiFarms' : 'Create your GerkiFarms account'}
            </h2>
            <p className="text-sm text-[#5C655E] mt-1">
              Buyers, Vendors, and Superadmins can sign in with Email &amp; Password or Google across phone and desktop.
            </p>
          </div>

          {/* Segmented Mode Tabs */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1ECE3] rounded-lg">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={`py-2.5 text-sm font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'signin'
                  ? 'bg-white text-[#1F2421] shadow-sm'
                  : 'text-[#5C655E] hover:text-[#1F2421]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={`py-2.5 text-sm font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                mode === 'signup'
                  ? 'bg-white text-[#1F2421] shadow-sm'
                  : 'text-[#5C655E] hover:text-[#1F2421]'
              }`}
            >
              Create Account
            </button>
          </div>

          {infoMsg && (
            <div className="p-3.5 rounded-lg bg-[#EAF4EE] border border-[#1B4332]/25 text-xs text-[#1B4332] font-medium leading-relaxed">
              {infoMsg}
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-2">
              <p className="font-medium">{errorMsg}</p>
              {providerHelpNeeded && (
                <p className="text-red-700 leading-relaxed">
                  To enable Email/Password sign-in, open Firebase Console →{' '}
                  <span className="font-mono font-semibold">{FIREBASE_PROJECT_ID}</span> →
                  Authentication → Sign-in method → Enable <strong>Email/Password</strong>.
                </p>
              )}
            </div>
          )}

          <form onSubmit={handleEmailSubmit} className="space-y-4">
            {mode === 'signup' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#5C655E] mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={100}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Rajesh Verma"
                    className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5C655E] mb-1">
                    Phone Number *
                  </label>
                  <input
                    type="tel"
                    required
                    maxLength={20}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 9876543210"
                    className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                  />
                </div>
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#5C655E] mb-1">
                Email Address *
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#5C655E] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  maxLength={150}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="buyer@manditrade.in"
                  className="w-full min-h-[42px] pl-9 pr-3 py-2 text-sm bg-white border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-medium text-[#5C655E]">
                  Password *
                </label>
                {mode === 'signin' && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handlePasswordReset}
                    className="text-xs font-medium text-[#1B4332] hover:underline cursor-pointer disabled:opacity-60"
                  >
                    Forgot / Set Password?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#5C655E] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={mode === 'signup' ? 8 : 6}
                  maxLength={100}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? 'Min 8 chars, upper, lower & number' : 'Enter password'}
                  className="w-full min-h-[42px] pl-9 pr-10 py-2 text-sm bg-white border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#5C655E] hover:text-[#1F2421] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {mode === 'signup' && password.length > 0 && (
                <div className="mt-2 space-y-1">
                  <div className="grid grid-cols-4 gap-1">
                    {[1, 2, 3, 4].map((step) => (
                      <div
                        key={step}
                        className={`h-1 rounded-full ${
                          passwordCheck.score >= step
                            ? passwordCheck.score === 4
                              ? 'bg-[#16A34A]'
                              : 'bg-[#D97706]'
                            : 'bg-[#E5DED2]'
                        }`}
                      />
                    ))}
                  </div>
                  <p className="text-xs text-[#5C655E]">
                    {passwordCheck.valid
                      ? 'Strong password verified.'
                      : passwordCheck.errors.join(' · ')}
                  </p>
                </div>
              )}
            </div>

            {mode === 'signup' && (
              <>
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
                      placeholder="Annapurna Fresh Mart"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5C655E] mb-1">
                      Stakeholder Type
                    </label>
                    <select
                      value={businessType}
                      onChange={(e) => setBusinessType(e.target.value as BusinessType)}
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#5C655E] mb-1">
                      City / Mandi Location
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Pune APMC"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5C655E] mb-1">
                      GSTIN (Optional)
                    </label>
                    <input
                      type="text"
                      maxLength={20}
                      value={gstNumber}
                      onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                      placeholder="27ABCDE1234F1Z5"
                      className="w-full min-h-[42px] px-3 py-2 text-sm font-mono bg-white border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5C655E] mb-1">
                    Delivery Address
                  </label>
                  <input
                    type="text"
                    maxLength={300}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Shop 14, Market Yard Gate 2"
                    className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                  />
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-lg bg-[#FAF7F2] border border-[#E5DED2] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={requestVendorAccess}
                    onChange={(e) => setRequestVendorAccess(e.target.checked)}
                    className="mt-1 accent-[#1B4332]"
                  />
                  <span className="text-xs text-[#1F2421] leading-relaxed">
                    <strong>Request Vendor Admin Panel access</strong> — Submit my account for owner
                    approval to register vegetables, restock inventory, and manage mandi orders.
                  </span>
                </label>
              </>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] px-5 py-2.5 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              {submitting
                ? 'Please wait...'
                : mode === 'signin'
                  ? 'Sign In with Email'
                  : 'Create Verified Account'}
            </button>

            <div className="flex items-center gap-3 text-xs text-[#5C655E]">
              <span className="h-px flex-1 bg-[#E5DED2]" />
              <span>or continue with Google</span>
              <span className="h-px flex-1 bg-[#E5DED2]" />
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={handleGoogleSignIn}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-lg border border-[#E5DED2] bg-[#FAF7F2] hover:bg-[#F1ECE3] text-sm font-semibold text-[#1F2421] flex items-center justify-center gap-3 transition-colors cursor-pointer disabled:opacity-60"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
              Continue with Google
            </button>

            <div className="flex items-center gap-2 text-xs text-[#5C655E] pt-1">
              <ShieldCheck className="w-4 h-4 text-[#1B4332] shrink-0" />
              <span>
                Superadmin accounts require a verified email before unlocking admin controls.
              </span>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
