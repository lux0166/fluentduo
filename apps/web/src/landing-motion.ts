import { useEffect } from 'react';
import type { RefObject } from 'react';
import { isKeyboardInteraction, isMotionReduced, subscribeMotion } from './motion';

export function useLandingMotion(ref: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const root = ref.current;
    if (!root || !('IntersectionObserver' in window) || !Element.prototype.animate) return;

    const styles = getComputedStyle(root);
    const easing = styles.getPropertyValue('--fd-ease-out').trim();
    const panelDuration = styles.getPropertyValue('--fd-duration-panel').trim();
    const correctionDuration =
      Number.parseFloat(panelDuration) * (panelDuration.endsWith('ms') ? 1 : 1000);
    const running = new Set<Animation>();
    let mounted = true;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!mounted) return;
        for (const { target, intersectionRatio } of entries) {
          if (intersectionRatio < 0.5) continue;
          observer.unobserve(target);
          if (isMotionReduced() || isKeyboardInteraction()) continue;

          const correction = target.getAttribute('data-journey-cue') === 'correction';
          const animation = target.animate(
            [{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0)' }],
            { duration: correction ? correctionDuration : 600, easing },
          );
          running.add(animation);
          animation.onfinish = () => running.delete(animation);
        }
      },
      { threshold: 0.5 },
    );

    // The decorations are visible in CSS, including when motion is disabled.
    root.querySelectorAll('[data-journey-cue]').forEach((element) => observer.observe(element));

    function cancel() {
      running.forEach((animation) => animation.cancel());
      running.clear();
    }

    const unsubscribe = subscribeMotion(() => {
      if (isMotionReduced()) cancel();
    });
    return () => {
      mounted = false;
      observer.disconnect();
      unsubscribe();
      cancel();
    };
  }, [ref]);
}
