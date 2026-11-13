import { useEffect } from 'react';
import type { RefObject } from 'react';
import { isMotionReduced, subscribeMotion } from './motion';

// Effect Atlas reference: scroll-story's one-time entrance and mount/destroy contract.
// This implementation keeps React's original text/DOM and uses native WAAPI only.
export function useLandingMotion(ref: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const root = ref.current;
    if (!root || !('IntersectionObserver' in window)) return;
    const seen = new WeakSet<Element>();
    const running = new Map<Element, Animation>();
    let observer: IntersectionObserver | undefined;
    let generation = 0;
    function cancel() {
      generation++;
      observer?.disconnect();
      running.forEach((animation) => animation.cancel());
      running.clear();
    }
    function observe() {
      cancel();
      if (isMotionReduced() || !root) return;
      const mountedGeneration = generation;
      observer = new IntersectionObserver(
        (entries) => {
          // A queued observer callback can arrive after navigation or cancellation.
          if (mountedGeneration !== generation || !root.isConnected || isMotionReduced()) return;
          let order = 0;
          for (const entry of entries) {
            if (!entry.isIntersecting || seen.has(entry.target)) continue;
            seen.add(entry.target);
            observer?.unobserve(entry.target);
            // Content remains visible without JavaScript, observers, or motion.
            if (entry.target.contains(document.activeElement)) continue;
            const animation = entry.target.animate(
              [
                { opacity: 0, transform: 'translateY(18px)' },
                { opacity: 1, transform: 'translateY(0)' },
              ],
              {
                duration: 420,
                delay: Math.min(order++ * 55, 110),
                easing: getComputedStyle(root).getPropertyValue('--fd-ease-out').trim(),
                fill: 'backwards',
              },
            );
            running.set(entry.target, animation);
            animation.onfinish = () => running.delete(entry.target);
          }
        },
        { threshold: 0, rootMargin: '0px 0px -7% 0px' },
      );
      root.querySelectorAll('[data-reveal]').forEach((element) => {
        if (!seen.has(element)) observer?.observe(element);
      });
    }
    function revealFocused(event: FocusEvent) {
      if (!(event.target instanceof Element)) return;
      const host = event.target.closest('[data-reveal]');
      if (!host) return;
      seen.add(host);
      observer?.unobserve(host);
      running.get(host)?.cancel();
      running.delete(host);
    }
    observe();
    const unsubscribe = subscribeMotion(observe);
    root.addEventListener('focusin', revealFocused);
    return () => {
      cancel();
      unsubscribe();
      root.removeEventListener('focusin', revealFocused);
    };
  }, [ref]);
}
