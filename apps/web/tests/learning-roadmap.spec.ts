import { resolve } from 'node:path';
import { expect, test } from '@playwright/test';

test('the roadmap explains all six milestones and the reassessment loop without writing data', async ({
  page,
}) => {
  const errors: string[] = [];
  const writes: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => {
    if (!['GET', 'HEAD'].includes(request.method())) writes.push(request.url());
  });
  await page.goto('/#lo-trinh');
  const roadmap = page.locator('#lo-trinh');
  const titles = [
    'Đánh giá trình độ trước khi học',
    'Nói rõ mục tiêu và thời gian học',
    'Nhận lộ trình từ giáo viên',
    'Đặt lịch và học 1–1',
    'Làm bài và nhận góp ý',
    'Điều chỉnh sau khi đánh giá',
  ];
  for (const [index, title] of titles.entries()) {
    await roadmap.locator(`[data-node="${index}"]`).click();
    await expect(roadmap.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(roadmap.locator('[data-node][aria-pressed="true"]')).toHaveCount(1);
    await expect(roadmap.locator('.fd-detail-kicker')).toContainText(`Bước ${index + 1}`);
  }
  const practice = roadmap.getByRole('button', { name: 'Khi cần luyện thêm', exact: true });
  const passed = roadmap.getByRole('button', { name: 'Khi đã đạt mục tiêu', exact: true });
  await expect(practice).toHaveAttribute('aria-pressed', 'false');
  await expect(passed).toHaveAttribute('aria-pressed', 'false');
  await practice.click();
  await expect(roadmap.locator('.fd-loop')).toHaveClass(/is-on/);
  await expect(roadmap.locator('.fd-branch-message')).toContainText('Bạn luyện lại phần chưa vững');
  await roadmap.locator('[data-node="2"]').click();
  await expect(roadmap.locator('.fd-loop')).toHaveClass(/is-on/);
  await roadmap.locator('[data-node="5"]').click();
  await expect(practice).toHaveAttribute('aria-pressed', 'true');
  await passed.click();
  await expect(roadmap.locator('.fd-loop')).not.toHaveClass(/is-on/);
  await expect(roadmap.locator('.fd-branch-message')).toContainText('Bạn học nội dung tiếp theo');
  await roadmap.locator('[data-node="4"]').click();
  await expect(roadmap.locator('#fd-detail-title')).toHaveText(titles[4] ?? '');
  await roadmap.locator('[data-node="5"]').click();
  await expect(passed).toHaveAttribute('aria-pressed', 'true');
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test('roadmap controls support keyboard, normal page scrolling, and reduced motion', async ({
  page,
}) => {
  await page.goto('/#lo-trinh');
  const roadmap = page.locator('#lo-trinh');
  const first = roadmap.locator('[data-node="0"]');
  await first.focus();
  await page.keyboard.press('End');
  await expect(roadmap.locator('[data-node="5"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(roadmap.locator('[data-node="5"]')).toBeFocused();
  await page.keyboard.press('Home');
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(roadmap.locator('[data-node="1"]')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(first).toBeFocused();
  await roadmap.locator('.fd-map').hover({ position: { x: 100, y: 160 } });
  const before = await page.evaluate(() => scrollY);
  await page.mouse.wheel(0, 240);
  await expect
    .poll(() =>
      roadmap
        .locator('.fd-travel')
        .evaluate(
          (el) =>
            parseFloat((el as SVGPathElement).style.strokeDashoffset) <
            parseFloat((el as SVGPathElement).style.strokeDasharray),
        ),
    )
    .toBe(true);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(before);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const next = roadmap.locator('[data-node="3"]');
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(next).toHaveAttribute('aria-pressed', 'true');
  const motion = await next.locator('.fd-node-disc').evaluate((element) => ({
    duration: getComputedStyle(element).transitionDuration,
    outline: getComputedStyle(element.parentElement as HTMLElement).outlineStyle,
  }));
  expect(motion.duration).toBe('0s');
  expect(motion.outline).toBe('solid');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(next).toHaveAttribute('aria-pressed', 'true');
  await roadmap.getByRole('button', { name: 'Luyện thêm', exact: true }).click();
  await expect(roadmap.locator('.fd-branch-message')).toContainText('Bạn luyện lại phần chưa vững');
});

test('roadmap stays readable and its controls do not collide at the requested widths', async ({
  page,
}) => {
  await page.goto('/#lo-trinh');
  await page.evaluate(() => document.fonts.ready);
  const roadmap = page.locator('#lo-trinh');
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width >= 768 ? 1024 : 844 });
    await roadmap.locator('[data-node="2"]').click();
    await expect(roadmap.locator('[data-node="2"]')).toHaveAttribute('aria-pressed', 'true');
    const issues = await roadmap.evaluate((root) => {
      const controls = [...root.querySelectorAll('button, input')].map((element) => ({
        text: element.getAttribute('aria-label') ?? element.textContent,
        bounds: element.getBoundingClientRect(),
      }));
      const problems: string[] = [];
      for (const [index, control] of controls.entries()) {
        const box = control.bounds;
        if (box.width < 44 || box.height < 44) problems.push('Small target: ' + control.text);
        if (box.left < 0 || box.right > innerWidth) problems.push('Offscreen: ' + control.text);
        for (const other of controls.slice(index + 1)) {
          const b = other.bounds;
          if (
            Math.min(box.right, b.right) - Math.max(box.left, b.left) > 1 &&
            Math.min(box.bottom, b.bottom) - Math.max(box.top, b.top) > 1
          )
            problems.push('Overlapping controls: ' + control.text + ' / ' + other.text);
        }
      }
      if (document.documentElement.scrollWidth > document.documentElement.clientWidth)
        problems.push('Page overflows');
      return problems;
    });
    expect(issues, 'Roadmap layout at ' + width).toEqual([]);
    await expect
      .poll(() =>
        roadmap.locator('.fd-map').evaluate((map) => {
          const dot = map.querySelector<SVGCircleElement>('.fd-traveller');
          const node = map.querySelector<HTMLButtonElement>('[data-node="2"]');
          if (!dot || !node) return Infinity;
          return Math.hypot(
            dot.cx.baseVal.value - parseFloat(node.style.left),
            dot.cy.baseVal.value - parseFloat(node.style.top),
          );
        }),
      )
      .toBeLessThan(1);
    const shots = process.env.FLUENTDUO_WEB_SHOTS;
    if (shots) {
      await roadmap.screenshot({
        path: resolve(shots, `roadmap-${width}.png`),
        animations: 'disabled',
      });
      await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
      await roadmap.evaluate((root) =>
        scrollTo(0, root.getBoundingClientRect().top + scrollY - 90),
      );
      await page.screenshot({ path: resolve(shots, `roadmap-viewport-${width}.png`) });
    }
    await roadmap.locator('[data-node="5"]').click();
    await roadmap.getByRole('button', { name: 'Khi cần luyện thêm', exact: true }).click();
    await expect(roadmap.locator('.fd-loop')).toHaveClass(/is-on/);
    if (shots)
      await roadmap.screenshot({
        path: resolve(shots, `roadmap-branch-${width}.png`),
        animations: 'disabled',
      });
  }
});
