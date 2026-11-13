import type { RefObject } from 'react';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';
import { useMotion } from './motion';

gsap.registerPlugin(ScrollTrigger, useGSAP);

export function useLearningSceneMotion(scope: RefObject<HTMLElement | null>) {
  const { reduced } = useMotion();
  useGSAP(
    () => {
      if (reduced || !scope.current) return;
      const root = scope.current;
      const photo = root.querySelector('.lp-scene-image');
      const cards = [...root.querySelectorAll<HTMLElement>('.lp-scene-card')];
      if (!photo || cards.length !== 3) return;
      const media = gsap.matchMedia();
      media.add('(min-width: 661px)', () => {
        gsap
          .timeline({
            scrollTrigger: { trigger: root, start: 'top 85%', end: 'bottom 15%', scrub: 0.5 },
          })
          .fromTo(
            photo,
            { scale: 0.8, opacity: 0.65 },
            { scale: 1, opacity: 1, ease: 'none', duration: 0.45 },
          )
          .to(photo, { opacity: 0.2, ease: 'none', duration: 0.3 }, 0.7);
      });
      cards.slice(0, -1).forEach((card, index) => {
        const next = cards[index + 1];
        if (!next) return;
        gsap.to(card, {
          scale: 0.96,
          y: -12,
          ease: 'none',
          scrollTrigger: { trigger: next, start: 'top 70%', end: 'top 24%', scrub: 0.35 },
        });
      });
      return () => media.revert();
    },
    { scope, dependencies: [reduced], revertOnUpdate: true },
  );
}
