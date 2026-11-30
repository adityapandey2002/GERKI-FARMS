import React, { useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  CheckCircle2,
  Edit2,
  Eye,
  EyeOff,
  Film,
  Images,
  Link2,
  Plus,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ACCEPT_IMAGE_ATTR,
  compressSiteAssetImage,
  estimateDataUrlBytes,
  formatFileSize,
  MAX_DATA_URL_LENGTH,
  type CompressedImageResult,
  type CompressionFormat,
  type CompressionPreset,
} from '../lib/imageCompression';
import {
  isSafeCompressedImageDataUrl,
  sanitizeText,
  validateSiteAssetPayload,
} from '../lib/pricingAndSecurity';
import { DEFAULT_SITE_ASSETS, STUDIO_IMAGE_PRESETS } from '../lib/seedData';
import type { AuditAction, SiteAsset, SiteAssetType } from '../types';
import { ResilientImage } from './ResilientImage';

interface SiteAssetsManagerProps {
  assets: SiteAsset[];
  actorUid: string;
  actorEmail: string;
  onLogAudit: (action: AuditAction, targetCollection: string, targetId: string, summary: string) => Promise<void>;
  onNotify: (type: 'success' | 'error' | 'info', title: string, description?: string) => void;
}

type ImageSourceMode = 'upload' | 'preset' | 'url';

const EMPTY_FORM = {
  assetType: 'slideshow' as SiteAssetType,
  title: '',
  subtitle: '',
  mediaUrl: STUDIO_IMAGE_PRESETS[0].url as string,
  posterUrl: STUDIO_IMAGE_PRESETS[1].url as string,
  ctaLabel: 'Browse Today’s Lots',
  tag: 'Morning Harvest',
  durationLabel: 'Today · 05:00 AM',
  sortOrder: 1,
  isActive: true,
};

export const SiteAssetsManager: React.FC<SiteAssetsManagerProps> = ({
  assets,
  actorUid,
  onLogAudit,
  onNotify,
}) => {
  const [filterType, setFilterType] = useState<'all' | SiteAssetType>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);

  // Image upload & client-side compression state
  const [imageSourceMode, setImageSourceMode] = useState<ImageSourceMode>('upload');
  const [compressionPreset, setCompressionPreset] = useState<CompressionPreset>('balanced');
  const [compressionFormat, setCompressionFormat] = useState<CompressionFormat>('auto');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [compressionInfo, setCompressionInfo] = useState<CompressedImageResult | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const filteredAssets = assets
    .filter((a) => filterType === 'all' || a.assetType === filterType)
    .sort((a, b) => a.assetType.localeCompare(b.assetType) || a.sortOrder - b.sortOrder);

  const clearUploadState = () => {
    setSelectedFile(null);
    setCompressionInfo(null);
    setUploadError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const detectSourceMode = (url: string): ImageSourceMode => {
    if (isSafeCompressedImageDataUrl(url)) return 'upload';
    if (STUDIO_IMAGE_PRESETS.some((p) => p.url === url)) return 'preset';
    return 'url';
  };

  const startEdit = (asset: SiteAsset) => {
    setEditingId(asset.id);
    setErrors([]);
    clearUploadState();
    const targetImage = asset.assetType === 'video' ? asset.posterUrl || '' : asset.mediaUrl;
    setImageSourceMode(detectSourceMode(targetImage));
    setForm({
      assetType: asset.assetType,
      title: asset.title,
      subtitle: asset.subtitle || '',
      mediaUrl: asset.mediaUrl,
      posterUrl: asset.posterUrl || '',
      ctaLabel: asset.ctaLabel || '',
      tag: asset.tag || '',
      durationLabel: asset.durationLabel || '',
      sortOrder: asset.sortOrder,
      isActive: asset.isActive,
    });
  };

  const resetForm = () => {
    setEditingId(null);
    setErrors([]);
    clearUploadState();
    setImageSourceMode('upload');
    setForm(EMPTY_FORM);
  };

  const runCompression = async (
    file: File,
    preset: CompressionPreset,
    format: CompressionFormat,
    assetType: SiteAssetType
  ) => {
    setCompressing(true);
    setUploadError(null);
    try {
      const isStory = assetType === 'story';
      const maxWidth =
        preset === 'high' ? (isStory ? 1120 : 1440) : preset === 'compact' ? (isStory ? 760 : 960) : isStory ? 960 : 1280;
      const maxHeight =
        preset === 'high' ? (isStory ? 1120 : 1080) : preset === 'compact' ? (isStory ? 760 : 720) : isStory ? 960 : 900;

      const result = await compressSiteAssetImage(file, {
        preset,
        format,
        maxWidth,
        maxHeight,
      });

      setCompressionInfo(result);
      setForm((prev) =>
        assetType === 'video'
          ? { ...prev, posterUrl: result.dataUrl }
          : { ...prev, mediaUrl: result.dataUrl }
      );
      onNotify(
        'success',
        `Image compressed (${result.savingsPct}% smaller)`,
        `${formatFileSize(result.originalBytes)} → ${formatFileSize(result.compressedBytes)} (${result.width}×${result.height})`
      );
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to compress image.');
    } finally {
      setCompressing(false);
    }
  };

  const handleFileSelected = async (file: File | null | undefined) => {
    if (!file) return;
    setSelectedFile(file);
    await runCompression(file, compressionPreset, compressionFormat, form.assetType);
  };

  const handlePresetChange = async (nextPreset: CompressionPreset) => {
    setCompressionPreset(nextPreset);
    if (selectedFile) {
      await runCompression(selectedFile, nextPreset, compressionFormat, form.assetType);
    }
  };

  const handleFormatChange = async (nextFormat: CompressionFormat) => {
    setCompressionFormat(nextFormat);
    if (selectedFile) {
      await runCompression(selectedFile, compressionPreset, nextFormat, form.assetType);
    }
  };

  const handleSeedDefaults = async () => {
    setSeeding(true);
    try {
      for (const item of DEFAULT_SITE_ASSETS) {
        const ref = doc(db, 'siteAssets', item.id);
        await setDoc(ref, {
          assetType: item.assetType,
          title: item.title,
          subtitle: item.subtitle || '',
          mediaUrl: item.mediaUrl,
          posterUrl: item.posterUrl || '',
          ctaLabel: item.ctaLabel || '',
          tag: item.tag || '',
          durationLabel: item.durationLabel || '',
          sortOrder: item.sortOrder,
          isActive: item.isActive,
          createdBy: actorUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await onLogAudit(
        'site_asset_change',
        'siteAssets',
        'defaults_seed',
        'Loaded default GerkiFarms hero slideshow, video showcase, and harvest stories'
      );
      onNotify('success', 'Default GerkiFarms site assets loaded live to Firestore.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'siteAssets');
    } finally {
      setSeeding(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrors([]);

    const validation = validateSiteAssetPayload({
      assetType: form.assetType,
      title: form.title,
      mediaUrl: form.mediaUrl,
      posterUrl: form.assetType === 'video' ? form.posterUrl : '',
      sortOrder: Number(form.sortOrder),
    });
    if (validation.length > 0) {
      setErrors(validation);
      return;
    }

    setSaving(true);
    const trimmedMedia = form.mediaUrl.trim();
    const trimmedPoster = form.assetType === 'video' ? form.posterUrl.trim() : '';
    const payload = {
      assetType: form.assetType,
      title: sanitizeText(form.title, 120),
      subtitle: sanitizeText(form.subtitle, 240),
      mediaUrl:
        form.assetType === 'video'
          ? trimmedMedia.slice(0, 500)
          : trimmedMedia.slice(0, MAX_DATA_URL_LENGTH),
      posterUrl:
        form.assetType === 'video' ? trimmedPoster.slice(0, MAX_DATA_URL_LENGTH) : '',
      ctaLabel: sanitizeText(form.ctaLabel, 40),
      tag: sanitizeText(form.tag, 40),
      durationLabel: sanitizeText(form.durationLabel, 24),
      sortOrder: Math.max(0, Math.min(1000, Number(form.sortOrder) || 0)),
      isActive: form.isActive,
      updatedAt: serverTimestamp(),
    };

    try {
      if (editingId) {
        await updateDoc(doc(db, 'siteAssets', editingId), payload);
        await onLogAudit(
          'site_asset_change',
          'siteAssets',
          editingId,
          `Updated ${form.assetType}: ${payload.title}`
        );
        onNotify('success', `Updated ${form.assetType} asset "${payload.title}".`);
      } else {
        const ref = await addDoc(collection(db, 'siteAssets'), {
          ...payload,
          createdBy: actorUid,
          createdAt: serverTimestamp(),
        });
        await onLogAudit(
          'site_asset_change',
          'siteAssets',
          ref.id,
          `Published new ${form.assetType}: ${payload.title}`
        );
        onNotify('success', `Published new ${form.assetType} asset to storefront.`);
      }
      resetForm();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'siteAssets');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (asset: SiteAsset) => {
    try {
      await updateDoc(doc(db, 'siteAssets', asset.id), {
        isActive: !asset.isActive,
        updatedAt: serverTimestamp(),
      });
      await onLogAudit(
        'site_asset_change',
        'siteAssets',
        asset.id,
        `${!asset.isActive ? 'Activated' : 'Hidden'} ${asset.assetType}: ${asset.title}`
      );
      onNotify('info', `${asset.title} is now ${!asset.isActive ? 'visible' : 'hidden'} on storefront.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `siteAssets/${asset.id}`);
    }
  };

  const handleDelete = async (asset: SiteAsset) => {
    try {
      await deleteDoc(doc(db, 'siteAssets', asset.id));
      await onLogAudit(
        'site_asset_change',
        'siteAssets',
        asset.id,
        `Deleted ${asset.assetType}: ${asset.title}`
      );
      if (editingId === asset.id) resetForm();
      onNotify('info', `Removed "${asset.title}" from Site Assets.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `siteAssets/${asset.id}`);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#1F2421]">
            Storefront Site Assets
          </h2>
          <p className="text-xs sm:text-sm text-[#5C655E]">
            Manage Hero Slideshow slides, Farm Showcase Video, and Harvest Stories synced live to
            all buyers.
          </p>
        </div>
        <button
          type="button"
          disabled={seeding}
          onClick={handleSeedDefaults}
          className="min-h-[40px] px-4 py-2 rounded-lg border border-[#1B4332] text-[#1B4332] hover:bg-[#1B4332] hover:text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {seeding ? 'Loading Defaults...' : 'Load Default Brand Assets'}
        </button>
      </div>

      {/* Add / Edit Asset Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-white border border-[#E5DED2] rounded-xl p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-[#1F2421]">
            {editingId ? 'Edit Site Asset' : 'Publish New Slideshow, Video, or Harvest Story'}
          </h3>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-medium text-[#C85A32] hover:underline cursor-pointer"
            >
              Cancel Edit
            </button>
          )}
        </div>

        {errors.length > 0 && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 space-y-1">
            {errors.map((err) => (
              <p key={err}>{err}</p>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#5C655E] mb-1">Asset Type *</label>
            <select
              value={form.assetType}
              onChange={(e) => {
                const nextType = e.target.value as SiteAssetType;
                clearUploadState();
                setForm((prev) => ({
                  ...prev,
                  assetType: nextType,
                  mediaUrl:
                    nextType === 'video'
                      ? 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
                      : prev.assetType === 'video'
                        ? STUDIO_IMAGE_PRESETS[0].url
                        : prev.mediaUrl,
                }));
              }}
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
            >
              <option value="slideshow">Hero Slideshow Slide</option>
              <option value="video">Farm Showcase Video</option>
              <option value="story">Harvest Story Card</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5C655E] mb-1">Display Order</label>
            <input
              type="number"
              min={0}
              max={1000}
              value={form.sortOrder}
              onChange={(e) => setForm((prev) => ({ ...prev, sortOrder: Number(e.target.value) }))}
              className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#5C655E] mb-1">
              Kicker / Tag Label
            </label>
            <input
              type="text"
              maxLength={40}
              value={form.tag}
              onChange={(e) => setForm((prev) => ({ ...prev, tag: e.target.value }))}
              placeholder="Morning Harvest"
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#5C655E] mb-1">Headline / Title *</label>
            <input
              type="text"
              required
              maxLength={120}
              value={form.title}
              onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
              placeholder="Dawn-Harvested Nashik Onion & Tomato Dispatch"
              className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#5C655E] mb-1">
              {form.assetType === 'slideshow' ? 'Button CTA Text' : 'Timestamp / Duration Label'}
            </label>
            {form.assetType === 'slideshow' ? (
              <input
                type="text"
                maxLength={40}
                value={form.ctaLabel}
                onChange={(e) => setForm((prev) => ({ ...prev, ctaLabel: e.target.value }))}
                placeholder="Browse Today’s Lots"
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
              />
            ) : (
              <input
                type="text"
                maxLength={24}
                value={form.durationLabel}
                onChange={(e) => setForm((prev) => ({ ...prev, durationLabel: e.target.value }))}
                placeholder="01:45 or Today · 05:00 AM"
                className="w-full min-h-[42px] px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
              />
            )}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#5C655E] mb-1">
            Subtitle / Story Caption
          </label>
          <textarea
            rows={2}
            maxLength={240}
            value={form.subtitle}
            onChange={(e) => setForm((prev) => ({ ...prev, subtitle: e.target.value }))}
            placeholder="Describe this morning lot, grading detail, or farm highlight..."
            className="w-full px-3 py-2 text-sm border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
          />
        </div>

        {/* Video Stream URL (shown for video assets) */}
        {form.assetType === 'video' && (
          <div>
            <label className="block text-xs font-medium text-[#5C655E] mb-1">
              Verified HTTPS Video URL (YouTube, Vimeo, or .mp4/.webm) *
            </label>
            <input
              type="text"
              required
              maxLength={500}
              value={form.mediaUrl}
              onChange={(e) => setForm((prev) => ({ ...prev, mediaUrl: e.target.value }))}
              placeholder="https://www.youtube.com/watch?v=..."
              className="w-full min-h-[42px] px-3 py-2 text-sm font-mono border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
            />
          </div>
        )}

        {/* Image Upload + Compression / Studio Preset / HTTPS URL Selector */}
        {(() => {
          const activeImageUrl = form.assetType === 'video' ? form.posterUrl : form.mediaUrl;
          const isUploadedDataUrl = isSafeCompressedImageDataUrl(activeImageUrl);
          const setActiveImageUrl = (nextUrl: string) => {
            setForm((prev) =>
              prev.assetType === 'video' ? { ...prev, posterUrl: nextUrl } : { ...prev, mediaUrl: nextUrl }
            );
          };

          return (
            <div className="rounded-xl border border-[#E5DED2] bg-[#FAF7F2]/60 p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[#1F2421]">
                    {form.assetType === 'video'
                      ? 'Video Poster Thumbnail Image'
                      : form.assetType === 'story'
                        ? 'Harvest Story Image *'
                        : 'Hero Slideshow Image *'}
                  </p>
                  <p className="text-[11px] text-[#5C655E]">
                    Upload JPG, PNG, WebP, AVIF, or GIF — automatically resized &amp; compressed for
                    fast storefront rendering.
                  </p>
                </div>

                <div className="inline-flex p-0.5 bg-white border border-[#E5DED2] rounded-lg text-xs">
                  {(
                    [
                      { key: 'upload', label: 'Upload Image', icon: <UploadCloud className="w-3.5 h-3.5" /> },
                      { key: 'preset', label: 'Studio Photo', icon: <Images className="w-3.5 h-3.5" /> },
                      { key: 'url', label: 'HTTPS URL', icon: <Link2 className="w-3.5 h-3.5" /> },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setImageSourceMode(tab.key)}
                      className={`px-2.5 py-1.5 rounded-md font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                        imageSourceMode === tab.key
                          ? 'bg-[#1B4332] text-white'
                          : 'text-[#5C655E] hover:text-[#1F2421]'
                      }`}
                    >
                      {tab.icon}
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {imageSourceMode === 'upload' && (
                <div className="space-y-3">
                  {/* Compression Controls */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[#5C655E] mb-1">
                        Compression Quality
                      </label>
                      <select
                        value={compressionPreset}
                        disabled={compressing}
                        onChange={(e) => handlePresetChange(e.target.value as CompressionPreset)}
                        className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-white border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                      >
                        <option value="balanced">Balanced (Recommended · Crisp &amp; Fast)</option>
                        <option value="high">High Detail (Larger HD Banner)</option>
                        <option value="compact">Compact (Fastest Mobile Load)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#5C655E] mb-1">
                        Output Format
                      </label>
                      <select
                        value={compressionFormat}
                        disabled={compressing}
                        onChange={(e) => handleFormatChange(e.target.value as CompressionFormat)}
                        className="w-full min-h-[38px] px-3 py-1.5 text-xs bg-white border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                      >
                        <option value="auto">Auto Optimized (WebP / JPEG Fallback)</option>
                        <option value="jpeg">Standard JPEG (.jpg)</option>
                      </select>
                    </div>
                  </div>

                  {/* Drag & Drop / File Picker Zone */}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ACCEPT_IMAGE_ATTR}
                    className="hidden"
                    onChange={(e) => handleFileSelected(e.target.files?.[0])}
                  />
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setIsDragging(true);
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setIsDragging(false);
                      handleFileSelected(e.dataTransfer.files?.[0]);
                    }}
                    className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors cursor-pointer ${
                      isDragging
                        ? 'border-[#1B4332] bg-[#EAF4EE]'
                        : 'border-[#D5CCBC] bg-white hover:border-[#1B4332]'
                    }`}
                  >
                    <UploadCloud className="w-6 h-6 text-[#1B4332] mx-auto mb-2" />
                    <p className="text-xs sm:text-sm font-semibold text-[#1F2421]">
                      {compressing
                        ? 'Compressing & optimizing image...'
                        : selectedFile
                          ? `Replace "${selectedFile.name}"`
                          : isUploadedDataUrl
                            ? 'Click or drop a new image to replace compressed upload'
                            : 'Click to browse or drop JPG, PNG, WebP, or AVIF image here'}
                    </p>
                    <p className="text-[11px] text-[#5C655E] mt-1">
                      Up to 15 MB source photo · Auto-compressed under 200 KB for instant page loads
                    </p>
                  </div>

                  {uploadError && (
                    <p className="text-xs font-medium text-[#DC2626] bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                      {uploadError}
                    </p>
                  )}
                </div>
              )}

              {imageSourceMode === 'preset' && (
                <div>
                  <label className="block text-xs font-medium text-[#5C655E] mb-1">
                    GerkiFarms Studio Photo Preset
                  </label>
                  <select
                    value={
                      STUDIO_IMAGE_PRESETS.some((p) => p.url === activeImageUrl) ? activeImageUrl : ''
                    }
                    onChange={(e) => {
                      if (e.target.value) {
                        clearUploadState();
                        setActiveImageUrl(e.target.value);
                      }
                    }}
                    className="w-full min-h-[42px] px-3 py-2 text-sm bg-white border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                  >
                    <option value="">Select a studio photo...</option>
                    {STUDIO_IMAGE_PRESETS.map((preset) => (
                      <option key={preset.url} value={preset.url}>
                        {preset.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {imageSourceMode === 'url' && (
                <div>
                  <label className="block text-xs font-medium text-[#5C655E] mb-1">
                    Custom HTTPS Image URL {form.assetType !== 'video' ? '*' : '(Optional)'}
                  </label>
                  <input
                    type="text"
                    required={form.assetType !== 'video'}
                    maxLength={500}
                    value={isUploadedDataUrl ? '' : activeImageUrl}
                    onChange={(e) => {
                      clearUploadState();
                      setActiveImageUrl(e.target.value);
                    }}
                    placeholder="https://cdn.example.com/gerkifarms-banner.jpg"
                    className="w-full min-h-[42px] px-3 py-2 text-sm font-mono bg-white border border-[#E5DED2] rounded-lg focus:outline-none focus:border-[#1B4332]"
                  />
                </div>
              )}

              {/* Live Preview + Compression Telemetry */}
              {activeImageUrl && (
                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3.5 p-3 rounded-lg bg-white border border-[#E5DED2]">
                  <div className="w-28 h-20 rounded-lg overflow-hidden border border-[#E5DED2] bg-[#F1ECE3] shrink-0">
                    <ResilientImage src={activeImageUrl} alt={form.title || 'Site asset preview'} />
                  </div>
                  <div className="flex-1 min-w-0 space-y-1 text-xs">
                    {compressionInfo ? (
                      <>
                        <p className="font-semibold text-[#1B4332] inline-flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Compressed &amp; ready ({compressionInfo.savingsPct}% smaller)
                        </p>
                        <p className="font-mono text-[11px] text-[#5C655E] tabular-nums">
                          {formatFileSize(compressionInfo.originalBytes)} →{' '}
                          <strong className="text-[#1F2421]">
                            {formatFileSize(compressionInfo.compressedBytes)}
                          </strong>{' '}
                          · {compressionInfo.width}×{compressionInfo.height}px ·{' '}
                          {compressionInfo.outputMime === 'image/webp' ? 'WEBP' : 'JPEG'}
                        </p>
                      </>
                    ) : isUploadedDataUrl ? (
                      <>
                        <p className="font-semibold text-[#1B4332] inline-flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Compressed uploaded image active
                        </p>
                        <p className="font-mono text-[11px] text-[#5C655E] tabular-nums">
                          Stored size: {formatFileSize(estimateDataUrlBytes(activeImageUrl))}
                        </p>
                      </>
                    ) : (
                      <>
                        <p className="font-semibold text-[#1F2421]">Active Preview</p>
                        <p className="font-mono text-[11px] text-[#5C655E] truncate">
                          {activeImageUrl}
                        </p>
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1F2421] cursor-pointer">
            <input
              type="checkbox"
              checked={form.isActive}
              onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
              className="accent-[#1B4332]"
            />
            Show immediately on live GerkiFarms storefront
          </label>
          <button
            type="submit"
            disabled={saving || compressing}
            className="min-h-[42px] px-5 py-2 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            {saving ? 'Saving...' : editingId ? 'Save Asset Changes' : 'Publish Asset'}
          </button>
        </div>
      </form>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { key: 'all', label: `All Assets (${assets.length})` },
            {
              key: 'slideshow',
              label: `Slideshow (${assets.filter((a) => a.assetType === 'slideshow').length})`,
            },
            {
              key: 'video',
              label: `Videos (${assets.filter((a) => a.assetType === 'video').length})`,
            },
            {
              key: 'story',
              label: `Stories (${assets.filter((a) => a.assetType === 'story').length})`,
            },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setFilterType(tab.key)}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              filterType === tab.key
                ? 'bg-[#1B4332] text-white'
                : 'bg-white border border-[#E5DED2] text-[#5C655E] hover:text-[#1F2421]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Live Asset List */}
      {filteredAssets.length === 0 ? (
        <div className="bg-white border border-[#E5DED2] rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-[#1F2421]">No custom site assets published yet</p>
          <p className="text-xs text-[#5C655E]">
            The storefront displays GerkiFarms default brand visuals until you load defaults or
            publish your own slides, farm video, and harvest stories here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredAssets.map((asset) => (
            <div
              key={asset.id}
              className="bg-white border border-[#E5DED2] rounded-xl p-4 flex gap-4 items-start"
            >
              <div className="w-24 h-20 rounded-lg overflow-hidden border border-[#E5DED2] bg-[#F1ECE3] shrink-0">
                <ResilientImage
                  src={asset.assetType === 'video' ? asset.posterUrl || STUDIO_IMAGE_PRESETS[1].url : asset.mediaUrl}
                  alt={asset.title}
                />
              </div>
              <div className="flex-1 min-w-0 space-y-1.5">
                <div className="flex items-center gap-2 text-[11px] text-[#5C655E]">
                  {asset.assetType === 'video' ? (
                    <Film className="w-3.5 h-3.5 text-[#C85A32]" />
                  ) : (
                    <Images className="w-3.5 h-3.5 text-[#1B4332]" />
                  )}
                  <span className="capitalize font-semibold text-[#1F2421]">{asset.assetType}</span>
                  <span>·</span>
                  <span className="font-mono">Order #{asset.sortOrder}</span>
                  <span>·</span>
                  <span className={asset.isActive ? 'text-[#16A34A] font-medium' : 'text-[#5C655E]'}>
                    {asset.isActive ? 'Live' : 'Hidden'}
                  </span>
                </div>
                <p className="text-sm font-semibold text-[#1F2421] line-clamp-1">{asset.title}</p>
                {asset.subtitle && (
                  <p className="text-xs text-[#5C655E] line-clamp-2">{asset.subtitle}</p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1.5">
                  <button
                    type="button"
                    onClick={() => startEdit(asset)}
                    className="px-2.5 py-1.5 rounded-md border border-[#E5DED2] bg-[#FAF7F2] hover:bg-[#F1ECE3] text-xs font-medium text-[#1F2421] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Edit2 className="w-3 h-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleActive(asset)}
                    className="px-2.5 py-1.5 rounded-md border border-[#E5DED2] bg-white hover:bg-[#FAF7F2] text-xs font-medium text-[#1F2421] inline-flex items-center gap-1 cursor-pointer"
                  >
                    {asset.isActive ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    {asset.isActive ? 'Hide' : 'Show'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(asset)}
                    className="px-2.5 py-1.5 rounded-md border border-red-200 text-xs font-medium text-[#DC2626] hover:bg-red-50 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
