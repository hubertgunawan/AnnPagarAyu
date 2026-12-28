import {
  ALLOWED_IMAGE_MIME_TYPES,
  BUCKET_MAX_BYTES,
  CMS_SECTION_KEYS,
  type CmsContactContent,
  type CmsHeroContent,
  type CmsLandingContent,
  type CmsOverviewContent,
  type CmsPortfolioContent,
  type CmsPricelistContent,
  type CmsSectionKey,
  EVENT_TYPES,
  type EventType,
  formatIDR,
  formatWIB,
  PRICELIST_EVENT_TYPES,
  type PricelistEventType,
} from '@ann/shared';
import { type ChangeEvent, useCallback, useEffect, useState } from 'react';
import { AdminLayout } from '../../components/admin/AdminLayout';
import { ErrorBlock, LoadingBlock } from '../../components/admin/StateBlocks';
import {
  type CmsAdminResponse,
  type CmsSectionMeta,
  EVENT_TYPE_LABELS,
} from '../../lib/adminTypes';
import { ApiError, apiFetch } from '../../lib/api';

const SECTION_TABS: Array<{ key: CmsSectionKey; label: string; icon: string }> = [
  { key: 'hero', label: 'Hero', icon: 'web_asset' },
  { key: 'overview', label: 'Overview', icon: 'article' },
  { key: 'portfolio', label: 'Portfolio', icon: 'photo_library' },
  { key: 'pricelist', label: 'Pricelist', icon: 'sell' },
  { key: 'contact', label: 'Contact Info', icon: 'contact_phone' },
];

const OVERVIEW_ICON_OPTIONS = [
  { value: 'qr_code_scanner', label: 'QR Scanner' },
  { value: 'chair_alt', label: 'Seating' },
  { value: 'diversity_3', label: 'Team' },
  { value: 'verified', label: 'Verified' },
  { value: 'schedule', label: 'Schedule' },
  { value: 'celebration', label: 'Celebration' },
  { value: 'support_agent', label: 'Concierge' },
  { value: 'check_circle', label: 'Check' },
];

function createLocalId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (to < 0 || to >= list.length) return list;
  const copy = [...list];
  const [picked] = copy.splice(from, 1);
  copy.splice(to, 0, picked);
  return copy;
}

function formatWaPreview(raw: string): string | null {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return null;
  const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  return `https://wa.me/${normalized}`;
}

async function uploadCmsImage(file: File): Promise<string> {
  if (!(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
    throw new Error('Only JPEG, PNG, or WebP images are supported.');
  }
  if (file.size > BUCKET_MAX_BYTES.cms) {
    throw new Error('Image exceeds the 10 MB upload limit.');
  }
  const form = new FormData();
  form.append('image', file);
  const res = await apiFetch<{ filename: string; url: string }>('/api/cms/upload', {
    method: 'POST',
    body: form,
  });
  return res.url;
}

function ImageUploadField({
  id,
  label,
  value,
  onChange,
  helper,
}: {
  id: string;
  label: string;
  value: string | null;
  onChange: (nextUrl: string | null) => void;
  helper?: string;
}) {
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      const url = await uploadCmsImage(file);
      onChange(url);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to upload image.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-xs font-semibold text-inverse-surface">
        {label}
      </label>
      <div className="flex flex-col sm:flex-row gap-4 items-start">
        <div className="w-full sm:w-44 aspect-[4/3] rounded-lg border border-sand bg-surface-container overflow-hidden flex items-center justify-center shrink-0">
          {value ? (
            <img src={value} alt={label} className="w-full h-full object-cover" />
          ) : (
            <div className="text-center px-3 text-outline">
              <span aria-hidden="true" className="material-symbols-outlined text-2xl block">
                image
              </span>
              <span className="text-[11px]">No image</span>
            </div>
          )}
        </div>
        <div className="flex-1 w-full space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor={id}
              className={`inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface hover:bg-surface-container-high ${
                uploading ? 'opacity-60 pointer-events-none' : 'cursor-pointer'
              }`}
            >
              <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                upload
              </span>
              <span>{uploading ? 'Uploading...' : value ? 'Replace Image' : 'Upload Image'}</span>
            </label>
            <input
              id={id}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => void handleFileChange(e)}
              disabled={uploading}
              className="sr-only"
            />
            {value && (
              <button
                type="button"
                onClick={() => onChange(null)}
                disabled={uploading}
                className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-lg border border-sand text-xs font-semibold text-status-danger hover:bg-status-danger-bg"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                  delete
                </span>
                Remove
              </button>
            )}
          </div>
          {helper && <p className="text-xs text-on-surface-variant">{helper}</p>}
          {uploadError && (
            <p className="text-xs font-medium text-status-danger" role="alert">
              {uploadError}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

const inputClass =
  'w-full min-h-[42px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-sm text-inverse-surface placeholder:text-outline focus:border-secondary focus:outline-none';
const textareaClass =
  'w-full min-h-[96px] p-3 rounded-lg border border-sand bg-surface-container-lowest text-sm text-inverse-surface placeholder:text-outline focus:border-secondary focus:outline-none resize-y';

export function AdminCmsPage() {
  const [activeTab, setActiveTab] = useState<CmsSectionKey>('hero');
  const [savedSections, setSavedSections] = useState<CmsLandingContent | null>(null);
  const [draftSections, setDraftSections] = useState<CmsLandingContent | null>(null);
  const [meta, setMeta] = useState<Record<CmsSectionKey, CmsSectionMeta> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [portfolioUploading, setPortfolioUploading] = useState(false);
  const [portfolioUploadError, setPortfolioUploadError] = useState<string | null>(null);

  const loadCms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiFetch<CmsAdminResponse>('/api/cms');
      setSavedSections(data.sections);
      setDraftSections(structuredClone(data.sections));
      setMeta(data.meta);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load CMS content.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCms();
  }, [loadCms]);

  function isSectionDirty(key: CmsSectionKey): boolean {
    if (!savedSections || !draftSections) return false;
    return JSON.stringify(savedSections[key]) !== JSON.stringify(draftSections[key]);
  }

  function updateSection<K extends CmsSectionKey>(key: K, next: CmsLandingContent[K]) {
    setDraftSections((prev) => (prev ? { ...prev, [key]: next } : prev));
    setSaveError(null);
    setSaveNotice(null);
  }

  async function handleSaveSection(key: CmsSectionKey) {
    if (!draftSections) return;
    setSaving(true);
    setSaveError(null);
    setSaveNotice(null);
    try {
      const res = await apiFetch<{
        sectionKey: CmsSectionKey;
        content: CmsLandingContent[CmsSectionKey];
        updatedAt: string;
      }>(`/api/cms/${key}`, {
        method: 'PUT',
        body: JSON.stringify({ content: draftSections[key] }),
      });

      setSavedSections((prev) => (prev ? { ...prev, [key]: res.content } : prev));
      setDraftSections((prev) => (prev ? { ...prev, [key]: structuredClone(res.content) } : prev));
      setMeta((prev) =>
        prev
          ? {
              ...prev,
              [key]: {
                updatedAt: res.updatedAt,
                updatedByName: 'You',
                isDefault: false,
              },
            }
          : prev
      );
      setSaveNotice(`Saved ${SECTION_TABS.find((t) => t.key === key)?.label ?? key} section at ${formatWIB(res.updatedAt)}.`);
    } catch (err) {
      if (err instanceof ApiError) {
        setSaveError(err.message);
      } else {
        setSaveError(err instanceof Error ? err.message : 'Failed to save section.');
      }
    } finally {
      setSaving(false);
    }
  }

  function handleDiscardSection(key: CmsSectionKey) {
    if (!savedSections) return;
    setDraftSections((prev) =>
      prev ? { ...prev, [key]: structuredClone(savedSections[key]) } : prev
    );
    setSaveError(null);
    setSaveNotice(null);
  }

  async function handlePortfolioFileUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !draftSections) return;
    setPortfolioUploading(true);
    setPortfolioUploadError(null);
    try {
      const url = await uploadCmsImage(file);
      const next: CmsPortfolioContent = {
        ...draftSections.portfolio,
        items: [
          ...draftSections.portfolio.items,
          {
            id: createLocalId('pf'),
            title: file.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim() || 'New Event Photo',
            caption: '',
            eventType: 'wedding',
            imageUrl: url,
          },
        ],
      };
      updateSection('portfolio', next);
    } catch (err) {
      setPortfolioUploadError(err instanceof Error ? err.message : 'Failed to upload portfolio photo.');
    } finally {
      setPortfolioUploading(false);
    }
  }

  const activeMeta = meta?.[activeTab];
  const dirty = isSectionDirty(activeTab);

  return (
    <AdminLayout
      title="Landing Page CMS"
      subtitle="Edit public sections, upload images, and publish live updates"
      actions={
        <a
          href="/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-sm font-semibold text-inverse-surface hover:bg-surface-container-high transition-colors"
        >
          <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
            open_in_new
          </span>
          Preview Landing Page
        </a>
      }
    >
      {loading ? (
        <LoadingBlock label="Loading CMS sections..." />
      ) : error || !draftSections ? (
        <ErrorBlock message={error ?? 'CMS content unavailable.'} onRetry={() => void loadCms()} />
      ) : (
        <div className="space-y-5 max-w-5xl">
          {/* Tabs */}
          <div
            role="tablist"
            aria-label="Landing page sections"
            className="flex flex-wrap gap-2 border-b border-sand pb-3"
          >
            {SECTION_TABS.map((tab) => {
              const selected = activeTab === tab.key;
              const tabDirty = isSectionDirty(tab.key);
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    setActiveTab(tab.key);
                    setSaveError(null);
                    setSaveNotice(null);
                  }}
                  className={`inline-flex items-center gap-2 min-h-[42px] px-4 rounded-lg text-sm font-semibold border transition-colors ${
                    selected
                      ? 'bg-inverse-surface text-inverse-primary border-inverse-surface'
                      : 'bg-surface-container-low text-on-surface border-sand hover:bg-surface-container-high'
                  }`}
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                    {tab.icon}
                  </span>
                  <span>{tab.label}</span>
                  {tabDirty && (
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ${
                        selected
                          ? 'bg-status-warning-bg text-status-warning'
                          : 'bg-status-warning-bg text-status-warning'
                      }`}
                    >
                      Unsaved
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Section Card */}
          <div className="rounded-xl bg-surface-container-low border border-sand p-5 sm:p-6 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-sand">
              <div>
                <h2 className="font-headline font-bold text-lg text-inverse-surface">
                  {SECTION_TABS.find((t) => t.key === activeTab)?.label} Section
                </h2>
                <p className="text-xs text-on-surface-variant mt-0.5">
                  {activeMeta?.updatedAt
                    ? `Last updated ${formatWIB(activeMeta.updatedAt)}${
                        activeMeta.updatedByName ? ` by ${activeMeta.updatedByName}` : ''
                      }`
                    : 'Using initial default content until saved.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {dirty && (
                  <button
                    type="button"
                    onClick={() => handleDiscardSection(activeTab)}
                    disabled={saving}
                    className="min-h-[40px] px-4 rounded-lg border border-sand bg-surface-container-lowest text-sm font-semibold text-on-surface hover:bg-surface-container-high"
                  >
                    Discard Changes
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleSaveSection(activeTab)}
                  disabled={saving}
                  className="inline-flex items-center gap-2 min-h-[40px] px-5 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-on-surface disabled:opacity-60"
                >
                  <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                    save
                  </span>
                  {saving ? 'Saving...' : 'Save Section'}
                </button>
              </div>
            </div>

            {saveError && (
              <div
                role="alert"
                className="rounded-lg bg-status-danger-bg border border-status-danger/25 px-4 py-3 text-sm text-status-danger"
              >
                {saveError}
              </div>
            )}

            {saveNotice && (
              <div
                role="status"
                className="rounded-lg bg-status-seated-bg border border-status-seated/25 px-4 py-3 text-sm text-status-seated"
              >
                {saveNotice}
              </div>
            )}

            {/* HERO */}
            {activeTab === 'hero' && (() => {
              const hero: CmsHeroContent = draftSections.hero;
              const setHero = (patch: Partial<CmsHeroContent>) =>
                updateSection('hero', { ...hero, ...patch });
              return (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="hero-eyebrow" className="block text-xs font-semibold text-inverse-surface">
                        Eyebrow Label
                      </label>
                      <input
                        id="hero-eyebrow"
                        type="text"
                        value={hero.eyebrow}
                        onChange={(e) => setHero({ eyebrow: e.target.value })}
                        className={inputClass}
                        placeholder="Indonesian Wedding Hospitality"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="hero-headline" className="block text-xs font-semibold text-inverse-surface">
                        Headline *
                      </label>
                      <input
                        id="hero-headline"
                        type="text"
                        value={hero.headline}
                        onChange={(e) => setHero({ headline: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="hero-subheadline" className="block text-xs font-semibold text-inverse-surface">
                      Subheadline
                    </label>
                    <textarea
                      id="hero-subheadline"
                      value={hero.subheadline}
                      onChange={(e) => setHero({ subheadline: e.target.value })}
                      className={textareaClass}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="hero-cta-label" className="block text-xs font-semibold text-inverse-surface">
                        Primary Button Label
                      </label>
                      <input
                        id="hero-cta-label"
                        type="text"
                        value={hero.ctaLabel}
                        onChange={(e) => setHero({ ctaLabel: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="hero-cta-url" className="block text-xs font-semibold text-inverse-surface">
                        Primary Button Link
                      </label>
                      <input
                        id="hero-cta-url"
                        type="text"
                        value={hero.ctaUrl}
                        onChange={(e) => setHero({ ctaUrl: e.target.value })}
                        className={inputClass}
                        placeholder="#contact or https://wa.me/62..."
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="hero-sec-label" className="block text-xs font-semibold text-inverse-surface">
                        Secondary Button Label
                      </label>
                      <input
                        id="hero-sec-label"
                        type="text"
                        value={hero.secondaryCtaLabel}
                        onChange={(e) => setHero({ secondaryCtaLabel: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="hero-sec-url" className="block text-xs font-semibold text-inverse-surface">
                        Secondary Button Link
                      </label>
                      <input
                        id="hero-sec-url"
                        type="text"
                        value={hero.secondaryCtaUrl}
                        onChange={(e) => setHero({ secondaryCtaUrl: e.target.value })}
                        className={inputClass}
                        placeholder="#pricelist"
                      />
                    </div>
                  </div>

                  <ImageUploadField
                    id="hero-image-upload"
                    label="Hero Feature Image"
                    value={hero.imageUrl}
                    onChange={(url) => setHero({ imageUrl: url })}
                    helper="JPEG, PNG, or WebP up to 10 MB. Displays the Ann Pagar Ayu logo emblem when empty."
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="hero-caption" className="block text-xs font-semibold text-inverse-surface">
                        Image Caption
                      </label>
                      <input
                        id="hero-caption"
                        type="text"
                        value={hero.imageCaption}
                        onChange={(e) => setHero({ imageCaption: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="hero-subcaption" className="block text-xs font-semibold text-inverse-surface">
                        Image Subcaption
                      </label>
                      <input
                        id="hero-subcaption"
                        type="text"
                        value={hero.imageSubcaption}
                        onChange={(e) => setHero({ imageSubcaption: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* OVERVIEW */}
            {activeTab === 'overview' && (() => {
              const overview: CmsOverviewContent = draftSections.overview;
              const setOverview = (patch: Partial<CmsOverviewContent>) =>
                updateSection('overview', { ...overview, ...patch });
              return (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="ov-eyebrow" className="block text-xs font-semibold text-inverse-surface">
                        Eyebrow Label
                      </label>
                      <input
                        id="ov-eyebrow"
                        type="text"
                        value={overview.eyebrow}
                        onChange={(e) => setOverview({ eyebrow: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="ov-heading" className="block text-xs font-semibold text-inverse-surface">
                        Heading *
                      </label>
                      <input
                        id="ov-heading"
                        type="text"
                        value={overview.heading}
                        onChange={(e) => setOverview({ heading: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="ov-desc" className="block text-xs font-semibold text-inverse-surface">
                      Description
                    </label>
                    <textarea
                      id="ov-desc"
                      value={overview.description}
                      onChange={(e) => setOverview({ description: e.target.value })}
                      className={textareaClass}
                    />
                  </div>

                  <ImageUploadField
                    id="overview-image-upload"
                    label="Overview Photo (Optional)"
                    value={overview.imageUrl}
                    onChange={(url) => setOverview({ imageUrl: url })}
                    helper="Shown below the Overview heading when uploaded."
                  />

                  {/* Highlights */}
                  <div className="space-y-3 pt-4 border-t border-sand">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-inverse-surface">Highlights</h3>
                        <p className="text-xs text-on-surface-variant">Up to 6 service highlights.</p>
                      </div>
                      <button
                        type="button"
                        disabled={overview.highlights.length >= 6}
                        onClick={() =>
                          setOverview({
                            highlights: [
                              ...overview.highlights,
                              {
                                id: createLocalId('hl'),
                                icon: 'check_circle',
                                title: '',
                                description: '',
                              },
                            ],
                          })
                        }
                        className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface hover:bg-surface-container-high disabled:opacity-50"
                      >
                        <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                          add
                        </span>
                        Add Highlight
                      </button>
                    </div>

                    {overview.highlights.length === 0 ? (
                      <p className="text-xs text-outline italic">No highlights configured.</p>
                    ) : (
                      <div className="space-y-3">
                        {overview.highlights.map((hl, idx) => (
                          <div
                            key={hl.id}
                            className="p-4 rounded-lg bg-surface-container-lowest border border-sand space-y-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-on-surface-variant">
                                Highlight #{idx + 1}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label={`Move highlight ${idx + 1} up`}
                                  disabled={idx === 0}
                                  onClick={() =>
                                    setOverview({
                                      highlights: moveItem(overview.highlights, idx, idx - 1),
                                    })
                                  }
                                  className="min-h-[32px] min-w-[32px] rounded border border-sand inline-flex items-center justify-center disabled:opacity-40"
                                >
                                  <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                                    arrow_upward
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Move highlight ${idx + 1} down`}
                                  disabled={idx === overview.highlights.length - 1}
                                  onClick={() =>
                                    setOverview({
                                      highlights: moveItem(overview.highlights, idx, idx + 1),
                                    })
                                  }
                                  className="min-h-[32px] min-w-[32px] rounded border border-sand inline-flex items-center justify-center disabled:opacity-40"
                                >
                                  <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                                    arrow_downward
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Remove highlight ${idx + 1}`}
                                  onClick={() =>
                                    setOverview({
                                      highlights: overview.highlights.filter((_, i) => i !== idx),
                                    })
                                  }
                                  className="min-h-[32px] min-w-[32px] rounded border border-sand text-status-danger inline-flex items-center justify-center hover:bg-status-danger-bg"
                                >
                                  <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                                    delete
                                  </span>
                                </button>
                              </div>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                              <div className="space-y-1">
                                <label htmlFor={`hl-icon-${hl.id}`} className="text-[11px] font-semibold text-on-surface-variant">
                                  Icon
                                </label>
                                <select
                                  id={`hl-icon-${hl.id}`}
                                  value={hl.icon}
                                  onChange={(e) => {
                                    const next = [...overview.highlights];
                                    next[idx] = { ...hl, icon: e.target.value };
                                    setOverview({ highlights: next });
                                  }}
                                  className={inputClass}
                                >
                                  {OVERVIEW_ICON_OPTIONS.map((opt) => (
                                    <option key={opt.value} value={opt.value}>
                                      {opt.label}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="space-y-1 sm:col-span-2">
                                <label htmlFor={`hl-title-${hl.id}`} className="text-[11px] font-semibold text-on-surface-variant">
                                  Title *
                                </label>
                                <input
                                  id={`hl-title-${hl.id}`}
                                  type="text"
                                  value={hl.title}
                                  onChange={(e) => {
                                    const next = [...overview.highlights];
                                    next[idx] = { ...hl, title: e.target.value };
                                    setOverview({ highlights: next });
                                  }}
                                  className={inputClass}
                                />
                              </div>
                            </div>
                            <div className="space-y-1">
                              <label htmlFor={`hl-desc-${hl.id}`} className="text-[11px] font-semibold text-on-surface-variant">
                                Description
                              </label>
                              <input
                                id={`hl-desc-${hl.id}`}
                                type="text"
                                value={hl.description}
                                onChange={(e) => {
                                  const next = [...overview.highlights];
                                  next[idx] = { ...hl, description: e.target.value };
                                  setOverview({ highlights: next });
                                }}
                                className={inputClass}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Stats */}
                  <div className="space-y-3 pt-4 border-t border-sand">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-inverse-surface">Verified Stats (Optional)</h3>
                        <p className="text-xs text-on-surface-variant">
                          Only add real numbers you have verified. Hidden on the landing page when empty.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={overview.stats.length >= 6}
                        onClick={() =>
                          setOverview({
                            stats: [
                              ...overview.stats,
                              { id: createLocalId('stat'), value: '', label: '' },
                            ],
                          })
                        }
                        className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-lg border border-sand bg-surface-container-lowest text-xs font-semibold text-inverse-surface hover:bg-surface-container-high disabled:opacity-50"
                      >
                        <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                          add
                        </span>
                        Add Stat
                      </button>
                    </div>
                    {overview.stats.length > 0 && (
                      <div className="space-y-2">
                        {overview.stats.map((stat, idx) => (
                          <div key={stat.id} className="grid grid-cols-1 sm:grid-cols-[140px_1fr_auto] gap-2 items-center">
                            <input
                              type="text"
                              aria-label={`Stat ${idx + 1} value`}
                              placeholder="e.g. 120+"
                              value={stat.value}
                              onChange={(e) => {
                                const next = [...overview.stats];
                                next[idx] = { ...stat, value: e.target.value };
                                setOverview({ stats: next });
                              }}
                              className={`${inputClass} tabular-nums`}
                            />
                            <input
                              type="text"
                              aria-label={`Stat ${idx + 1} label`}
                              placeholder="e.g. Events Served"
                              value={stat.label}
                              onChange={(e) => {
                                const next = [...overview.stats];
                                next[idx] = { ...stat, label: e.target.value };
                                setOverview({ stats: next });
                              }}
                              className={inputClass}
                            />
                            <button
                              type="button"
                              aria-label={`Remove stat ${idx + 1}`}
                              onClick={() =>
                                setOverview({
                                  stats: overview.stats.filter((_, i) => i !== idx),
                                })
                              }
                              className="min-h-[42px] min-w-[42px] rounded-lg border border-sand text-status-danger inline-flex items-center justify-center hover:bg-status-danger-bg"
                            >
                              <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
                                delete
                              </span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* PORTFOLIO */}
            {activeTab === 'portfolio' && (() => {
              const portfolio: CmsPortfolioContent = draftSections.portfolio;
              const setPortfolio = (patch: Partial<CmsPortfolioContent>) =>
                updateSection('portfolio', { ...portfolio, ...patch });
              return (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="pf-eyebrow" className="block text-xs font-semibold text-inverse-surface">
                        Eyebrow Label
                      </label>
                      <input
                        id="pf-eyebrow"
                        type="text"
                        value={portfolio.eyebrow}
                        onChange={(e) => setPortfolio({ eyebrow: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="pf-heading" className="block text-xs font-semibold text-inverse-surface">
                        Heading *
                      </label>
                      <input
                        id="pf-heading"
                        type="text"
                        value={portfolio.heading}
                        onChange={(e) => setPortfolio({ heading: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="pf-desc" className="block text-xs font-semibold text-inverse-surface">
                      Description
                    </label>
                    <textarea
                      id="pf-desc"
                      value={portfolio.description}
                      onChange={(e) => setPortfolio({ description: e.target.value })}
                      className={textareaClass}
                    />
                  </div>

                  <div className="pt-4 border-t border-sand space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-sm font-bold text-inverse-surface">
                          Gallery Items ({portfolio.items.length}/30)
                        </h3>
                        <p className="text-xs text-on-surface-variant">
                          Upload event photographs and tag each by event type.
                        </p>
                      </div>
                      <label
                        htmlFor="portfolio-add-upload"
                        className={`inline-flex items-center gap-2 min-h-[40px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold hover:bg-on-surface ${
                          portfolioUploading || portfolio.items.length >= 30
                            ? 'opacity-60 pointer-events-none'
                            : 'cursor-pointer'
                        }`}
                      >
                        <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                          add_photo_alternate
                        </span>
                        {portfolioUploading ? 'Uploading...' : 'Upload Portfolio Photo'}
                      </label>
                      <input
                        id="portfolio-add-upload"
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) => void handlePortfolioFileUpload(e)}
                        disabled={portfolioUploading || portfolio.items.length >= 30}
                        className="sr-only"
                      />
                    </div>

                    {portfolioUploadError && (
                      <p role="alert" className="text-xs font-medium text-status-danger">
                        {portfolioUploadError}
                      </p>
                    )}

                    {portfolio.items.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-sand bg-surface-container p-8 text-center text-xs text-on-surface-variant">
                        No portfolio photos added yet. Upload your first photo above.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {portfolio.items.map((item, idx) => (
                          <div
                            key={item.id}
                            className="p-4 rounded-lg bg-surface-container-lowest border border-sand grid grid-cols-1 md:grid-cols-[160px_1fr] gap-4"
                          >
                            <div className="aspect-[16/10] md:aspect-[4/3] rounded-lg overflow-hidden border border-sand bg-surface-container">
                              <img
                                src={item.imageUrl}
                                alt={item.title || 'Portfolio photo'}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="space-y-3">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-on-surface-variant">
                                  Photo #{idx + 1}
                                </span>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    aria-label={`Move photo ${idx + 1} up`}
                                    disabled={idx === 0}
                                    onClick={() =>
                                      setPortfolio({ items: moveItem(portfolio.items, idx, idx - 1) })
                                    }
                                    className="min-h-[32px] min-w-[32px] rounded border border-sand inline-flex items-center justify-center disabled:opacity-40"
                                  >
                                    <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                                      arrow_upward
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Move photo ${idx + 1} down`}
                                    disabled={idx === portfolio.items.length - 1}
                                    onClick={() =>
                                      setPortfolio({ items: moveItem(portfolio.items, idx, idx + 1) })
                                    }
                                    className="min-h-[32px] min-w-[32px] rounded border border-sand inline-flex items-center justify-center disabled:opacity-40"
                                  >
                                    <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                                      arrow_downward
                                    </span>
                                  </button>
                                  <button
                                    type="button"
                                    aria-label={`Remove photo ${idx + 1}`}
                                    onClick={() =>
                                      setPortfolio({
                                        items: portfolio.items.filter((_, i) => i !== idx),
                                      })
                                    }
                                    className="min-h-[32px] min-w-[32px] rounded border border-sand text-status-danger inline-flex items-center justify-center hover:bg-status-danger-bg"
                                  >
                                    <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                                      delete
                                    </span>
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px] gap-3">
                                <input
                                  type="text"
                                  aria-label={`Photo ${idx + 1} title`}
                                  placeholder="Title *"
                                  value={item.title}
                                  onChange={(e) => {
                                    const next = [...portfolio.items];
                                    next[idx] = { ...item, title: e.target.value };
                                    setPortfolio({ items: next });
                                  }}
                                  className={inputClass}
                                />
                                <select
                                  aria-label={`Photo ${idx + 1} event type`}
                                  value={item.eventType}
                                  onChange={(e) => {
                                    const next = [...portfolio.items];
                                    next[idx] = { ...item, eventType: e.target.value as EventType };
                                    setPortfolio({ items: next });
                                  }}
                                  className={inputClass}
                                >
                                  {EVENT_TYPES.map((et) => (
                                    <option key={et} value={et}>
                                      {EVENT_TYPE_LABELS[et]}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <input
                                type="text"
                                aria-label={`Photo ${idx + 1} caption`}
                                placeholder="Short caption (optional)"
                                value={item.caption}
                                onChange={(e) => {
                                  const next = [...portfolio.items];
                                  next[idx] = { ...item, caption: e.target.value };
                                  setPortfolio({ items: next });
                                }}
                                className={inputClass}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* PRICELIST */}
            {activeTab === 'pricelist' && (() => {
              const pricelist: CmsPricelistContent = draftSections.pricelist;
              const setPricelist = (patch: Partial<CmsPricelistContent>) =>
                updateSection('pricelist', { ...pricelist, ...patch });
              return (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="pl-eyebrow" className="block text-xs font-semibold text-inverse-surface">
                        Eyebrow Label
                      </label>
                      <input
                        id="pl-eyebrow"
                        type="text"
                        value={pricelist.eyebrow}
                        onChange={(e) => setPricelist({ eyebrow: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="pl-heading" className="block text-xs font-semibold text-inverse-surface">
                        Heading *
                      </label>
                      <input
                        id="pl-heading"
                        type="text"
                        value={pricelist.heading}
                        onChange={(e) => setPricelist({ heading: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="pl-desc" className="block text-xs font-semibold text-inverse-surface">
                      Description
                    </label>
                    <textarea
                      id="pl-desc"
                      value={pricelist.description}
                      onChange={(e) => setPricelist({ description: e.target.value })}
                      className={textareaClass}
                    />
                  </div>

                  <div className="pt-4 border-t border-sand space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-inverse-surface">
                          Packages ({pricelist.packages.length}/20)
                        </h3>
                        <p className="text-xs text-on-surface-variant">
                          All prices are stored as whole IDR integers.
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={pricelist.packages.length >= 20}
                        onClick={() =>
                          setPricelist({
                            packages: [
                              ...pricelist.packages,
                              {
                                id: createLocalId('pkg'),
                                name: '',
                                tagline: '',
                                eventType: 'wedding',
                                price: 0,
                                inclusions: [],
                                highlighted: false,
                                badgeText: '',
                                ctaLabel: 'Inquire Package',
                              },
                            ],
                          })
                        }
                        className="inline-flex items-center gap-1 min-h-[40px] px-4 rounded-lg bg-inverse-surface text-inverse-primary text-xs font-semibold hover:bg-on-surface disabled:opacity-50"
                      >
                        <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                          add
                        </span>
                        Add Package
                      </button>
                    </div>

                    {pricelist.packages.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-sand bg-surface-container p-8 text-center text-xs text-on-surface-variant">
                        No packages configured yet.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {pricelist.packages.map((pkg, idx) => (
                          <div
                            key={pkg.id}
                            className={`p-4 sm:p-5 rounded-xl bg-surface-container-lowest border space-y-4 ${
                              pkg.highlighted ? 'border-secondary border-2' : 'border-sand'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-bold text-inverse-surface">
                                Package #{idx + 1} {pkg.name ? `(${pkg.name})` : ''}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  aria-label={`Move package ${idx + 1} up`}
                                  disabled={idx === 0}
                                  onClick={() =>
                                    setPricelist({
                                      packages: moveItem(pricelist.packages, idx, idx - 1),
                                    })
                                  }
                                  className="min-h-[32px] min-w-[32px] rounded border border-sand inline-flex items-center justify-center disabled:opacity-40"
                                >
                                  <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                                    arrow_upward
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Move package ${idx + 1} down`}
                                  disabled={idx === pricelist.packages.length - 1}
                                  onClick={() =>
                                    setPricelist({
                                      packages: moveItem(pricelist.packages, idx, idx + 1),
                                    })
                                  }
                                  className="min-h-[32px] min-w-[32px] rounded border border-sand inline-flex items-center justify-center disabled:opacity-40"
                                >
                                  <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                                    arrow_downward
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Remove package ${idx + 1}`}
                                  onClick={() =>
                                    setPricelist({
                                      packages: pricelist.packages.filter((_, i) => i !== idx),
                                    })
                                  }
                                  className="min-h-[32px] min-w-[32px] rounded border border-sand text-status-danger inline-flex items-center justify-center hover:bg-status-danger-bg"
                                >
                                  <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                                    delete
                                  </span>
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                              <div className="space-y-1">
                                <label htmlFor={`pkg-name-${pkg.id}`} className="text-[11px] font-semibold text-on-surface-variant">
                                  Package Name *
                                </label>
                                <input
                                  id={`pkg-name-${pkg.id}`}
                                  type="text"
                                  value={pkg.name}
                                  onChange={(e) => {
                                    const next = [...pricelist.packages];
                                    next[idx] = { ...pkg, name: e.target.value };
                                    setPricelist({ packages: next });
                                  }}
                                  className={inputClass}
                                />
                              </div>
                              <div className="space-y-1">
                                <label htmlFor={`pkg-price-${pkg.id}`} className="text-[11px] font-semibold text-on-surface-variant">
                                  Price (IDR Integer) *
                                </label>
                                <input
                                  id={`pkg-price-${pkg.id}`}
                                  type="number"
                                  min={0}
                                  step={1}
                                  value={pkg.price}
                                  onChange={(e) => {
                                    const parsed = Number.parseInt(e.target.value, 10);
                                    const next = [...pricelist.packages];
                                    next[idx] = {
                                      ...pkg,
                                      price: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0,
                                    };
                                    setPricelist({ packages: next });
                                  }}
                                  className={`${inputClass} tabular-nums`}
                                />
                                <p className="text-[11px] text-secondary font-medium tabular-nums">
                                  Preview: {formatIDR(pkg.price)}
                                </p>
                              </div>
                              <div className="space-y-1">
                                <label htmlFor={`pkg-type-${pkg.id}`} className="text-[11px] font-semibold text-on-surface-variant">
                                  Event Type
                                </label>
                                <select
                                  id={`pkg-type-${pkg.id}`}
                                  value={pkg.eventType}
                                  onChange={(e) => {
                                    const next = [...pricelist.packages];
                                    next[idx] = {
                                      ...pkg,
                                      eventType: e.target.value as PricelistEventType,
                                    };
                                    setPricelist({ packages: next });
                                  }}
                                  className={inputClass}
                                >
                                  {PRICELIST_EVENT_TYPES.map((et) => (
                                    <option key={et} value={et}>
                                      {et === 'all' ? 'All Events' : EVENT_TYPE_LABELS[et]}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <div className="space-y-1">
                                <label htmlFor={`pkg-tagline-${pkg.id}`} className="text-[11px] font-semibold text-on-surface-variant">
                                  Tagline
                                </label>
                                <input
                                  id={`pkg-tagline-${pkg.id}`}
                                  type="text"
                                  placeholder="e.g. Most Requested"
                                  value={pkg.tagline}
                                  onChange={(e) => {
                                    const next = [...pricelist.packages];
                                    next[idx] = { ...pkg, tagline: e.target.value };
                                    setPricelist({ packages: next });
                                  }}
                                  className={inputClass}
                                />
                              </div>
                              <div className="space-y-1">
                                <label htmlFor={`pkg-badge-${pkg.id}`} className="text-[11px] font-semibold text-on-surface-variant">
                                  Badge Text
                                </label>
                                <input
                                  id={`pkg-badge-${pkg.id}`}
                                  type="text"
                                  placeholder="e.g. Signature"
                                  value={pkg.badgeText}
                                  onChange={(e) => {
                                    const next = [...pricelist.packages];
                                    next[idx] = { ...pkg, badgeText: e.target.value };
                                    setPricelist({ packages: next });
                                  }}
                                  className={inputClass}
                                />
                              </div>
                              <div className="space-y-1">
                                <label htmlFor={`pkg-cta-${pkg.id}`} className="text-[11px] font-semibold text-on-surface-variant">
                                  Button Label
                                </label>
                                <input
                                  id={`pkg-cta-${pkg.id}`}
                                  type="text"
                                  value={pkg.ctaLabel}
                                  onChange={(e) => {
                                    const next = [...pricelist.packages];
                                    next[idx] = { ...pkg, ctaLabel: e.target.value };
                                    setPricelist({ packages: next });
                                  }}
                                  className={inputClass}
                                />
                              </div>
                            </div>

                            <label className="inline-flex items-center gap-2 text-xs font-semibold text-inverse-surface">
                              <input
                                type="checkbox"
                                checked={pkg.highlighted}
                                onChange={(e) => {
                                  const next = [...pricelist.packages];
                                  next[idx] = { ...pkg, highlighted: e.target.checked };
                                  setPricelist({ packages: next });
                                }}
                                className="rounded border-sand text-inverse-surface focus:ring-secondary"
                              />
                              Highlight this package with accent border
                            </label>

                            <div className="space-y-2 pt-2 border-t border-sand">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-semibold text-on-surface-variant">
                                  Inclusions ({pkg.inclusions.length}/20)
                                </span>
                                <button
                                  type="button"
                                  disabled={pkg.inclusions.length >= 20}
                                  onClick={() => {
                                    const next = [...pricelist.packages];
                                    next[idx] = {
                                      ...pkg,
                                      inclusions: [...pkg.inclusions, ''],
                                    };
                                    setPricelist({ packages: next });
                                  }}
                                  className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded border border-sand text-xs font-semibold hover:bg-surface-container-high disabled:opacity-50"
                                >
                                  <span aria-hidden="true" className="material-symbols-outlined text-[15px]">
                                    add
                                  </span>
                                  Add Inclusion
                                </button>
                              </div>
                              <div className="space-y-2">
                                {pkg.inclusions.map((inc, incIdx) => (
                                  <div key={`${pkg.id}-inc-${incIdx}`} className="flex items-center gap-2">
                                    <input
                                      type="text"
                                      aria-label={`Package ${idx + 1} inclusion ${incIdx + 1}`}
                                      placeholder="e.g. 6 professional pagar ayu hostesses"
                                      value={inc}
                                      onChange={(e) => {
                                        const nextPkgs = [...pricelist.packages];
                                        const nextIncs = [...pkg.inclusions];
                                        nextIncs[incIdx] = e.target.value;
                                        nextPkgs[idx] = { ...pkg, inclusions: nextIncs };
                                        setPricelist({ packages: nextPkgs });
                                      }}
                                      className={inputClass}
                                    />
                                    <button
                                      type="button"
                                      aria-label={`Remove inclusion ${incIdx + 1}`}
                                      onClick={() => {
                                        const nextPkgs = [...pricelist.packages];
                                        nextPkgs[idx] = {
                                          ...pkg,
                                          inclusions: pkg.inclusions.filter((_, i) => i !== incIdx),
                                        };
                                        setPricelist({ packages: nextPkgs });
                                      }}
                                      className="min-h-[42px] min-w-[42px] rounded-lg border border-sand text-status-danger inline-flex items-center justify-center hover:bg-status-danger-bg shrink-0"
                                    >
                                      <span aria-hidden="true" className="material-symbols-outlined text-[16px]">
                                        close
                                      </span>
                                    </button>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* CONTACT */}
            {activeTab === 'contact' && (() => {
              const contact: CmsContactContent = draftSections.contact;
              const setContact = (patch: Partial<CmsContactContent>) =>
                updateSection('contact', { ...contact, ...patch });
              const waPreview = formatWaPreview(contact.whatsapp);
              return (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="ct-eyebrow" className="block text-xs font-semibold text-inverse-surface">
                        Eyebrow Label
                      </label>
                      <input
                        id="ct-eyebrow"
                        type="text"
                        value={contact.eyebrow}
                        onChange={(e) => setContact({ eyebrow: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="ct-heading" className="block text-xs font-semibold text-inverse-surface">
                        Heading *
                      </label>
                      <input
                        id="ct-heading"
                        type="text"
                        value={contact.heading}
                        onChange={(e) => setContact({ heading: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="ct-desc" className="block text-xs font-semibold text-inverse-surface">
                      Description
                    </label>
                    <textarea
                      id="ct-desc"
                      value={contact.description}
                      onChange={(e) => setContact({ description: e.target.value })}
                      className={textareaClass}
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label htmlFor="ct-wa" className="block text-xs font-semibold text-inverse-surface">
                        WhatsApp Number
                      </label>
                      <input
                        id="ct-wa"
                        type="text"
                        value={contact.whatsapp}
                        onChange={(e) => setContact({ whatsapp: e.target.value })}
                        className={`${inputClass} tabular-nums`}
                        placeholder="+62 812-3456-7890"
                      />
                      {waPreview && (
                        <p className="text-[11px] text-secondary break-all">Link: {waPreview}</p>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="ct-phone" className="block text-xs font-semibold text-inverse-surface">
                        Phone Number
                      </label>
                      <input
                        id="ct-phone"
                        type="text"
                        value={contact.phone}
                        onChange={(e) => setContact({ phone: e.target.value })}
                        className={`${inputClass} tabular-nums`}
                        placeholder="+62 21-..."
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="ct-ig-handle" className="block text-xs font-semibold text-inverse-surface">
                        Instagram Handle
                      </label>
                      <input
                        id="ct-ig-handle"
                        type="text"
                        value={contact.instagramHandle}
                        onChange={(e) => setContact({ instagramHandle: e.target.value })}
                        className={inputClass}
                        placeholder="@annpagarayu"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="ct-ig-url" className="block text-xs font-semibold text-inverse-surface">
                        Instagram URL (Optional)
                      </label>
                      <input
                        id="ct-ig-url"
                        type="text"
                        value={contact.instagramUrl}
                        onChange={(e) => setContact({ instagramUrl: e.target.value })}
                        className={inputClass}
                        placeholder="https://instagram.com/annpagarayu"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="ct-email" className="block text-xs font-semibold text-inverse-surface">
                        Email Address
                      </label>
                      <input
                        id="ct-email"
                        type="email"
                        value={contact.email}
                        onChange={(e) => setContact({ email: e.target.value })}
                        className={inputClass}
                        placeholder="hello@annpagarayu.com"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label htmlFor="ct-area" className="block text-xs font-semibold text-inverse-surface">
                        Service Area
                      </label>
                      <input
                        id="ct-area"
                        type="text"
                        value={contact.serviceArea}
                        onChange={(e) => setContact({ serviceArea: e.target.value })}
                        className={inputClass}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="ct-address" className="block text-xs font-semibold text-inverse-surface">
                      Office Address (Optional)
                    </label>
                    <input
                      id="ct-address"
                      type="text"
                      value={contact.address}
                      onChange={(e) => setContact({ address: e.target.value })}
                      className={inputClass}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="ct-copy" className="block text-xs font-semibold text-inverse-surface">
                      Footer Copyright Text
                    </label>
                    <input
                      id="ct-copy"
                      type="text"
                      value={contact.footerCopyright}
                      onChange={(e) => setContact({ footerCopyright: e.target.value })}
                      className={inputClass}
                    />
                  </div>
                </div>
              );
            })()}
          </div>

          <p className="text-xs text-outline">
            Sections managed: {CMS_SECTION_KEYS.join(', ')}. Changes apply immediately on the public landing page after saving.
          </p>
        </div>
      )}
    </AdminLayout>
  );
}
