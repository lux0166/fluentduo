import { expect, test } from '@playwright/test';

test('landing cues play once, cancel on reduced motion, and leave copy static', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.setViewportSize({ width: 1440, height: 960 });
  const cues: string[] = [];
  await page.exposeFunction('recordLandingCue', (cue: string) => {
    cues.push(cue);
  });
  await page.addInitScript(() => {
    const original = Element.prototype.animate;
    Element.prototype.animate = function (keyframes, options) {
      const animation = original.call(this, keyframes, options);
      const cue = this.getAttribute('data-journey-cue');
      if (cue && 'recordLandingCue' in window && typeof window.recordLandingCue === 'function') {
        animation.updatePlaybackRate(0.25);
        void window.recordLandingCue(cue + ':' + animation.effect?.getTiming().duration);
      }
      return animation;
    };
  });
  await page.goto('/');
  await expect.poll(() => cues).toEqual(['correction:220']);
  const context = page.locator('[data-journey-cue="context"]');
  const progress = page.locator('[data-journey-cue="progress"]');
  await context.scrollIntoViewIfNeeded();
  await expect.poll(() => cues).toEqual(['correction:220', 'context:600']);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
  await expect.poll(() => context.evaluate((element) => element.getAnimations().length)).toBe(0);
  await progress.scrollIntoViewIfNeeded();
  await expect(progress).toBeInViewport({ ratio: 0.5 });
  const tagline = page.locator('.interlude-statement');
  await expect(tagline).toHaveCSS('color', 'rgb(13, 28, 77)');
  await expect(tagline.locator('.tagline-line')).toHaveCount(2);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  expect(cues).toEqual(['correction:220', 'context:600']);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'full');
  await context.scrollIntoViewIfNeeded();
  await expect(context).toBeInViewport({ ratio: 0.5 });
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      ),
  );
  expect(cues).toEqual(['correction:220', 'context:600']);
});

test('keyboard switches lesson and disclosure states without transitional motion', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('/#buoi-hoc');
  const live = page.getByRole('tab', { name: 'Trong buổi' });
  await live.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: 'Sau buổi' })).toBeFocused();
  await expect(page.getByRole('tabpanel')).toContainText('Lưu nhận xét, từ vựng và bài tập.');

  const disclosure = page.locator('.skills summary');
  await disclosure.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.skills')).toHaveAttribute('open', '');
  expect(
    await disclosure
      .locator('.disclosure-icon')
      .evaluate((icon) => getComputedStyle(icon, '::after').transitionDuration),
  ).toBe('0s');
});
