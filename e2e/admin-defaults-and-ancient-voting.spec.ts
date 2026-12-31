import { expect, test } from '@playwright/test';

const TIZEN_CHROME_63_UA =
  'Mozilla/5.0 (SMART-TV; Linux; Tizen 5.0) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/2.2 Chrome/63.0.3239.84 TV Safari/537.36';

test.describe('Vibe-Foco Admin Defaults, Team Name Reroll & /tv-ancient Collective Voting E2E', () => {
  test('verifies Admin section order, persists Regras Padrão into new modern & /tv-ancient rooms, Host reset-to-Admin-default, and team name reroll', async ({
    browser,
  }) => {
    const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const tvCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const ancientCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      userAgent: TIZEN_CHROME_63_UA,
    });
    const hostCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });

    const admin = await adminCtx.newPage();
    const tv = await tvCtx.newPage();
    const ancient = await ancientCtx.newPage();
    const host = await hostCtx.newPage();

    try {
      // 1. Open /admin and verify exact 5-section order:
      //    Sessões Ativas -> Regras Padrão -> Coleções & Imagens -> Fábrica de Imagens IA -> Cache de Miniaturas
      await admin.goto('/admin');
      await expect(admin.getByTestId('admin-default-rules-section')).toBeVisible();

      const sectionOrderValid = await admin.evaluate(() => {
        const ids = [
          'admin-rooms-section',
          'admin-default-rules-section',
          'admin-collection-browser',
          'admin-factory-section',
          'admin-cache-section',
        ];
        const els = ids.map((id) => document.querySelector(`[data-testid="${id}"]`));
        if (els.some((el) => !el)) return false;
        for (let i = 0; i < els.length - 1; i++) {
          const rel = els[i]!.compareDocumentPosition(els[i + 1]!);
          if (!(rel & Node.DOCUMENT_POSITION_FOLLOWING)) return false;
        }
        return true;
      });
      expect(sectionOrderValid).toBe(true);

      // 2. Edit global defaults in Admin Regras Padrão card (rules, 60s, round_wins, voting mode + threshold 1)
      await admin.getByTestId('admin-default-house-rules').fill('Regra E2E Admin 1\nRegra E2E Admin 2');
      await expect(admin.getByTestId('admin-default-rules-preview')).toContainText('Regra E2E Admin 1');
      await expect(admin.getByTestId('admin-default-rules-preview')).toContainText('Regra E2E Admin 2');
      await admin.getByTestId('admin-default-duration-60').click();
      await admin.getByTestId('admin-default-scoring-round_wins').click();
      await admin.getByTestId('admin-default-voting-mode').click();
      await admin.getByTestId('admin-default-where-is-1').click();
      await admin.getByTestId('admin-default-letter-Z').click();
      await admin.getByTestId('admin-default-letter-V').click();
      await expect(admin.getByTestId('admin-default-letter-count')).toHaveText('21/26');
      await admin.getByTestId('btn-admin-save-defaults').click();
      await expect(admin.getByText(/Regras padrão salvas/i)).toBeVisible();

      // 3. Create a brand new room on modern TV -> immediately inherits Admin house rules!
      await tv.goto('/');
      await tv.getByTestId('btn-start-tv').click();
      await expect(tv.getByTestId('tv-room-code')).toBeVisible();
      const roomCode = (await tv.getByTestId('tv-room-code').textContent())!.trim();
      await expect(tv.getByTestId('tv-lobby-house-rules')).toContainText('Regra E2E Admin 1');
      await expect(tv.getByTestId('tv-lobby-house-rules')).toContainText('Regra E2E Admin 2');

      // 4. Open same room on /tv-ancient (Tizen Chrome 63) -> also displays Admin house rules!
      await ancient.goto(`/tv/${roomCode}`);
      await expect(ancient).toHaveURL(new RegExp(`/tv-ancient/${roomCode}$`));
      await expect(ancient.getByTestId('ancient-room-code')).toHaveText(roomCode);
      await expect(ancient.getByText(/Regra E2E Admin 1/)).toBeVisible();
      await expect(ancient.getByText(/Regra E2E Admin 2/)).toBeVisible();

      // 5. Host joins -> verifies reroll team names + inherited Voting Mode defaults + Reset restores to Admin default
      await host.goto(`/join/${roomCode}`);
      await host.getByTestId('icon-opt-fox').click();
      await host.getByTestId('wizard-next-1').click();
      await host.getByTestId('wizard-player-name-0').fill('Alice');
      await host.getByTestId('wizard-next-2').click();
      await host.getByTestId('wizard-pick-team-A').click();
      await host.getByTestId('btn-host-tour-skip').click();

      // Reroll team names changes displayed names in TV lobby
      const getTeamInputs = () =>
        host
          .locator('input[type="text"]')
          .evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value).join('|'));
      const beforeTeamInputs = await getTeamInputs();
      await host.getByTestId('btn-reroll-team-names').click();
      await expect.poll(getTeamInputs).not.toBe(beforeTeamInputs);

      // Check inherited Options from Admin (including excluded Z and V letters!)
      await host.getByTestId('host-tab-options').click();
      await expect(host.getByTestId('toggle-voting-mode')).toHaveAttribute('aria-checked', 'true');
      await expect(host.getByTestId('host-letter-Z')).toHaveAttribute('aria-pressed', 'false');
      await expect(host.getByTestId('host-letter-V')).toHaveAttribute('aria-pressed', 'false');
      await expect(host.getByTestId('host-letter-A')).toHaveAttribute('aria-pressed', 'true');
      await expect(host.getByTestId('host-letter-count')).toHaveText('21/26');
      await expect(host.getByTestId('input-house-rules')).toHaveValue(
        'Regra E2E Admin 1\nRegra E2E Admin 2',
      );

      // Edit rules locally, then click "Restaurar padrão" -> MUST restore Admin default (NOT factory default)
      await host.getByTestId('input-house-rules').fill('Override temporário do celular');
      await host.getByTestId('btn-save-house-rules').click();
      await expect(ancient.getByText(/Override temporário do celular/)).toBeVisible();

      await host.getByTestId('btn-reset-house-rules').click();
      await expect(host.getByTestId('input-house-rules')).toHaveValue(
        'Regra E2E Admin 1\nRegra E2E Admin 2',
      );
      await expect(ancient.getByText(/Regra E2E Admin 1/)).toBeVisible();

      // 6. Restore factory defaults in Admin so other E2E tests start clean
      await admin.getByTestId('btn-admin-reset-defaults').click();
      await expect(admin.getByText(/padrão de fábrica/i)).toBeVisible();
    } finally {
      // Defensive factory reset in case of mid-test failure
      await admin.request.post('/admin/api/defaults/reset').catch(() => {});
      await Promise.all([adminCtx.close(), tvCtx.close(), ancientCtx.close(), hostCtx.close()]);
    }
  });

  test('runs Collective Voting Mode live on /tv-ancient (2:1 ratio block, Where Is pins, and 1x1 tie = approved)', async ({
    browser,
  }) => {
    const ancientCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      userAgent: TIZEN_CHROME_63_UA,
    });
    const hostCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pA2Ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pB1Ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const pB2Ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });

    const ancient = await ancientCtx.newPage();
    const host = await hostCtx.newPage();
    const pA2 = await pA2Ctx.newPage();
    const pB1 = await pB1Ctx.newPage();
    const pB2 = await pB2Ctx.newPage();

    try {
      // 1. Tizen Chrome 63 opens / -> auto-redirects to /tv-ancient -> creates room
      await ancient.goto('/');
      await expect(ancient).toHaveURL(/\/tv-ancient$/);
      await ancient.getByTestId('ancient-start-tv').click();
      await expect(ancient.getByTestId('ancient-room-code')).toBeVisible();
      const roomCode = (await ancient.getByTestId('ancient-room-code').textContent())!.trim();

      // 2. Host (1 person, Team A), pA2 (1 person, Team A), and pB1 (3 people, Team B -> 3:1 ratio!)
      await host.goto(`/join/${roomCode}`);
      await host.getByTestId('icon-opt-fox').click();
      await host.getByTestId('wizard-next-1').click();
      await host.getByTestId('wizard-player-name-0').fill('Alice');
      await host.getByTestId('wizard-next-2').click();
      await host.getByTestId('wizard-pick-team-A').click();
      await host.getByTestId('btn-host-tour-skip').click();

      await pA2.goto(`/join/${roomCode}`);
      await pA2.getByTestId('icon-opt-cat').click();
      await pA2.getByTestId('wizard-next-1').click();
      await pA2.getByTestId('wizard-player-name-0').fill('Bruno');
      await pA2.getByTestId('wizard-next-2').click();
      await pA2.getByTestId('wizard-pick-team-A').click();

      await pB1.goto(`/join/${roomCode}`);
      await pB1.getByTestId('icon-opt-robot').click();
      await pB1.getByTestId('wizard-next-1').click();
      await pB1.getByRole('button', { name: '+' }).click();
      await pB1.getByRole('button', { name: '+' }).click();
      await pB1.getByTestId('wizard-player-name-0').fill('Carla');
      await pB1.getByTestId('wizard-player-name-1').fill('Diego');
      await pB1.getByTestId('wizard-player-name-2').fill('Eva');
      await pB1.getByTestId('wizard-next-2').click();
      await pB1.getByTestId('wizard-pick-team-B').click();

      // 3. Host enables Voting Mode -> blocked specifically by 2:1 ratio (3:1)!
      await host.getByTestId('host-tab-options').click();
      await host.locator('input[type="range"]').fill('30');
      await host.getByTestId('toggle-voting-mode').click();
      await host.getByTestId('btn-where-is-threshold-1').click();
      await expect(host.getByTestId('voting-ineligible-banner')).toContainText(/2:1/);
      await expect(host.getByTestId('btn-host-start-match')).toBeDisabled();

      // 4. pB1 leaves and pB2 joins with 1 person -> 1:1:1 -> Start Match unlocked!
      await pB1.getByTitle('Sair da sala').click();
      await pB2.goto(`/join/${roomCode}`);
      await pB2.getByTestId('icon-opt-owl').click();
      await pB2.getByTestId('wizard-next-1').click();
      await pB2.getByTestId('wizard-player-name-0').fill('Fábio');
      await pB2.getByTestId('wizard-next-2').click();
      await pB2.getByTestId('wizard-pick-team-B').click();

      await expect(host.getByTestId('btn-host-start-match')).toBeEnabled();
      await host.getByTestId('btn-host-start-match').click();

      // 5. Pick letter A -> countdown -> Host submits "abacaxi"
      await host.getByRole('button', { name: /Escolher Letra/i }).click();
      await host.getByTestId('pick-letter-A').click();
      await host.getByTestId('btn-start-countdown').click();

      await expect(ancient.getByTestId('ancient-round-image')).toBeVisible();
      await host.getByTestId('input-round-word').fill('abacaxi');
      await host.getByTestId('btn-submit-word').click();

      // 6. Wait for 30s round + grace -> /tv-ancient renders Collective Voting view!
      await expect(ancient.getByTestId('ancient-voting-view')).toBeVisible({ timeout: 45_000 });
      await expect(ancient.getByTestId('ancient-voting-view')).toContainText('abacaxi');

      // 7. Single voter triggers "Onde está?" (threshold = 1) -> /tv-ancient shows LOCATING banner -> pins revealed!
      await pB2.getByTestId('btn-vote-where-is').click();
      await expect(ancient.locator('.voting-locate-banner')).toBeVisible();

      await pB2.getByTestId('voting-locate-image').click({ position: { x: 80, y: 70 } });
      await host.getByTestId('voting-locate-image').click({ position: { x: 190, y: 110 } });

      await expect(ancient.locator('.pin-author')).toBeVisible({ timeout: 8_000 });
      await expect(ancient.locator('.pin-guess')).toBeVisible();

      // 8. 1 Approve x 1 Reject TIE -> MUST approve on /tv-ancient and advance to FINAL_TOUCHES!
      await pA2.getByTestId('btn-vote-approve').click();
      await pB2.getByTestId('btn-vote-reject').click();

      await expect(ancient.locator('.voting-verdict-ok')).toContainText(/APROVADA/i);
      await expect(host.getByTestId('btn-start-scoring')).toBeVisible({ timeout: 10_000 });
    } finally {
      await Promise.all([
        ancientCtx.close(),
        hostCtx.close(),
        pA2Ctx.close(),
        pB1Ctx.close(),
        pB2Ctx.close(),
      ]);
    }
  });

  test('shows release version in footer, alerts when server version is newer (modern & /tv-ancient), and displays mobile fullscreen tip', async ({
    browser,
  }) => {
    const homeCtx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const ancientCtx = await browser.newContext({
      viewport: { width: 1280, height: 720 },
      userAgent: TIZEN_CHROME_63_UA,
    });
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });

    const home = await homeCtx.newPage();
    const ancient = await ancientCtx.newPage();
    const mobile = await mobileCtx.newPage();

    try {
      // 1. Modern HomePage shows release version right next to Créditos & GitHub (MIT)
      //    AND the TV recovery form stays strictly inside the TV card (no horizontal overflow!)
      await home.goto('/');
      await expect(home.getByTestId('app-version-label')).toContainText(/versão \d+\.\d+\.\d+/);
      await expect(home.getByTestId('version-update-banner')).toHaveCount(0);

      await home.getByRole('button', { name: /Recuperar sessão de TV/i }).click();
      await expect(home.getByTestId('btn-recover-tv-submit')).toBeVisible();
      const recoverBoundsOk = await home.evaluate(() => {
        const card = document.querySelector('[data-testid="home-tv-card"]')?.getBoundingClientRect();
        const btn = document.querySelector('[data-testid="btn-recover-tv-submit"]')?.getBoundingClientRect();
        const input = document.querySelector('[data-testid="input-recover-tv-code"]')?.getBoundingClientRect();
        if (!card || !btn || !input) return false;
        return input.left >= card.left && btn.right <= card.right + 0.5 && input.right <= btn.left + 0.5;
      });
      expect(recoverBoundsOk).toBe(true);

      // 2. Simulate server upgraded to newer version -> banner appears on modern SPA
      await home.route('**/health*', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ status: 'ok', service: 'vibe-foco', version: '9.9.9' }),
        }),
      );
      await home.reload();
      await expect(home.getByTestId('version-update-banner')).toBeVisible();
      await expect(home.getByTestId('version-update-banner')).toContainText('v9.9.9');
      await home.unroute('**/health*');

      // 3. Same outdated-version detection works on /tv-ancient (Chrome 63 ES5)
      await ancient.route('**/health*', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ status: 'ok', service: 'vibe-foco', version: '9.9.9' }),
        }),
      );
      await ancient.goto('/tv-ancient');
      await expect(ancient.getByTestId('ancient-update-banner')).toBeVisible();
      await expect(ancient.getByTestId('ancient-update-banner')).toContainText('v9.9.9');
      await ancient.unroute('**/health*');

      // 4. Mobile player lobby displays fullscreen micro-tutorial and persists dismissal
      await home.reload();
      await home.getByTestId('btn-start-tv').click();
      await expect(home.getByTestId('tv-room-code')).toBeVisible();
      const roomCode = (await home.getByTestId('tv-room-code').textContent())!.trim();

      await mobile.goto(`/join/${roomCode}`);
      await mobile.getByTestId('icon-opt-fox').click();
      await mobile.getByTestId('wizard-next-1').click();
      await mobile.getByTestId('wizard-player-name-0').fill('Alice');
      await mobile.getByTestId('wizard-next-2').click();
      await mobile.getByTestId('wizard-pick-team-A').click();
      await mobile.getByTestId('btn-host-tour-skip').click();

      await expect(mobile.getByTestId('mobile-fullscreen-tip')).toBeVisible();
      await mobile.getByTestId('btn-fs-tip-dismiss').click();
      await expect(mobile.getByTestId('mobile-fullscreen-tip')).toHaveCount(0);
    } finally {
      await Promise.all([homeCtx.close(), ancientCtx.close(), mobileCtx.close()]);
    }
  });
});
