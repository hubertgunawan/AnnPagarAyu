import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

export { gsap, ScrollTrigger };

export const EASE_EDITORIAL = 'power3.out';
export const EASE_GENTLE = 'power2.out';

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function animateSvgStrokeDraw(
  paths: ArrayLike<SVGGeometryElement>,
  options: { duration?: number; stagger?: number; delay?: number } = {}
): gsap.core.Timeline | null {
  if (prefersReducedMotion() || paths.length === 0) {
    return null;
  }

  const list = Array.from(paths).filter(
    (node) => typeof node.getTotalLength === 'function'
  );
  if (list.length === 0) {
    return null;
  }

  const duration = options.duration ?? 0.9;
  const stagger = options.stagger ?? 0.08;
  const delay = options.delay ?? 0.1;

  for (const path of list) {
    const length = path.getTotalLength();
    gsap.set(path, {
      strokeDasharray: length,
      strokeDashoffset: length,
    });
  }

  const tl = gsap.timeline({ delay });
  tl.to(list, {
    strokeDashoffset: 0,
    duration,
    stagger,
    ease: 'power2.inOut',
    clearProps: 'strokeDasharray,strokeDashoffset',
  });

  return tl;
}
