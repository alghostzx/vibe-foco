import { expect, test, type Page } from '@playwright/test';

async function assertTvFitsViewport(
  page: Page,
  label: string,
  mustBeInsideTestIds: string[] = [],
) {
  const metrics = await page.evaluate((testIds) => {
    const doc = document.documentElement;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const clipped: Array<{ id: string; top: number; bottom: number; left: number; right: number }> = [];

    for (const id of testIds) {
      const el = document.querySelector(`[data-testid="${id}"]`);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.top < -1 || r.bottom > vh + 1 || r.left < -1 || r.right > vw + 1) {
        clipped.push({
          id,
          top: Math.round(r.top),
          bottom: Math.round(r.bottom),
          left: Math.round(r.left),
          right: Math.round(r.right),
        });
      }
    }

    return {
      vw,
      vh,
      scrollWidth: doc.scrollWidth,
      scrollHeight: doc.scrollHeight,
      clipped,
    };
  }, mustBeInsideTestIds);

  expect(
    metrics.scrollHeight,
    `[${label} @ ${metrics.vw}x${metrics.vh}] vertical overflow (${metrics.scrollHeight} > ${metrics.vh})`,
  ).toBeLessThanOrEqual(metrics.vh + 1);
  expect(
    metrics.scrollWidth,
    `[${label} @ ${metrics.vw}x${metrics.vh}] horizontal overflow (${metrics.scrollWidth} > ${metrics.vw})`,
  ).toBeLessThanOrEqual(metrics.vw + 1);
  expect(
    metrics.clipped,
    `[${label} @ ${metrics.vw}x${metrics.vh}] clipped elements: ${JSON.stringify(metrics.clipped)}`,
  ).toEqual([]);
}

async function assertAcrossTvResolutions(
  page: Page,
  label: string,
  mustBeInsideTestIds: string[] = [],
) {
  for (const vp of [
    { width: 1280, height: 720 },
    { width: 1920, height: 1080 },
  ]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(120);
    await assertTvFitsViewport(page, label, mustBeInsideTestIds);
  }
  await page.setViewportSize({ width: 1280, height: 720 });
}

test.describe('Vibe-Foco TV Zero-Scroll & Zero-Clipping Audit (Few & Many Words)', () => {
  test('never clips or scrolls on ANY TV screen across 720p & 1080p with few words, many words (32+ total), long house rules, and many awards', async ({
    browser,
  }) => {
    test.setTimeout(180_000);

    const tvCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const hostCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pBCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });

    const tv = await tvCtx.newPage();
    const host = await hostCtx.newPage();
    const pB = await pBCtx.newPage();

    try {
      // 1. LOBBY with long 4-line house rules (360+ chars) and round_wins mode
      await tv.goto('/');
      await tv.getByTestId('btn-start-tv').click();
      await expect(tv.getByTestId('tv-room-code')).toBeVisible();
      const roomCode = (await tv.getByTestId('tv-room-code').textContent())!.trim();

      await host.goto(`/join/${roomCode}`);
      await host.getByTestId('icon-opt-fox').click();
      await host.getByTestId('wizard-next-1').click();
      await host.getByTestId('wizard-player-name-0').fill('Alice');
      await host.getByTestId('wizard-next-2').click();
      await host.getByTestId('wizard-pick-team-A').click();
      await host.getByTestId('btn-host-tour-skip').click();

      await pB.goto(`/join/${roomCode}`);
      await pB.getByTestId('icon-opt-robot').click();
      await pB.getByTestId('wizard-next-1').click();
      await pB.getByTestId('wizard-player-name-0').fill('Bruno');
      await pB.getByTestId('wizard-next-2').click();
      await pB.getByTestId('wizard-pick-team-B').click();

      await host.getByTestId('host-tab-options').click();
      await host.locator('input[type="range"]').fill('30');
      await host.getByTestId('btn-scoring-mode-round_wins').click();
      await host.getByTestId('input-house-rules').fill(
        'Só valem substantivos concretos e visíveis na cena: cores e palavras abstratas estão proibidas.\n' +
          'Não valem verbos nem adjetivos.\n' +
          'Palavras compostas só valem se forem reais e consagradas na língua portuguesa.\n' +
          'O que conta é a palavra escrita, não o conceito.',
      );
      await host.getByTestId('btn-save-house-rules').click();
      await expect(tv.getByTestId('tv-lobby-house-rules')).toContainText('substantivos concretos');

      await assertAcrossTvResolutions(tv, 'LOBBY (long rules)', [
        'tv-room-code',
        'tv-lobby-house-rules',
      ]);

      // === ROUND 1: FEW WORDS (2 words per team) ===
      await host.getByTestId('btn-host-start-match').click();
      await expect(tv.getByTestId('tv-prep-letter')).toBeVisible();
      await assertAcrossTvResolutions(tv, 'ROUND_PREP (R1)', ['tv-prep-letter']);

      await host.getByRole('button', { name: /Escolher Letra/i }).click();
      await host.getByTestId('pick-letter-A').click();
      await host.getByTestId('btn-start-countdown').click();

      await expect(tv.getByTestId('tv-round-image')).toBeVisible();
      await assertAcrossTvResolutions(tv, 'PLAYING (R1)', ['tv-active-letter', 'tv-timer']);

      // Submit 2 words per team (1 shared + 1 unique each)
      for (const w of ['água', 'abacaxi']) {
        await host.getByTestId('input-round-word').fill(w);
        await host.getByTestId('btn-submit-word').click();
      }
      for (const w of ['agua', 'anel']) {
        await pB.getByTestId('input-round-word').fill(w);
        await pB.getByTestId('btn-submit-word').click();
      }

      // Check PAUSED fit
      await host.getByTestId('btn-host-pause').click();
      await expect(tv.getByTestId('tv-paused-overlay')).toBeVisible();
      await assertAcrossTvResolutions(tv, 'PAUSED (R1)', ['tv-paused-overlay']);
      await host.getByTestId('btn-host-resume').click();

      // Wait for REVIEW (few words)
      await expect(host.getByTestId('mobile-review-host')).toBeVisible({ timeout: 45_000 });
      await assertAcrossTvResolutions(tv, 'REVIEW (few words)', ['tv-review-current-word']);

      await host.getByTestId('btn-review-approve').click();
      await host.getByTestId('btn-review-approve').click();
      await expect(host.getByTestId('btn-start-scoring')).toBeVisible();
      await assertAcrossTvResolutions(tv, 'FINAL_TOUCHES (few words)');

      // SCORING (few words)
      await host.getByTestId('btn-start-scoring').click();
      await expect(tv.getByTestId('tv-scoring-screen')).toBeVisible();
      await assertAcrossTvResolutions(tv, 'SCORING (few words)', ['tv-scoring-footer']);

      // INTER_ROUND (few words)
      await expect(host.getByTestId('btn-finish-scoring')).toBeVisible();
      await host.getByTestId('btn-finish-scoring').click();
      await expect(tv.getByTestId('tv-inter-round')).toBeVisible();
      await assertAcrossTvResolutions(tv, 'INTER_ROUND (few words)', ['tv-inter-round-footer']);

      // === ROUND 2: MANY WORDS (18 words per team = 36 total + 3 clashes + long words + emotes!) ===
      await host.getByTestId('btn-next-round').click();
      await expect(tv.getByTestId('tv-prep-letter')).toBeVisible();
      await host.getByRole('button', { name: /Escolher Letra/i }).click();
      await host.getByTestId('pick-letter-C').click();
      await host.getByTestId('btn-start-countdown').click();
      await expect(tv.getByTestId('tv-round-image')).toBeVisible();

      const wordsA = [
        'casa',
        'copo',
        'cadeira',
        'cachorro',
        'camisa',
        'caneta',
        'caderno',
        'chaveiro',
        'chapeu',
        'chaleira',
        'caminhao',
        'carruagem',
        'candeeiro',
        'castelo',
        'cortina',
        'colherinha',
        'computador',
        'contraparalelepipedo',
      ];
      const wordsB = [
        'casa',
        'copo',
        'cadeira',
        'cavalo',
        'coruja',
        'cesta',
        'cinto',
        'coroa',
        'colar',
        'cobertor',
        'candelabro',
        'campainha',
        'carimbo',
        'casaco',
        'caldeirao',
        'catavento',
        'caravela',
        'cinematograficamente',
      ];

      // Submit in paced batches respecting wordLimiter (6 per 1.5s) in parallel across Host and Player B
      await Promise.all([
        (async () => {
          for (let i = 0; i < wordsA.length; i++) {
            await host.getByTestId('input-round-word').fill(wordsA[i]!);
            await host.getByTestId('btn-submit-word').click();
            if ((i + 1) % 5 === 0) await host.waitForTimeout(1600);
          }
        })(),
        (async () => {
          for (let i = 0; i < wordsB.length; i++) {
            await pB.getByTestId('input-round-word').fill(wordsB[i]!);
            await pB.getByTestId('btn-submit-word').click();
            if ((i + 1) % 5 === 0) await pB.waitForTimeout(1600);
          }
        })(),
      ]);

      // Wait for REVIEW (many words)
      await expect(host.getByTestId('mobile-review-host')).toBeVisible({ timeout: 45_000 });
      await assertAcrossTvResolutions(tv, 'REVIEW (36 words)', ['tv-review-current-word']);

      // Fire a couple of emotes to generate reaction awards too, and approve/block through all remaining pending words
      await pB.getByTestId('btn-emote-fire').click();
      while (await host.getByTestId('btn-review-approve').isVisible()) {
        await host.getByTestId('btn-review-approve').click();
        await host.waitForTimeout(30);
      }

      await expect(host.getByTestId('btn-start-scoring')).toBeVisible({ timeout: 15_000 });
      await assertAcrossTvResolutions(tv, 'FINAL_TOUCHES (36 words)');

      // SCORING (36 words: 3 clashes + 15 unique per team!)
      await host.getByTestId('btn-start-scoring').click();
      await expect(tv.getByTestId('tv-scoring-screen')).toBeVisible();
      // Wait for clashes to finish so unique word cards render in full
      await expect(tv.getByTestId('tv-scoring-round-win-banner')).toBeVisible({ timeout: 25_000 });
      await assertAcrossTvResolutions(tv, 'SCORING (36 words revealed)', [
        'tv-scoring-round-win-banner',
        'tv-scoring-footer',
      ]);

      // INTER_ROUND (many awards + round_wins mode — exact scenario from user bug screenshot!)
      await host.getByTestId('btn-finish-scoring').click();
      await expect(tv.getByTestId('tv-inter-round')).toBeVisible();
      await assertAcrossTvResolutions(tv, 'INTER_ROUND (many awards)', [
        'tv-inter-round-awards',
        'tv-inter-round-footer',
      ]);

      // GAME_OVER (all match MVPs + awards!)
      await host.getByTestId('btn-end-match').click();
      await expect(tv.getByTestId('tv-game-over')).toBeVisible();
      await assertAcrossTvResolutions(tv, 'GAME_OVER (many awards)', [
        'tv-game-over-awards',
        'tv-game-over-footer',
      ]);
    } finally {
      await Promise.all([tvCtx.close(), hostCtx.close(), pBCtx.close()]);
    }
  });
});
