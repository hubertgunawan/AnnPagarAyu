import {
  type CmsLandingContent,
  type CmsPortfolioItem,
  DEFAULT_CMS_CONTENT,
  EVENT_TYPES,
  type EventType,
  formatIDR,
} from '@ann/shared';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { BrandLogo } from '../components/BrandLogo';
import { type CmsPublicResponse, EVENT_TYPE_LABELS } from '../lib/adminTypes';
import {
  animateSvgStrokeDraw,
  EASE_EDITORIAL,
  EASE_GENTLE,
  gsap,
  prefersReducedMotion,
  ScrollTrigger,
} from '../lib/motion';

function buildWhatsAppHref(rawNumber: string, message?: string): string | null {
  const digits = rawNumber.replace(/[^\d]/g, '');
  if (!digits) return null;
  const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  if (!message) return `https://wa.me/${normalized}`;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

function isExternalUrl(url: string): boolean {
  return url.startsWith('http://') || url.startsWith('https://');
}

function CtaAnchor({
  href,
  label,
  variant,
  icon,
}: {
  href: string;
  label: string;
  variant: 'primary' | 'secondary';
  icon?: string;
}) {
  const className =
    variant === 'primary'
      ? 'inline-flex items-center justify-center gap-2 min-h-[48px] px-7 rounded-lg bg-inverse-surface text-inverse-primary text-sm font-semibold hover:bg-on-surface active:scale-[0.98] transition-all'
      : 'inline-flex items-center justify-center gap-2 min-h-[48px] px-7 rounded-lg bg-surface-container-lowest border border-sand text-inverse-surface text-sm font-semibold hover:border-secondary hover:bg-surface-container-high active:scale-[0.98] transition-all';

  if (href.startsWith('/') && !href.startsWith('//')) {
    return (
      <Link to={href} className={className}>
        {icon && (
          <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
            {icon}
          </span>
        )}
        <span>{label}</span>
      </Link>
    );
  }

  const external = isExternalUrl(href);
  return (
    <a
      href={href}
      target={external ? '_blank' : undefined}
      rel={external ? 'noopener noreferrer' : undefined}
      className={className}
    >
      {icon && (
        <span aria-hidden="true" className="material-symbols-outlined text-[18px]">
          {icon}
        </span>
      )}
      <span>{label}</span>
    </a>
  );
}

const NAV_LINKS = [
  { href: '#overview', label: 'Overview' },
  { href: '#portfolio', label: 'Portfolio' },
  { href: '#pricelist', label: 'Pricelist' },
  { href: '#contact', label: 'Contact' },
];

export function LandingPage() {
  const [sections, setSections] = useState<CmsLandingContent>(DEFAULT_CMS_CONTENT);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [portfolioFilter, setPortfolioFilter] = useState<'all' | EventType>('all');
  const [lightboxItem, setLightboxItem] = useState<CmsPortfolioItem | null>(null);

  const pageRef = useRef<HTMLDivElement | null>(null);
  const lightboxPanelRef = useRef<HTMLDivElement | null>(null);
  const mobileMenuRef = useRef<HTMLElement | null>(null);
  const portfolioInitializedRef = useRef(false);

  const loadLanding = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/public/landing', { cache: 'no-store' });
      if (!res.ok) {
        throw new Error(`Could not load latest site content (${res.status})`);
      }
      const data = (await res.json()) as CmsPublicResponse;
      setSections(data.sections);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load latest site content.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLanding();
  }, [loadLanding]);

  useEffect(() => {
    if (!mobileMenuOpen && !lightboxItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        setLightboxItem(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen, lightboxItem]);

  useLayoutEffect(() => {
    if (loading || prefersReducedMotion() || !pageRef.current) return;

    const ctx = gsap.context(() => {
      const heroItems = gsap.utils.toArray<HTMLElement>('[data-gsap="hero-item"]');
      if (heroItems.length > 0) {
        gsap.from(heroItems, {
          y: 16,
          opacity: 0,
          duration: 0.65,
          stagger: 0.08,
          ease: EASE_EDITORIAL,
          clearProps: 'transform,opacity',
        });
      }

      // Keep hero image at opacity 1 for LCP; animate only the frame offset.
      const heroFrame = pageRef.current?.querySelector<HTMLElement>('[data-gsap="hero-frame"]');
      if (heroFrame) {
        gsap.from(heroFrame, {
          y: 12,
          duration: 0.7,
          ease: EASE_EDITORIAL,
          clearProps: 'transform',
        });

        gsap.to(heroFrame, {
          yPercent: 4,
          ease: 'none',
          scrollTrigger: {
            trigger: '[data-gsap="hero-section"]',
            start: 'top top',
            end: 'bottom top',
            scrub: 0.8,
          },
        });
      }

      const butterflyPaths =
        pageRef.current?.querySelectorAll<SVGGeometryElement>('[data-gsap="hero-butterfly"] path') ?? [];
      animateSvgStrokeDraw(butterflyPaths, { duration: 1.0, stagger: 0.07, delay: 0.15 });

      const overviewReveals = gsap.utils.toArray<HTMLElement>('[data-gsap="overview-reveal"]');
      if (overviewReveals.length > 0) {
        gsap.from(overviewReveals, {
          y: 20,
          opacity: 0,
          duration: 0.6,
          stagger: 0.08,
          ease: EASE_EDITORIAL,
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: '#overview',
            start: 'top 86%',
            once: true,
          },
        });
      }

      const overviewCards = gsap.utils.toArray<HTMLElement>('[data-gsap="overview-card"]');
      if (overviewCards.length > 0) {
        gsap.from(overviewCards, {
          y: 18,
          opacity: 0,
          duration: 0.5,
          stagger: 0.08,
          ease: EASE_GENTLE,
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: overviewCards[0],
            start: 'top 88%',
            once: true,
          },
        });
      }

      const overviewStats = gsap.utils.toArray<HTMLElement>('[data-gsap="overview-stat"]');
      if (overviewStats.length > 0) {
        gsap.from(overviewStats, {
          y: 14,
          opacity: 0,
          duration: 0.5,
          stagger: 0.08,
          ease: EASE_GENTLE,
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: overviewStats[0],
            start: 'top 90%',
            once: true,
          },
        });
      }

      const pricelistCards = gsap.utils.toArray<HTMLElement>('[data-gsap="pricelist-card"]');
      if (pricelistCards.length > 0) {
        gsap.from(pricelistCards, {
          y: 22,
          opacity: 0,
          duration: 0.55,
          stagger: 0.09,
          ease: EASE_EDITORIAL,
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: '#pricelist',
            start: 'top 84%',
            once: true,
          },
        });
      }

      const contactCards = gsap.utils.toArray<HTMLElement>('[data-gsap="contact-card"]');
      if (contactCards.length > 0) {
        gsap.from(contactCards, {
          y: 18,
          opacity: 0,
          duration: 0.5,
          stagger: 0.07,
          ease: EASE_GENTLE,
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: '#contact',
            start: 'top 86%',
            once: true,
          },
        });
      }
    }, pageRef);

    ScrollTrigger.refresh();
    return () => ctx.revert();
  }, [loading]);

  useLayoutEffect(() => {
    if (prefersReducedMotion() || !pageRef.current) return;
    if (sections.portfolio.items.length === 0) return;

    const ctx = gsap.context(() => {
      const cards = gsap.utils.toArray<HTMLElement>('[data-gsap="portfolio-card"]');
      if (cards.length === 0) return;

      const isFilterChange = portfolioInitializedRef.current;
      portfolioInitializedRef.current = true;

      gsap.from(cards, {
        y: 18,
        opacity: 0,
        duration: 0.45,
        stagger: 0.06,
        ease: EASE_GENTLE,
        clearProps: 'transform,opacity',
        ...(isFilterChange
          ? {}
          : {
              scrollTrigger: {
                trigger: '#portfolio',
                start: 'top 86%',
                once: true,
              },
            }),
      });
    }, pageRef);

    return () => ctx.revert();
  }, [portfolioFilter, sections.portfolio.items.length]);

  useLayoutEffect(() => {
    if (!lightboxItem || prefersReducedMotion() || !lightboxPanelRef.current) return;
    const tween = gsap.from(lightboxPanelRef.current, {
      scale: 0.96,
      y: 10,
      opacity: 0,
      duration: 0.24,
      ease: EASE_GENTLE,
      clearProps: 'transform,opacity',
    });
    return () => {
      tween.kill();
    };
  }, [lightboxItem]);

  useLayoutEffect(() => {
    if (!mobileMenuOpen || prefersReducedMotion() || !mobileMenuRef.current) return;
    const tween = gsap.from(mobileMenuRef.current, {
      y: -8,
      opacity: 0,
      duration: 0.2,
      ease: EASE_GENTLE,
      clearProps: 'transform,opacity',
    });
    return () => {
      tween.kill();
    };
  }, [mobileMenuOpen]);

  const { hero, overview, portfolio, pricelist, contact } = sections;

  const whatsappHref = buildWhatsAppHref(contact.whatsapp);
  const phoneDigits = contact.phone.replace(/[^\d+]/g, '');
  const instagramHref =
    contact.instagramUrl ||
    (contact.instagramHandle
      ? `https://instagram.com/${contact.instagramHandle.replace(/^@/, '')}`
      : '');

  const filteredPortfolio =
    portfolioFilter === 'all'
      ? portfolio.items
      : portfolio.items.filter((item) => item.eventType === portfolioFilter);

  const packageGridCols =
    pricelist.packages.length === 1
      ? 'lg:grid-cols-1 max-w-xl'
      : pricelist.packages.length === 2
        ? 'lg:grid-cols-2 max-w-4xl'
        : 'lg:grid-cols-3';

  const copyrightYear = new Date().getFullYear();

  return (
    <div ref={pageRef} className="min-h-screen bg-surface-container text-on-surface flex flex-col">
      {/* Sticky TopNavBar */}
      <header className="sticky top-0 w-full z-40 bg-surface-container-low border-b border-sand">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-3 flex items-center justify-between gap-4">
          <a
            href="#top"
            className="inline-flex items-center min-h-[44px]"
            aria-label="Ann Pagar Ayu home"
          >
            <BrandLogo size="sm" />
          </a>

          <nav aria-label="Primary navigation" className="hidden md:flex items-center gap-8 text-sm font-medium">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="text-on-surface-variant hover:text-inverse-surface transition-colors min-h-[44px] inline-flex items-center"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-landing-nav"
            aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-sand bg-surface-container-lowest text-inverse-surface hover:bg-surface-container-high"
          >
            <span aria-hidden="true" className="material-symbols-outlined text-[22px]">
              {mobileMenuOpen ? 'close' : 'menu'}
            </span>
          </button>
        </div>

        {/* Mobile menu panel */}
        {mobileMenuOpen && (
          <nav
            ref={mobileMenuRef}
            id="mobile-landing-nav"
            aria-label="Mobile navigation"
            className="md:hidden border-t border-sand bg-surface-container-low px-5 py-4 space-y-1"
          >
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center min-h-[44px] px-3 rounded-lg text-sm font-medium text-on-surface hover:bg-surface-container-high"
              >
                {link.label}
              </a>
            ))}
          </nav>
        )}
      </header>

      <main id="top" className="flex-1">
        {error && (
          <div
            role="alert"
            className="bg-status-warning-bg border-b border-champagne px-5 sm:px-6 py-3"
          >
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-status-warning">
              <span>{error} Showing standard preview details instead.</span>
              <button
                type="button"
                onClick={() => void loadLanding()}
                className="min-h-[36px] px-3 rounded-lg border border-status-warning/40 bg-surface-container-lowest text-inverse-surface font-semibold hover:bg-surface-container-high"
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {/* Hero Section */}
        <section
          data-gsap="hero-section"
          className="relative overflow-hidden bg-surface-container-low border-b border-sand"
        >
          <div className="max-w-7xl mx-auto px-5 sm:px-6 py-14 md:py-20 lg:py-24">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
              <div className="lg:col-span-6 space-y-6">
                {hero.eyebrow && (
                  <p
                    data-gsap="hero-item"
                    className="text-xs font-label font-semibold tracking-[0.16em] text-secondary uppercase"
                  >
                    {hero.eyebrow}
                  </p>
                )}
                <h1
                  data-gsap="hero-item"
                  className="text-4xl sm:text-5xl lg:text-[3.4rem] font-headline font-extrabold tracking-tight text-inverse-surface leading-[1.1]"
                >
                  {hero.headline}
                </h1>
                {hero.subheadline && (
                  <p
                    data-gsap="hero-item"
                    className="text-base sm:text-lg text-on-surface-variant leading-relaxed max-w-xl"
                  >
                    {hero.subheadline}
                  </p>
                )}
                {(hero.ctaLabel && hero.ctaUrl) || (hero.secondaryCtaLabel && hero.secondaryCtaUrl) ? (
                  <div data-gsap="hero-item" className="flex flex-wrap items-center gap-3 pt-2">
                    {hero.ctaLabel && hero.ctaUrl && (
                      <CtaAnchor
                        href={hero.ctaUrl}
                        label={hero.ctaLabel}
                        variant="primary"
                        icon={hero.ctaUrl.includes('wa.me') ? 'chat' : undefined}
                      />
                    )}
                    {hero.secondaryCtaLabel && hero.secondaryCtaUrl && (
                      <CtaAnchor
                        href={hero.secondaryCtaUrl}
                        label={hero.secondaryCtaLabel}
                        variant="secondary"
                      />
                    )}
                  </div>
                ) : null}
                {loading && (
                  <p className="text-xs text-outline" role="status">
                    Updating site details...
                  </p>
                )}
              </div>

              <div className="lg:col-span-6 relative">
                <div
                  aria-hidden="true"
                  data-gsap="hero-butterfly"
                  className="hidden sm:block absolute -top-7 -right-4 w-24 h-24 text-champagne pointer-events-none z-10 opacity-85"
                >
                  <svg
                    className="w-full h-full"
                    fill="none"
                    stroke="currentColor"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="1.25"
                    viewBox="0 0 120 120"
                  >
                    <path d="M60 62 C52 40, 22 20, 14 36 C8 48, 28 64, 58 66" />
                    <path d="M60 62 C68 40, 98 20, 106 36 C112 48, 92 64, 62 66" />
                    <path d="M58 68 C38 70, 24 88, 34 98 C44 106, 56 88, 59 72" />
                    <path d="M62 68 C82 70, 96 88, 86 98 C76 106, 64 88, 61 72" />
                    <path d="M60 44 L60 82" />
                    <path d="M60 44 C56 36, 50 32, 46 32" />
                    <path d="M60 44 C64 36, 70 32, 74 32" />
                  </svg>
                </div>

                <div
                  data-gsap="hero-frame"
                  className="relative rounded-xl overflow-hidden border border-sand bg-surface-container-lowest p-2.5"
                >
                  <div className="aspect-[4/3] sm:aspect-[5/4] lg:aspect-[4/5] rounded-lg overflow-hidden bg-surface-container-low flex items-center justify-center">
                    <img
                      src={hero.imageUrl || '/logo.jpg'}
                      alt={hero.imageUrl ? hero.imageCaption || hero.headline : 'Ann Pagar Ayu brand emblem'}
                      width={800}
                      height={1000}
                      fetchPriority="high"
                      className={
                        hero.imageUrl
                          ? 'w-full h-full object-cover'
                          : 'w-full h-full object-contain p-10'
                      }
                    />
                  </div>
                  {(hero.imageCaption || hero.imageSubcaption) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-3 pb-1 text-xs text-on-surface-variant">
                      <span className="font-medium tracking-wide">{hero.imageCaption}</span>
                      <span className="text-secondary font-medium">{hero.imageSubcaption}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Overview Section */}
        <section id="overview" className="py-16 md:py-24 bg-surface-container border-b border-sand">
          <div className="max-w-7xl mx-auto px-5 sm:px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
              <div className="lg:col-span-5 space-y-4">
                {overview.eyebrow && (
                  <p
                    data-gsap="overview-reveal"
                    className="text-xs font-label font-semibold tracking-[0.16em] text-secondary uppercase"
                  >
                    {overview.eyebrow}
                  </p>
                )}
                <h2
                  data-gsap="overview-reveal"
                  className="text-3xl md:text-4xl font-headline font-bold tracking-tight text-inverse-surface"
                >
                  {overview.heading}
                </h2>
                {overview.imageUrl && (
                  <div data-gsap="overview-reveal" className="pt-2">
                    <div className="aspect-[4/3] rounded-xl overflow-hidden border border-sand bg-surface-container-lowest p-1.5">
                      <img
                        src={overview.imageUrl}
                        alt={overview.heading}
                        width={640}
                        height={480}
                        className="w-full h-full object-cover rounded-lg"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="lg:col-span-7 space-y-6">
                {overview.description && (
                  <p
                    data-gsap="overview-reveal"
                    className="text-base md:text-lg text-on-surface-variant leading-relaxed"
                  >
                    {overview.description}
                  </p>
                )}

                {overview.highlights.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2">
                    {overview.highlights.map((item) => (
                      <div
                        key={item.id}
                        data-gsap="overview-card"
                        className="p-5 rounded-xl bg-surface-container-low border border-sand space-y-2"
                      >
                        <span
                          aria-hidden="true"
                          className="material-symbols-outlined text-secondary text-2xl"
                        >
                          {item.icon || 'check_circle'}
                        </span>
                        <h3 className="font-headline font-bold text-base text-inverse-surface">
                          {item.title}
                        </h3>
                        {item.description && (
                          <p className="text-sm text-on-surface-variant leading-relaxed">
                            {item.description}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {overview.stats.length > 0 && (
              <div className="mt-14 pt-10 border-t border-sand grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-6 divide-y sm:divide-y-0 sm:divide-x divide-sand">
                {overview.stats.map((stat, idx) => (
                  <div
                    key={stat.id}
                    data-gsap="overview-stat"
                    className={idx === 0 ? 'pt-0 sm:pr-6' : 'pt-4 sm:pt-0 sm:px-6'}
                  >
                    <div className="text-3xl md:text-4xl font-headline font-extrabold text-inverse-surface tabular-nums">
                      {stat.value}
                    </div>
                    <div className="mt-2 text-xs font-label font-medium tracking-[0.14em] text-on-surface-variant uppercase">
                      {stat.label}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Portfolio Section */}
        <section id="portfolio" className="py-16 md:py-24 bg-surface-container-low border-b border-sand">
          <div className="max-w-7xl mx-auto px-5 sm:px-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
              <div className="space-y-3 max-w-2xl">
                {portfolio.eyebrow && (
                  <p className="text-xs font-label font-semibold tracking-[0.16em] text-secondary uppercase">
                    {portfolio.eyebrow}
                  </p>
                )}
                <h2 className="text-3xl md:text-4xl font-headline font-bold tracking-tight text-inverse-surface">
                  {portfolio.heading}
                </h2>
                {portfolio.description && (
                  <p className="text-sm sm:text-base text-on-surface-variant leading-relaxed">
                    {portfolio.description}
                  </p>
                )}
              </div>

              {portfolio.items.length > 0 && (
                <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter portfolio by event type">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={portfolioFilter === 'all'}
                    onClick={() => setPortfolioFilter('all')}
                    className={`min-h-[40px] px-4 rounded-full text-xs font-semibold border transition-colors ${
                      portfolioFilter === 'all'
                        ? 'bg-inverse-surface text-inverse-primary border-inverse-surface'
                        : 'bg-surface-container-lowest text-on-surface border-sand hover:border-secondary'
                    }`}
                  >
                    All ({portfolio.items.length})
                  </button>
                  {EVENT_TYPES.map((eventType) => {
                    const count = portfolio.items.filter((i) => i.eventType === eventType).length;
                    if (count === 0) return null;
                    return (
                      <button
                        key={eventType}
                        type="button"
                        role="tab"
                        aria-selected={portfolioFilter === eventType}
                        onClick={() => setPortfolioFilter(eventType)}
                        className={`min-h-[40px] px-4 rounded-full text-xs font-semibold border transition-colors ${
                          portfolioFilter === eventType
                            ? 'bg-inverse-surface text-inverse-primary border-inverse-surface'
                            : 'bg-surface-container-lowest text-on-surface border-sand hover:border-secondary'
                        }`}
                      >
                        {EVENT_TYPE_LABELS[eventType]} ({count})
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {portfolio.items.length === 0 ? (
              <div className="rounded-xl border border-dashed border-sand bg-surface-container p-10 text-center">
                <span aria-hidden="true" className="material-symbols-outlined text-3xl text-secondary">
                  photo_library
                </span>
                <p className="mt-3 text-sm font-semibold text-inverse-surface">
                  Portfolio gallery coming soon
                </p>
                <p className="mt-1 text-xs text-on-surface-variant max-w-md mx-auto">
                  Event photographs are curated directly from the Admin Landing CMS. Contact our team to request recent wedding and engagement documentation.
                </p>
              </div>
            ) : filteredPortfolio.length === 0 ? (
              <div className="rounded-xl border border-sand bg-surface-container p-8 text-center text-sm text-on-surface-variant">
                No portfolio photos match this event category.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                {filteredPortfolio.map((item, idx) => {
                  const colSpan =
                    filteredPortfolio.length === 1
                      ? 'md:col-span-12'
                      : idx % 4 === 0 || idx % 4 === 3
                        ? 'md:col-span-7'
                        : 'md:col-span-5';
                  return (
                    <article
                      key={item.id}
                      data-gsap="portfolio-card"
                      className={`${colSpan} group rounded-xl overflow-hidden bg-surface-container-lowest border border-sand flex flex-col`}
                    >
                      <button
                        type="button"
                        onClick={() => setLightboxItem(item)}
                        aria-label={`View larger photo for ${item.title}`}
                        className="aspect-[16/10] w-full overflow-hidden bg-surface-container-high block text-left"
                      >
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          width={800}
                          height={500}
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                        />
                      </button>
                      <div className="p-5 sm:p-6 flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <h3 className="font-headline font-bold text-base sm:text-lg text-inverse-surface">
                            {item.title}
                          </h3>
                          {item.caption && (
                            <p className="text-sm text-on-surface-variant mt-1 leading-relaxed">
                              {item.caption}
                            </p>
                          )}
                        </div>
                        <span className="shrink-0 px-3 py-1 rounded-full bg-secondary-container text-on-secondary-container text-xs font-semibold">
                          {EVENT_TYPE_LABELS[item.eventType]}
                        </span>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Pricelist Section */}
        <section id="pricelist" className="py-16 md:py-24 bg-surface-container border-b border-sand">
          <div className="max-w-7xl mx-auto px-5 sm:px-6">
            <div className="max-w-2xl space-y-3 mb-12">
              {pricelist.eyebrow && (
                <p className="text-xs font-label font-semibold tracking-[0.16em] text-secondary uppercase">
                  {pricelist.eyebrow}
                </p>
              )}
              <h2 className="text-3xl md:text-4xl font-headline font-bold tracking-tight text-inverse-surface">
                {pricelist.heading}
              </h2>
              {pricelist.description && (
                <p className="text-base text-on-surface-variant leading-relaxed">
                  {pricelist.description}
                </p>
              )}
            </div>

            {pricelist.packages.length === 0 ? (
              <div className="rounded-xl border border-dashed border-sand bg-surface-container-low p-10 text-center text-sm text-on-surface-variant">
                Packages are currently being updated. Reach out via the contact details below for a custom quotation.
              </div>
            ) : (
              <div className={`grid grid-cols-1 ${packageGridCols} gap-6 lg:gap-8 items-stretch`}>
                {pricelist.packages.map((pkg) => {
                  const pkgMessage = `Hello Ann Pagar Ayu, I would like to inquire about the ${pkg.name} package (${formatIDR(pkg.price)}).`;
                  const pkgWaHref = buildWhatsAppHref(contact.whatsapp, pkgMessage);
                  const ctaHref = pkgWaHref ?? '#contact';
                  const isExternal = isExternalUrl(ctaHref);

                  return (
                    <div
                      key={pkg.id}
                      data-gsap="pricelist-card"
                      className={`rounded-xl p-6 sm:p-8 flex flex-col justify-between ${
                        pkg.highlighted
                          ? 'bg-surface-container-low border-2 border-secondary'
                          : 'bg-surface-container-lowest border border-sand'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 min-h-[24px]">
                          <span className="text-xs font-label font-semibold tracking-[0.14em] text-secondary uppercase">
                            {pkg.tagline || (pkg.eventType === 'all' ? 'All Events' : EVENT_TYPE_LABELS[pkg.eventType])}
                          </span>
                          {pkg.badgeText && (
                            <span className="px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container text-[11px] font-semibold">
                              {pkg.badgeText}
                            </span>
                          )}
                        </div>
                        <h3 className="mt-2 text-2xl font-headline font-bold text-inverse-surface">
                          {pkg.name}
                        </h3>
                        <div className="mt-4 pb-6 border-b border-sand">
                          <span className="text-3xl font-headline font-extrabold text-inverse-surface tabular-nums">
                            {formatIDR(pkg.price)}
                          </span>
                        </div>
                        {pkg.inclusions.length > 0 && (
                          <ul className="mt-6 space-y-3 text-sm text-on-surface-variant">
                            {pkg.inclusions.map((inc, idx) => (
                              <li key={`${pkg.id}-inc-${idx}`} className="flex items-start gap-2.5">
                                <span
                                  aria-hidden="true"
                                  className="material-symbols-outlined text-secondary text-[18px] mt-0.5 shrink-0"
                                >
                                  check
                                </span>
                                <span>{inc}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <div className="mt-8 pt-6 border-t border-sand">
                        <a
                          href={ctaHref}
                          target={isExternal ? '_blank' : undefined}
                          rel={isExternal ? 'noopener noreferrer' : undefined}
                          className={`w-full inline-flex items-center justify-center min-h-[46px] px-5 rounded-lg text-sm font-semibold transition-colors ${
                            pkg.highlighted
                              ? 'bg-inverse-surface text-inverse-primary hover:bg-on-surface'
                              : 'border border-sand text-inverse-surface hover:border-secondary hover:bg-surface-container-high'
                          }`}
                        >
                          {pkg.ctaLabel || 'Inquire Package'}
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>

        {/* Contact Info Section */}
        <section id="contact" className="py-16 md:py-24 bg-surface-container-low">
          <div className="max-w-7xl mx-auto px-5 sm:px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
              <div className="lg:col-span-5 space-y-4">
                {contact.eyebrow && (
                  <p className="text-xs font-label font-semibold tracking-[0.16em] text-secondary uppercase">
                    {contact.eyebrow}
                  </p>
                )}
                <h2 className="text-3xl md:text-4xl font-headline font-bold tracking-tight text-inverse-surface">
                  {contact.heading}
                </h2>
                {contact.description && (
                  <p className="text-base text-on-surface-variant leading-relaxed">
                    {contact.description}
                  </p>
                )}
              </div>

              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-5">
                {whatsappHref && (
                  <a
                    data-gsap="contact-card"
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-5 sm:p-6 rounded-xl bg-surface-container-lowest border border-sand hover:border-secondary transition-colors flex items-start gap-4"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-secondary text-2xl">
                      chat
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-label font-semibold tracking-[0.12em] text-on-surface-variant uppercase">
                        WhatsApp
                      </div>
                      <div className="mt-1 font-headline font-bold text-base text-inverse-surface tabular-nums break-words">
                        {contact.whatsapp}
                      </div>
                    </div>
                  </a>
                )}

                {phoneDigits && (
                  <a
                    data-gsap="contact-card"
                    href={`tel:${phoneDigits}`}
                    className="p-5 sm:p-6 rounded-xl bg-surface-container-lowest border border-sand hover:border-secondary transition-colors flex items-start gap-4"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-secondary text-2xl">
                      call
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-label font-semibold tracking-[0.12em] text-on-surface-variant uppercase">
                        Phone
                      </div>
                      <div className="mt-1 font-headline font-bold text-base text-inverse-surface tabular-nums break-words">
                        {contact.phone}
                      </div>
                    </div>
                  </a>
                )}

                {instagramHref && (contact.instagramHandle || contact.instagramUrl) && (
                  <a
                    data-gsap="contact-card"
                    href={instagramHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-5 sm:p-6 rounded-xl bg-surface-container-lowest border border-sand hover:border-secondary transition-colors flex items-start gap-4"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-secondary text-2xl">
                      photo_camera
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-label font-semibold tracking-[0.12em] text-on-surface-variant uppercase">
                        Instagram
                      </div>
                      <div className="mt-1 font-headline font-bold text-base text-inverse-surface break-words">
                        {contact.instagramHandle || contact.instagramUrl}
                      </div>
                    </div>
                  </a>
                )}

                {contact.email && (
                  <a
                    data-gsap="contact-card"
                    href={`mailto:${contact.email}`}
                    className="p-5 sm:p-6 rounded-xl bg-surface-container-lowest border border-sand hover:border-secondary transition-colors flex items-start gap-4"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-secondary text-2xl">
                      mail
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-label font-semibold tracking-[0.12em] text-on-surface-variant uppercase">
                        Email
                      </div>
                      <div className="mt-1 font-headline font-bold text-base text-inverse-surface break-all">
                        {contact.email}
                      </div>
                    </div>
                  </a>
                )}

                {contact.serviceArea && (
                  <div
                    data-gsap="contact-card"
                    className="p-5 sm:p-6 rounded-xl bg-surface-container-lowest border border-sand flex items-start gap-4"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-secondary text-2xl">
                      location_on
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-label font-semibold tracking-[0.12em] text-on-surface-variant uppercase">
                        Service Area
                      </div>
                      <div className="mt-1 font-headline font-bold text-base text-inverse-surface">
                        {contact.serviceArea}
                      </div>
                    </div>
                  </div>
                )}

                {contact.address && (
                  <div
                    data-gsap="contact-card"
                    className="p-5 sm:p-6 rounded-xl bg-surface-container-lowest border border-sand flex items-start gap-4"
                  >
                    <span aria-hidden="true" className="material-symbols-outlined text-secondary text-2xl">
                      home_work
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-label font-semibold tracking-[0.12em] text-on-surface-variant uppercase">
                        Office Address
                      </div>
                      <div className="mt-1 text-sm font-semibold text-inverse-surface leading-relaxed">
                        {contact.address}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="w-full bg-surface-container border-t border-sand">
        <div className="max-w-7xl mx-auto px-5 sm:px-6 py-10 flex flex-col md:flex-row justify-between items-center gap-6">
          <div className="flex flex-col items-center md:items-start text-center md:text-left">
            <span className="text-lg font-headline font-extrabold tracking-tight text-inverse-surface">
              Ann Pagar Ayu
            </span>
            <span className="text-xs text-on-surface-variant mt-1">
              {`© ${copyrightYear} ${contact.footerCopyright || 'Ann Pagar Ayu. All rights reserved.'}`}
            </span>
          </div>

          <div className="flex flex-wrap justify-center items-center gap-x-6 gap-y-2 text-sm">
            {NAV_LINKS.map((link) => (
              <a
                key={`footer-${link.href}`}
                href={link.href}
                className="text-on-surface-variant hover:text-inverse-surface transition-colors min-h-[40px] inline-flex items-center"
              >
                {link.label}
              </a>
            ))}
          </div>
        </div>
      </footer>

      {/* Portfolio Lightbox */}
      {lightboxItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={lightboxItem.title}
          className="fixed inset-0 z-50 bg-inverse-surface/80 flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setLightboxItem(null);
          }}
        >
          <div
            ref={lightboxPanelRef}
            className="relative max-w-4xl w-full bg-surface-container-lowest rounded-xl border border-sand overflow-hidden shadow-2xl"
          >
            <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-sand bg-surface-container-low">
              <div className="min-w-0">
                <h3 className="font-headline font-bold text-base text-inverse-surface truncate">
                  {lightboxItem.title}
                </h3>
                {lightboxItem.caption && (
                  <p className="text-xs text-on-surface-variant truncate">{lightboxItem.caption}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLightboxItem(null)}
                aria-label="Close photo preview"
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-sand bg-surface-container-lowest text-inverse-surface hover:bg-surface-container-high shrink-0"
              >
                <span aria-hidden="true" className="material-symbols-outlined text-[20px]">
                  close
                </span>
              </button>
            </div>
            <div className="bg-surface-container flex items-center justify-center max-h-[75vh] overflow-hidden">
              <img
                src={lightboxItem.imageUrl}
                alt={lightboxItem.title}
                className="max-h-[75vh] w-auto max-w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
