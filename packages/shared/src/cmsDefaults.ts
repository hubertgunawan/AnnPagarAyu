import type { CmsLandingContent } from './schemas.js';

export const DEFAULT_CMS_CONTENT: CmsLandingContent = {
  hero: {
    eyebrow: 'Indonesian Wedding Hospitality',
    headline: 'Graceful Presence for Your Unforgettable Day',
    subheadline:
      'Poised, attentive Indonesian bridesmaid (pagar ayu) hospitality curated for weddings, intimate engagements, and milestone celebrations. We welcome your guests with warmth, clear coordination, and calm precision.',
    ctaLabel: 'Book Consultation',
    ctaUrl: '#contact',
    secondaryCtaLabel: 'View Pricelist',
    secondaryCtaUrl: '#pricelist',
    imageUrl: null,
    imageCaption: 'Ann Pagar Ayu',
    imageSubcaption: 'Curated Event Hospitality',
  },
  overview: {
    eyebrow: 'The Experience',
    heading: 'Poised Hospitality from Arrival to Seating',
    description:
      'Ann Pagar Ayu brings together trained hostesses and structured reception operations. Our team guides every touchpoint of guest arrival, from warm greeting and digital QR check-in to thoughtful VIP escorting and organized table seating.',
    imageUrl: null,
    highlights: [
      {
        id: 'highlight-checkin',
        icon: 'qr_code_scanner',
        title: 'Digital QR Check-In',
        description:
          'Fast guest verification with instant queue numbering and live arrival tracking at the entrance.',
      },
      {
        id: 'highlight-seating',
        icon: 'chair_alt',
        title: 'Guided Seating Hospitality',
        description:
          'Attentive table escorting for family elders, VIP guests, and honored attendees with calm coordination.',
      },
    ],
    stats: [],
  },
  portfolio: {
    eyebrow: 'Selected Moments',
    heading: 'Portfolio',
    description:
      'A curated look at recent wedding, engagement, and milestone celebrations hosted by our pagar ayu team.',
    items: [],
  },
  pricelist: {
    eyebrow: 'Investment',
    heading: 'Curated Hospitality Packages',
    description:
      'Transparent pricing tailored to your celebration scale, with dedicated coordination from briefing to final guest departure.',
    packages: [
      {
        id: 'pkg-engagement',
        name: 'Engagement',
        tagline: 'Intimate',
        eventType: 'engagement',
        price: 2500000,
        inclusions: [
          '2 professional pagar ayu hostesses',
          'Up to 4 hours of event coverage',
          'Guestbook and seserahan reception',
          'Coordinated champagne-cream attire',
        ],
        highlighted: false,
        badgeText: '',
        ctaLabel: 'Inquire Package',
      },
      {
        id: 'pkg-signature-wedding',
        name: 'Signature Wedding',
        tagline: 'Most Requested',
        eventType: 'wedding',
        price: 6500000,
        inclusions: [
          '6 professional pagar ayu hostesses',
          'Full reception coverage (up to 6 hours)',
          'Digital QR check-in and seating escort',
          'Dedicated team leader and pre-event briefing',
          'Coordinated kebaya or modern gown styling',
        ],
        highlighted: true,
        badgeText: 'Signature',
        ctaLabel: 'Book Signature',
      },
      {
        id: 'pkg-royal-ballroom',
        name: 'Royal Ballroom',
        tagline: 'Grand Scale',
        eventType: 'wedding',
        price: 12000000,
        inclusions: [
          '12 professional pagar ayu hostesses',
          'Full-day akad and grand ballroom reception',
          'Multi-gate QR check-in and VIP protocol',
          '2 senior hospitality supervisors on-site',
          'Bespoke wardrobe and makeup coordination',
        ],
        highlighted: false,
        badgeText: '',
        ctaLabel: 'Inquire Package',
      },
    ],
  },
  contact: {
    eyebrow: 'Reservations',
    heading: 'Begin Your Consultation',
    description:
      'Share your event date, venue, and guest count. Our team will prepare a tailored hospitality plan for your celebration.',
    phone: '',
    whatsapp: '',
    instagramHandle: '',
    instagramUrl: '',
    email: '',
    serviceArea: 'Jakarta & Surrounding Areas',
    address: '',
    footerCopyright: 'Ann Pagar Ayu. All rights reserved.',
  },
};
