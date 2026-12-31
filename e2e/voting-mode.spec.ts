import { expect, test } from '@playwright/test';

test.describe('Vibe-Foco Collective Voting Mode E2E', () => {
  test('enforces 3-device rule, hides teammate words, runs anonymous voting with Where Is pins & live Host correction, and transitions to FINAL_TOUCHES and SCORING', async ({
    browser,
  }) => {
    const tvCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const hostCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pA2Ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pB1Ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });

    const tv = await tvCtx.newPage();
    const host = await hostCtx.newPage();
    const pA2 = await pA2Ctx.newPage();
    const pB1 = await pB1Ctx.newPage();

    try {
      // 1. TV creates a new room
      await tv.goto('/');
      await tv.getByTestId('btn-start-tv').click();
      const codeEl = tv.getByTestId('tv-room-code');
      await expect(codeEl).toBeVisible();
      const roomCode = (await codeEl.textContent())!.trim();

      // 2. Host (Team A) joins and skips lobby tour
      await host.goto(`/join/${roomCode}`);
      await host.getByTestId('icon-opt-fox').click();
      await host.getByTestId('wizard-next-1').click();
      await host.getByTestId('wizard-player-name-0').fill('Alice');
      await host.getByTestId('wizard-next-2').click();
      await host.getByTestId('wizard-pick-team-A').click();
      await host.getByTestId('btn-host-tour-skip').click();

      // 3. Player B1 joins (only 2 devices so far)
      await pB1.goto(`/join/${roomCode}`);
      await pB1.getByTestId('icon-opt-robot').click();
      await pB1.getByTestId('wizard-next-1').click();
      await pB1.getByTestId('wizard-player-name-0').fill('Carla');
      await pB1.getByTestId('wizard-next-2').click();
      await pB1.getByTestId('wizard-pick-team-B').click();

      // 4. Host enables Voting Mode -> Start Match blocked until 3rd device joins!
      await host.getByTestId('host-tab-options').click();
      await host.locator('input[type="range"]').fill('30');
      await host.getByTestId('toggle-voting-mode').click();
      await expect(host.getByTestId('voting-ineligible-banner')).toContainText(/3 aparelhos/);
      await expect(host.getByTestId('btn-host-start-match')).toBeDisabled();

      // 5. Player A2 joins Team A -> 3 devices with 1:1:1 ratio -> Start Match enabled!
      await pA2.goto(`/join/${roomCode}`);
      await pA2.getByTestId('icon-opt-cat').click();
      await pA2.getByTestId('wizard-next-1').click();
      await pA2.getByTestId('wizard-player-name-0').fill('Bruno');
      await pA2.getByTestId('wizard-next-2').click();
      await pA2.getByTestId('wizard-pick-team-A').click();

      await expect(host.getByTestId('btn-host-start-match')).toBeEnabled();
      await host.getByTestId('btn-host-start-match').click();

      // 6. Pick letter A and start countdown
      await host.getByRole('button', { name: /Escolher Letra/i }).click();
      await host.getByTestId('pick-letter-A').click();
      await host.getByTestId('btn-start-countdown').click();

      // 7. Active round: Host submits "abacaxi"; teammate A2 sees hidden-words banner and does NOT see "abacaxi"
      await expect(tv.getByTestId('tv-round-image')).toBeVisible();
      await expect(pA2.getByTestId('voting-hidden-teammates-banner')).toBeVisible();

      await host.getByTestId('input-round-word').fill('abacaxi');
      await host.getByTestId('btn-submit-word').click();
      await expect(host.getByText('abacaxi', { exact: true })).toBeVisible();
      await expect(tv.getByTestId('tv-wordcount-A')).toContainText('1 palavra');
      await expect(pA2.getByText('abacaxi', { exact: true })).toHaveCount(0);

      // 8. Wait for 30s round + grace -> enters Collective Voting Mode
      await expect(tv.getByTestId('tv-voting-view')).toBeVisible({ timeout: 45_000 });
      await expect(tv.getByTestId('tv-voting-current-word')).toContainText('abacaxi');

      // Author (Host) sees locked voting card with disguise message
      await expect(host.getByTestId('mobile-voting-author-locked')).toBeVisible();

      // Both eligible voters (A2 and B1) click "Onde está?" (2/2) -> triggers LOCATING for everyone!
      await pA2.getByTestId('btn-vote-where-is').click();
      await pB1.getByTestId('btn-vote-where-is').click();

      await expect(tv.getByTestId('tv-voting-locating-banner')).toBeVisible();
      await expect(host.getByTestId('mobile-voting-locating')).toBeVisible();
      await expect(pB1.getByTestId('mobile-voting-locating')).toBeVisible();

      // Non-author B1 taps a guess pin, then Author (Host) taps the real pin
      await pB1.getByTestId('voting-locate-image').click({ position: { x: 60, y: 60 } });
      await host.getByTestId('voting-locate-image').click({ position: { x: 200, y: 120 } });

      // After anti-sync reveal delay, TV displays both guess and author pins
      await expect(tv.getByTestId('tv-pin-author')).toBeVisible({ timeout: 8_000 });
      await expect(tv.getByTestId('tv-pin-guess')).toBeVisible();

      // Host corrects word live ("abacaxi" -> "abacate")
      await host.getByTestId('btn-voting-host-edit').click();
      await host.getByTestId('input-voting-host-correction').fill('abacate');
      await host.getByTestId('btn-voting-host-save-correction').click();
      await expect(tv.getByTestId('tv-voting-current-word')).toContainText('abacate');

      // Both eligible voters click Aprovado -> TV shows verdict and advances to FINAL_TOUCHES
      await pA2.getByTestId('btn-vote-approve').click();
      await pB1.getByTestId('btn-vote-approve').click();

      await expect(tv.getByTestId('tv-voting-verdict')).toContainText(/APROVADA/i);
      await expect(host.getByTestId('btn-start-scoring')).toBeVisible({ timeout: 10_000 });

      // 9. Start Scoring -> "abacate" revealed on Team A
      await host.getByTestId('btn-start-scoring').click();
      await expect(tv.getByTestId('tv-scoring-screen')).toBeVisible();
      await expect(tv.getByText('abacate')).toBeVisible();
    } finally {
      await Promise.all([tvCtx.close(), hostCtx.close(), pA2Ctx.close(), pB1Ctx.close()]);
    }
  });
});
