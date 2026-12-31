import { expect, test } from '@playwright/test';

test.describe('Vibe-Foco End-to-End Party Flow', () => {
  test('full living-room match across TV, Host phone, Player B phone, and Admin panel', async ({
    browser,
  }) => {
    const tvCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const hostCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const playerBCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });

    const tv = await tvCtx.newPage();
    const host = await hostCtx.newPage();
    const playerB = await playerBCtx.newPage();
    const admin = await adminCtx.newPage();

    try {
      // 1. TV creates a new room & exposes Fullscreen button
      await tv.goto('/');
      await tv.getByTestId('btn-start-tv').click();
      const codeEl = tv.getByTestId('tv-room-code');
      await expect(codeEl).toBeVisible();
      await expect(tv.getByTestId('btn-fullscreen-tv')).toBeVisible();
      const roomCode = (await codeEl.textContent())!.trim();
      expect(roomCode).toMatch(/^[A-Z0-9]{6}$/);

      // 2. Host joins via /join/:code (Team A), sees first-time spotlight tour & Fullscreen button
      await host.goto(`/join/${roomCode}`);
      await host.getByTestId('icon-opt-fox').click();
      await host.getByTestId('wizard-next-1').click();
      await host.getByTestId('wizard-player-name-0').fill('Alice');
      await host.getByTestId('wizard-next-2').click();
      await host.getByTestId('wizard-pick-team-A').click();
      await expect(host.getByTestId('btn-host-start-match')).toBeVisible();
      await expect(host.getByTestId('btn-fullscreen-mobile')).toBeVisible();

      // Walk through the 3-step Host Lobby spotlight tutorial (hybrid click + Next -> Entendi!)
      await expect(host.getByTestId('host-lobby-tour-card')).toHaveAttribute('data-tour-step', 'teams');
      await host.getByTestId('host-tab-options').click();
      await expect(host.getByTestId('host-lobby-tour-card')).toHaveAttribute('data-tour-step', 'rules');
      await host.getByTestId('btn-host-tour-next').click();
      await expect(host.getByTestId('host-lobby-tour-card')).toHaveAttribute('data-tour-step', 'images');
      await host.getByTestId('btn-host-tour-next').click();
      await expect(host.getByTestId('host-lobby-tour-card')).toBeHidden();
      await expect(host.getByTestId('btn-host-tour-open')).toBeVisible();

      // 3. Player B joins via /join/:code (Team B)
      await playerB.goto(`/join/${roomCode}`);
      await playerB.getByTestId('icon-opt-robot').click();
      await playerB.getByTestId('wizard-next-1').click();
      await playerB.getByTestId('wizard-player-name-0').fill('Bruno');
      await playerB.getByTestId('wizard-next-2').click();
      await playerB.getByTestId('wizard-pick-team-B').click();

      // TV lobby reflects both players
      await expect(tv.getByText('Alice')).toBeVisible();
      await expect(tv.getByText('Bruno')).toBeVisible();

      // 4. Host sets round duration to minimum 30s and starts match
      await host.getByRole('button', { name: /Opções/i }).click();
      await host.locator('input[type="range"]').fill('30');
      await host.getByTestId('btn-host-start-match').click();

      // 5. Round prep: Host manually selects letter A and starts countdown
      await expect(tv.getByTestId('tv-prep-letter')).toBeVisible();
      await host.getByRole('button', { name: /Escolher Letra/i }).click();
      await host.getByTestId('pick-letter-A').click();
      await host.getByTestId('btn-start-countdown').click();

      // 6. Active Round: TV shows 4:3 image, Host and Player B submit words
      await expect(tv.getByTestId('tv-round-image')).toBeVisible();
      await expect(tv.getByTestId('tv-active-letter')).toHaveText('A');

      await host.getByTestId('input-round-word').fill('água');
      await host.getByTestId('btn-submit-word').click();
      await expect(host.getByText('água', { exact: true })).toBeVisible();

      // Same-team accent duplicate blocked, clears input, and keeps focus on input!
      const hostWordInput = host.getByTestId('input-round-word');
      await hostWordInput.fill('agua');
      await host.getByTestId('btn-submit-word').click();
      await expect(host.getByTestId('word-feedback')).toContainText(/já foi enviada/i);
      await expect(hostWordInput).toHaveValue('');
      await expect(hostWordInput).toBeFocused();

      await host.getByTestId('input-round-word').fill('abacaxi');
      await host.getByTestId('btn-submit-word').click();
      await expect(host.getByText('abacaxi', { exact: true })).toBeVisible();

      // Player B submits matching word 'agua' (for antimatter annihilation) + unique 'anel'
      await playerB.getByTestId('input-round-word').fill('agua');
      await playerB.getByTestId('btn-submit-word').click();
      await playerB.getByTestId('input-round-word').fill('anel');
      await playerB.getByTestId('btn-submit-word').click();

      await expect(tv.getByTestId('tv-wordcount-A')).toContainText('2 palavras');
      await expect(tv.getByTestId('tv-wordcount-B')).toContainText('2 palavras');

      // 7. Pause & Resume: verify TV hides image AND Host's own words are hidden!
      await host.getByTestId('btn-host-pause').click();
      await expect(tv.getByTestId('tv-paused-overlay')).toBeVisible();
      await expect(host.getByTestId('mobile-pause-screen')).toBeVisible();
      await expect(host.getByText('abacaxi')).toHaveCount(0);
      await expect(playerB.getByTestId('mobile-pause-screen')).toBeVisible();

      await host.getByTestId('btn-host-resume').click();
      await expect(tv.getByTestId('tv-round-image')).toBeVisible();

      // 8. Wait for 30s round + 1.2s grace period to transition into REVIEW
      await expect(host.getByTestId('mobile-review-host')).toBeVisible({ timeout: 45_000 });
      await expect(playerB.getByTestId('mobile-review-player')).toBeVisible();

      // Identical words ('água' & 'agua') are auto-confirmed on TV (icon-only stamp), and Host sees the full list
      await expect(tv.getByLabel('Auto-confirmada').first()).toBeVisible();
      await expect(host.getByTestId('host-full-word-list')).toContainText('abacaxi');
      await expect(host.getByTestId('host-full-word-list')).toContainText('anel');

      // Player B fires a pure emoji reaction -> TV renders ONLY the emoji inside visible TV viewport!
      await playerB.getByTestId('btn-emote-fire').click();
      const floatingEmote = tv.getByTestId('tv-floating-emote').first();
      await expect(floatingEmote).toBeVisible();
      await expect(floatingEmote).toHaveText('🔥');
      // Verify the floating emote actually animates INTO the visible 720p viewport (not off-screen below!)
      await expect
        .poll(async () => {
          const box = await floatingEmote.boundingBox();
          return box ? box.y >= 0 && box.y < 700 : false;
        })
        .toBe(true);

      // Host approves only the 2 remaining pending words ('abacaxi' and 'anel')
      for (let i = 0; i < 2; i++) {
        await host.getByTestId('btn-review-approve').click();
      }

      // 9. Final Touches -> Start Animated Scoring
      await expect(host.getByTestId('btn-start-scoring')).toBeVisible();
      await host.getByTestId('btn-start-scoring').click();

      await expect(tv.getByTestId('tv-scoring-screen')).toBeVisible();
      await expect(tv.getByText(/Palavras em colisão \(0 pt\)/i)).toBeVisible();

      // 10. Advance to Inter-round -> End Match -> Game Over MVPs -> Restart to Lobby
      await host.getByTestId('btn-finish-scoring').click();
      await expect(tv.getByTestId('tv-inter-round')).toBeVisible();

      await host.getByTestId('btn-end-match').click();
      await expect(tv.getByTestId('tv-game-over')).toBeVisible();
      await expect(tv.getByText('EMPATE ÉPICO!')).toBeVisible();
      // Host sees both Restart and Disband Room buttons at match end
      await expect(host.getByTestId('btn-disband-room')).toBeVisible();

      await host.getByTestId('btn-restart-room').click();
      await expect(tv.getByTestId('tv-room-code')).toHaveText(roomCode);
      await expect(tv.getByText('Alice')).toBeVisible();
      await expect(tv.getByText('Bruno')).toBeVisible();

      // 11. Admin Panel shows cache section, opens collection browser + lightbox, and terminates the room cleanly
      await admin.goto('/admin');
      await expect(admin.getByTestId(`admin-room-${roomCode}`)).toBeVisible();
      await expect(admin.getByTestId('admin-cache-section')).toBeVisible();
      await admin.getByRole('button', { name: /Coleção de Demonstração/i }).click();
      await expect(admin.getByTestId('admin-collection-grid')).toBeVisible();
      await admin.locator('[data-testid^="admin-thumb-"]').first().click();
      await expect(admin.getByTestId('admin-image-lightbox')).toBeVisible();
      await admin.getByTestId('btn-close-lightbox').click();
      await expect(admin.getByTestId('admin-image-lightbox')).toBeHidden();

      await admin.getByTestId(`admin-kill-${roomCode}`).click();
      await expect(tv.getByText(/Sessão da TV Desconectada/i)).toBeVisible();
    } finally {
      await tvCtx.close();
      await hostCtx.close();
      await playerBCtx.close();
      await adminCtx.close();
    }
  });

  test('2-stage PT-BR word triage (same-team duplicate + cross-team variant), TV preload bar, and collection picker', async ({
    browser,
  }) => {
    const tvCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const hostCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const playerBCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });

    const tv = await tvCtx.newPage();
    const host = await hostCtx.newPage();
    const playerB = await playerBCtx.newPage();

    try {
      await tv.goto('/');
      await tv.getByTestId('btn-start-tv').click();
      const roomCode = (await tv.getByTestId('tv-room-code').textContent())!.trim();

      // Host joins Team A
      await host.goto(`/join/${roomCode}`);
      await host.getByTestId('icon-opt-fox').click();
      await host.getByTestId('wizard-next-1').click();
      await host.getByTestId('wizard-player-name-0').fill('Alice');
      await host.getByTestId('wizard-next-2').click();
      await host.getByTestId('wizard-pick-team-A').click();

      // Player B joins Team B
      await playerB.goto(`/join/${roomCode}`);
      await playerB.getByTestId('icon-opt-robot').click();
      await playerB.getByTestId('wizard-next-1').click();
      await playerB.getByTestId('wizard-player-name-0').fill('Bruno');
      await playerB.getByTestId('wizard-next-2').click();
      await playerB.getByTestId('wizard-pick-team-B').click();

      // Dismiss first-time Host tour via Pular & verify folder collection UI in Host Lobby Images tab
      await expect(host.getByTestId('host-lobby-tour-card')).toBeVisible();
      await host.getByTestId('btn-host-tour-skip').click();
      await expect(host.getByTestId('host-lobby-tour-card')).toBeHidden();
      await host.getByRole('button', { name: /Imagens/i }).click();
      await expect(host.getByText('Coleção de Demonstração')).toBeVisible();

      // Set 30s round and start match
      await host.getByRole('button', { name: /Opções/i }).click();
      await host.locator('input[type="range"]').fill('30');
      await host.getByTestId('btn-host-start-match').click();

      // Verify TV preload bar reaches 100% and host receives ready status
      await expect(tv.getByTestId('tv-preload-bar')).toBeVisible();
      await expect(tv.getByTestId('tv-preload-bar')).toContainText('100%', { timeout: 15_000 });
      await expect(host.getByTestId('host-tv-preload-status')).toContainText(/Cena pronta na TV/i);

      // Select letter R and start countdown
      await host.getByRole('button', { name: /Escolher Letra/i }).click();
      await host.getByTestId('pick-letter-R').click();
      await host.getByTestId('btn-start-countdown').click();

      await expect(tv.getByTestId('tv-round-image')).toBeVisible();

      // Team A submits "roda" and "rodinha" (triggers Stage 1A same-team triage)
      await host.getByTestId('input-round-word').fill('roda');
      await host.getByTestId('btn-submit-word').click();
      await host.getByTestId('input-round-word').fill('rodinha');
      await host.getByTestId('btn-submit-word').click();

      // Team B submits "roda da bicicleta" (triggers Stage 1B cross-team triage)
      await playerB.getByTestId('input-round-word').fill('roda da bicicleta');
      await playerB.getByTestId('btn-submit-word').click();

      // Wait for 30s round + grace period -> enters Stage 1A TRIAGE!
      await expect(host.getByTestId('host-triage-pad')).toBeVisible({ timeout: 45_000 });
      await expect(tv.getByTestId('tv-triage-card')).toContainText('roda');
      await expect(tv.getByTestId('tv-triage-card')).toContainText('rodinha');

      // Player B sends emoji reaction during TRIAGE -> TV renders pure clown emoji
      await playerB.getByTestId('btn-emote-clown').click();
      await expect(tv.getByTestId('tv-floating-emote').first()).toHaveText('🤡');

      // Stage 1A: Host keeps "roda" (blocks "rodinha") -> moves to Stage 1B ("roda" vs "roda da bicicleta")
      await host.getByTestId('btn-triage-keep-first').click();
      await expect(tv.getByTestId('tv-triage-card')).toContainText('roda da bicicleta');

      // Stage 1B: Host confirms they are the same -> no pending words left -> straight to FINAL_TOUCHES!
      await host.getByTestId('btn-triage-same').click();
      await expect(host.getByTestId('btn-start-scoring')).toBeVisible();

      // Scoring shows "roda ↔ roda da bicicleta" in antimatter annihilation!
      await host.getByTestId('btn-start-scoring').click();
      await expect(tv.getByTestId('tv-scoring-screen')).toBeVisible();
      await expect(tv.getByText(/roda ↔ roda da bicicleta/i)).toBeVisible();
    } finally {
      await tvCtx.close();
      await hostCtx.close();
      await playerBCtx.close();
    }
  });

  test('auto-redirects Tizen Chrome 63 TV browser to /tv-ancient and runs live lobby + round prep', async ({
    browser,
  }) => {
    const tvCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      userAgent:
        'Mozilla/5.0 (SMART-TV; Linux; Tizen 5.0) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/2.2 Chrome/63.0.3239.84 TV Safari/537.36',
    });
    const hostCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const playerBCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });

    const tv = await tvCtx.newPage();
    const host = await hostCtx.newPage();
    const playerB = await playerBCtx.newPage();

    try {
      // Opening `/` with Tizen Chrome 63 User-Agent automatically redirects to `/tv-ancient`
      await tv.goto('/');
      await expect(tv).toHaveURL(/\/tv-ancient$/);
      await tv.getByTestId('ancient-start-tv').click();

      const codeEl = tv.getByTestId('ancient-room-code');
      await expect(codeEl).toBeVisible();
      const roomCode = (await codeEl.textContent())!.trim();
      expect(roomCode).toMatch(/^[A-Z0-9]{6}$/);
      await expect(tv).toHaveURL(new RegExp(`/tv-ancient/${roomCode}$`));

      // Host & Player B join normally via modern mobile client
      await host.goto(`/join/${roomCode}`);
      await host.getByTestId('icon-opt-fox').click();
      await host.getByTestId('wizard-next-1').click();
      await host.getByTestId('wizard-player-name-0').fill('Alice');
      await host.getByTestId('wizard-next-2').click();
      await host.getByTestId('wizard-pick-team-A').click();

      // Host dismisses first-time tour and sees Auto: Smart TV badge in Opções tab
      await host.getByTestId('btn-host-tour-skip').click();
      await host.getByTestId('host-tab-options').click();
      await expect(host.getByTestId('tv-perf-auto-badge')).toBeVisible();

      await playerB.goto(`/join/${roomCode}`);
      await playerB.getByTestId('icon-opt-robot').click();
      await playerB.getByTestId('wizard-next-1').click();
      await playerB.getByTestId('wizard-player-name-0').fill('Bruno');
      await playerB.getByTestId('wizard-next-2').click();
      await playerB.getByTestId('wizard-pick-team-B').click();

      await expect(tv.getByText('Alice')).toBeVisible();
      await expect(tv.getByText('Bruno')).toBeVisible();

      // Start match -> /tv-ancient shows ROUND_PREP letter & preloads scene
      await host.getByTestId('btn-host-start-match').click();
      await expect(tv.getByTestId('ancient-prep-letter')).toBeVisible();
    } finally {
      await tvCtx.close();
      await hostCtx.close();
      await playerBCtx.close();
    }
  });
});
