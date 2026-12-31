import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ClientRoomSnapshot } from '@vibe-foco/shared';
import { AdminPage } from '../pages/AdminPage.js';
import { CreditsPage } from '../pages/CreditsPage.js';
import { HomePage } from '../pages/HomePage.js';
import { CLIENT_VERSION, reportServerVersion, resetReportedServerVersionForTests } from '../lib/version.js';
import { FullscreenButton } from './common/FullscreenButton.js';
import { VersionUpdateBanner } from './common/VersionUpdateBanner.js';
import { HostLobbyControls } from './play/HostLobbyControls.js';
import { JoinWizard } from './play/JoinWizard.js';
import {
  MOBILE_FULLSCREEN_TIP_STORAGE_KEY,
  MobileFullscreenTip,
} from './play/MobileFullscreenTip.js';
import { MobileReviewHost } from './play/MobileReviewHost.js';
import { TvCountdown } from './tv/TvCountdown.js';
import { TvInterRound } from './tv/TvInterRound.js';
import { TvReview } from './tv/TvReview.js';
import { TvScoring } from './tv/TvScoring.js';

function makeSnapshot(overrides: Partial<ClientRoomSnapshot> = {}): ClientRoomSnapshot {
  return {
    code: 'A7K9M2',
    phase: 'TRIAGE',
    viewerRole: 'TV',
    selfDeviceId: null,
    tvConnected: true,
    hostDeviceId: 'dev_1',
    teams: {
      A: { id: 'A', name: 'Equipe Turquesa', colorId: 'teal', score: 2 },
      B: { id: 'B', name: 'Equipe Tangerina', colorId: 'tangerine', score: 1 },
    },
    devices: [
      {
        id: 'dev_1',
        iconId: 'fox',
        playerNames: ['Alice'],
        teamId: 'A',
        connected: true,
        joinedAt: 1,
        lastSeenAt: 1,
      },
      {
        id: 'dev_2',
        iconId: 'robot',
        playerNames: ['Bruno'],
        teamId: 'B',
        connected: true,
        joinedAt: 2,
        lastSeenAt: 2,
      },
    ],
    settings: {
      roundDurationSeconds: 120,
      selectedImageIds: ['img-1'],
      showRulesReminder: true,
    },
    availableImages: [
      {
        id: 'img-1',
        filename: '01-cozinha.jpg',
        label: 'Cozinha',
        url: '/api/images/img-1',
        collectionId: 'col-demo',
        collectionName: 'Coleção de Demonstração',
      },
    ],
    usedLetters: ['R'],
    usedImageIds: ['img-1'],
    remainingImagesCount: 0,
    currentRound: {
      roundNumber: 1,
      letter: 'R',
      imageId: 'img-1',
      imageUrl: '/api/images/img-1',
      durationMs: 120_000,
      remainingMs: 0,
      phaseEndsAt: null,
      wordCountA: 2,
      wordCountB: 1,
      wordsA: [
        {
          id: 'w1',
          teamId: 'A',
          deviceId: 'dev_1',
          originalText: 'roda',
          displayText: 'roda',
          normalizedKey: 'roda',
          status: 'PENDING',
          submittedAt: 1,
          typingDurationMs: 500,
          charCount: 4,
        },
        {
          id: 'w2',
          teamId: 'A',
          deviceId: 'dev_1',
          originalText: 'rodinha',
          displayText: 'rodinha',
          normalizedKey: 'rodinha',
          status: 'PENDING',
          submittedAt: 2,
          typingDurationMs: 500,
          charCount: 7,
        },
      ],
      wordsB: [
        {
          id: 'w3',
          teamId: 'B',
          deviceId: 'dev_2',
          originalText: 'roda da bicicleta',
          displayText: 'roda da bicicleta',
          normalizedKey: 'roda da bicicleta',
          status: 'PENDING',
          submittedAt: 3,
          typingDurationMs: 700,
          charCount: 17,
        },
      ],
      graceSubmittedDeviceIds: [],
      triagePair: {
        id: 'tr_1',
        kind: 'SAME_TEAM',
        wordAId: 'w1',
        wordBId: 'w2',
        teamA: 'A',
        teamB: 'A',
        reason: 'MORPHOLOGY',
        reasonLabel: 'Diminutivo / aumentativo',
      },
      triageRemainingCount: 1,
      reviewCursor: null,
      scoring: null,
      letterRollNonce: 1,
      imageRollNonce: 1,
    },
    lastRoundSummary: null,
    mvpStats: null,
    serverNow: Date.now(),
    ...overrides,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
  resetReportedServerVersionForTests();
});

describe('Triage UI, TV Screens, JoinWizard, HomePage & AdminPage', () => {
  it('renders Stage 1A (same-team) and Stage 1B (cross-team) triage on TvReview and MobileReviewHost', async () => {
    const onResolveTriage = vi.fn(async () => ({}));
    const snap1A = makeSnapshot();

    const { rerender } = render(
      <>
        <TvReview
          snapshot={snap1A}
          emotes={[
            {
              id: 'em_t1',
              emoteId: 'clown',
              emoji: '🤡',
              label: 'Palhaço',
              deviceId: 'dev_2',
              iconId: 'robot',
              teamId: 'B',
              timestamp: Date.now(),
              leftPct: 50,
            },
          ]}
        />
        <MobileReviewHost
          snapshot={{ ...snap1A, viewerRole: 'HOST', selfDeviceId: 'dev_1' }}
          onResolveTriage={onResolveTriage}
          onReviewDecision={vi.fn(async () => ({}))}
          onStartScoring={vi.fn()}
        />
      </>,
    );

    // TV shows triage spotlight card + floating emote during TRIAGE
    expect(screen.getByTestId('tv-triage-card')).toHaveTextContent('roda');
    expect(screen.getByTestId('tv-triage-card')).toHaveTextContent('rodinha');
    expect(screen.getByTestId('tv-floating-emote')).toHaveTextContent('🤡');

    // Host clicks keep_first
    fireEvent.click(screen.getByTestId('btn-triage-keep-first'));
    await waitFor(() => expect(onResolveTriage).toHaveBeenCalledWith('tr_1', 'keep_first'));

    // Stage 1B cross-team ("roda" vs "roda da bicicleta")
    const snap1B = makeSnapshot({
      currentRound: {
        ...snap1A.currentRound!,
        triagePair: {
          id: 'tr_2',
          kind: 'CROSS_TEAM',
          wordAId: 'w1',
          wordBId: 'w3',
          teamA: 'A',
          teamB: 'B',
          reason: 'COMPOUND_HEAD',
          reasonLabel: 'Mesmo núcleo',
        },
      },
    });

    rerender(
      <>
        <TvReview snapshot={snap1B} emotes={[]} />
        <MobileReviewHost
          snapshot={{ ...snap1B, viewerRole: 'HOST', selfDeviceId: 'dev_1' }}
          onResolveTriage={onResolveTriage}
          onReviewDecision={vi.fn(async () => ({}))}
          onStartScoring={vi.fn()}
        />
      </>,
    );

    expect(screen.getByTestId('tv-triage-card')).toHaveTextContent('roda da bicicleta');
    fireEvent.click(screen.getByTestId('btn-triage-same'));
    await waitFor(() => expect(onResolveTriage).toHaveBeenCalledWith('tr_2', 'same'));
  });

  it('displays matched variant pairs as "roda ↔ roda da bicicleta" in TvScoring, plus TvCountdown and TvInterRound', () => {
    const base = makeSnapshot();
    const wA = base.currentRound!.wordsA[0]!;
    const wB = base.currentRound!.wordsB[0]!;

    render(
      <TvScoring
        snapshot={makeSnapshot({
          phase: 'SCORING',
          currentRound: {
            ...base.currentRound!,
            triagePair: null,
            scoring: {
              annihilatedPairs: [{ normalizedKey: 'roda', wordA: wA, wordB: wB }],
              uniqueWordsA: [],
              uniqueWordsB: [],
              roundPointsA: 0,
              roundPointsB: 0,
              roundMvpA: null,
              roundMvpB: null,
            },
          },
        })}
      />,
    );
    expect(screen.getByText(/roda ↔ roda da bicicleta/i)).toBeInTheDocument();

    render(
      <TvCountdown
        snapshot={makeSnapshot({
          phase: 'COUNTDOWN',
          currentRound: { ...base.currentRound!, phaseEndsAt: Date.now() + 2500 },
        })}
      />,
    );
    expect(screen.getByTestId('tv-countdown-number')).toBeInTheDocument();

    render(
      <TvInterRound
        snapshot={makeSnapshot({
          phase: 'INTER_ROUND',
          remainingImagesCount: 3,
          lastRoundSummary: {
            roundNumber: 1,
            letter: 'R',
            pointsA: 2,
            pointsB: 1,
            scoring: {
              annihilatedPairs: [],
              uniqueWordsA: [],
              uniqueWordsB: [],
              roundPointsA: 2,
              roundPointsB: 1,
              roundMvpA: { deviceId: 'dev_1', scoredCount: 2 },
              roundMvpB: { deviceId: 'dev_2', scoredCount: 1 },
            },
          },
        })}
      />,
    );
    expect(screen.getByTestId('tv-inter-round')).toHaveTextContent('Restam 3 imagens');
    expect(screen.getByText('Alice')).toBeInTheDocument();
  });

  it('completes 3-step JoinWizard onboarding and supports orphan adoption / force takeover', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        exists: true,
        code: 'A7K9M2',
        phase: 'LOBBY',
        canJoinNew: true,
        teams: {
          A: { id: 'A', name: 'Equipe Turquesa', colorId: 'teal' },
          B: { id: 'B', name: 'Equipe Tangerina', colorId: 'tangerine' },
        },
        devices: [
          {
            id: 'dev_old',
            iconId: 'owl',
            playerNames: ['Carlos'],
            teamId: 'A',
            connected: false,
            isHost: true,
          },
          {
            id: 'dev_live',
            iconId: 'cat',
            playerNames: ['Duda'],
            teamId: 'B',
            connected: true,
            isHost: false,
          },
        ],
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    const onJoinNew = vi.fn(async () => null);
    const onAdopt = vi.fn(async () => null);

    render(
      <JoinWizard
        code="A7K9M2"
        onJoinNew={onJoinNew}
        onAdoptDevice={onAdopt}
        onBackHome={vi.fn()}
      />,
    );

    await waitFor(() => expect(screen.getByTestId('wizard-next-1')).toBeInTheDocument());

    // Step 1 -> Step 2 -> add 2nd player -> Step 3 -> pick Team B
    fireEvent.click(screen.getByTestId('icon-opt-robot'));
    fireEvent.click(screen.getByTestId('wizard-next-1'));
    fireEvent.click(screen.getByText('+'));
    expect(screen.getByTestId('wizard-player-count')).toHaveTextContent('2');
    fireEvent.change(screen.getByTestId('wizard-player-name-0'), { target: { value: 'Eva' } });
    fireEvent.change(screen.getByTestId('wizard-player-name-1'), { target: { value: 'Fábio' } });
    fireEvent.click(screen.getByTestId('wizard-next-2'));
    fireEvent.click(screen.getByTestId('wizard-pick-team-B'));

    await waitFor(() =>
      expect(onJoinNew).toHaveBeenCalledWith({
        iconId: 'robot',
        playerNames: ['Eva', 'Fábio'],
        teamId: 'B',
      }),
    );

    // Switch to Adopt Session tab -> test direct adopt & force takeover
    fireEvent.click(screen.getByTestId('tab-adopt-session'));
    fireEvent.click(screen.getByTestId('adopt-btn-dev_old'));
    await waitFor(() => expect(onAdopt).toHaveBeenCalledWith('dev_old', false));
    fireEvent.click(screen.getByTestId('force-adopt-btn-dev_live'));
    await waitFor(() => expect(onAdopt).toHaveBeenCalledWith('dev_live', true));
  });

  it('validates room code input on HomePage and renders collections & room management on AdminPage', async () => {
    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );

    // Invalid short room code shows alert
    fireEvent.change(screen.getByTestId('input-room-code'), { target: { value: 'AB' } });
    fireEvent.click(screen.getByTestId('btn-join-room'));
    expect(screen.getByRole('alert')).toHaveTextContent(/código válido/i);

    // AdminPage authenticated view with cache telemetry, collections browser & lightbox
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/admin/api/auth-status') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ passwordRequired: false, authenticated: true, remoteUser: 'admin' }),
        };
      }
      if (url === '/admin/api/cache/rebuild' && init?.method === 'POST') {
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true }),
        };
      }
      if (url === '/admin/api/status') {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            uptimeSeconds: 100,
            memoryMb: 42,
            activeRooms: 1,
            maxConcurrentRooms: 20,
            roomTtlHours: 4,
            imagesCount: 1,
            imagesDir: '/data/images',
            images: [],
            collections: [
              {
                id: 'col-demo',
                name: 'Coleção de Demonstração',
                isLoose: false,
                images: [
                  {
                    id: 'i1',
                    filename: '01-cozinha.jpg',
                    label: 'Cozinha',
                    url: '/api/images/i1',
                    thumbUrl: '/api/images/i1?variant=thumb',
                    collectionId: 'col-demo',
                    collectionName: 'Coleção de Demonstração',
                    sizeBytes: 1024 * 1024,
                  },
                ],
              },
            ],
            imageDetails: [
              {
                id: 'i1',
                filename: '01-cozinha.jpg',
                label: 'Cozinha',
                url: '/api/images/i1',
                thumbUrl: '/api/images/i1?variant=thumb',
                collectionId: 'col-demo',
                collectionName: 'Coleção de Demonstração',
                sizeBytes: 1024 * 1024,
                width: 1920,
                height: 1440,
                cachedBytes: 240 * 1024,
                cachedVariants: ['thumb', 'eco', 'hd', 'uhd'],
              },
            ],
            cache: {
              cacheDir: '/data/cache/images',
              totalFiles: 3,
              totalBytes: 240 * 1024,
              queuePending: 0,
              queueProcessed: 4,
              queueTotal: 4,
              processing: false,
              lastCompletedAt: Date.now(),
            },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          rooms: [
            {
              code: 'A7K9M2',
              phase: 'LOBBY',
              tvConnected: true,
              connectedDevices: 2,
              totalDevices: 2,
              totalPeople: 3,
              roundNumber: 0,
              createdAt: Date.now(),
              updatedAt: Date.now(),
              expiresAt: Date.now() + 10000,
            },
          ],
        }),
      };
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<AdminPage />);
    await waitFor(() => expect(screen.getByTestId('admin-room-A7K9M2')).toBeInTheDocument());
    expect(screen.getByTestId('admin-cache-section')).toHaveTextContent('3 arquivos');

    // Verify exact required section order on /admin:
    // 1. Sessões Ativas -> 2. Regras Padrão -> 3. Coleções & Imagens -> 4. Fábrica de Imagens IA -> 5. Cache de Miniaturas
    const secRooms = screen.getByTestId('admin-rooms-section');
    const secDefaults = screen.getByTestId('admin-default-rules-section');
    const secCollections = screen.getByTestId('admin-collection-browser');
    const secFactory = screen.getByTestId('admin-factory-section');
    const secCache = screen.getByTestId('admin-cache-section');
    const ordered = [secRooms, secDefaults, secCollections, secFactory, secCache];
    for (let i = 0; i < ordered.length - 1; i++) {
      expect(
        ordered[i]!.compareDocumentPosition(ordered[i + 1]!) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }

    // Open collection browser -> see thumbnail with resolution -> open & close lightbox
    fireEvent.click(screen.getByTestId('admin-collection-btn-col-demo'));
    expect(screen.getByTestId('admin-collection-grid')).toHaveTextContent('1920×1440');
    fireEvent.click(screen.getByTestId('admin-thumb-i1'));
    expect(screen.getByTestId('admin-image-lightbox')).toHaveTextContent('1920 × 1440 px');
    fireEvent.click(screen.getByTestId('btn-close-lightbox'));
    expect(screen.queryByTestId('admin-image-lightbox')).not.toBeInTheDocument();

    // Trigger cache rebuild
    fireEvent.click(screen.getByTestId('btn-rebuild-cache'));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/admin/api/cache/rebuild', { method: 'POST' }),
    );
  });

  it('allows Host to choose TV image quality profile and renders lightweight thumbnails in HostLobbyControls', () => {
    const onUpdateSettings = vi.fn();
    render(
      <HostLobbyControls
        snapshot={makeSnapshot({ phase: 'LOBBY', viewerRole: 'HOST', selfDeviceId: 'dev_1' })}
        onUpdateTeam={vi.fn()}
        onUpdateSettings={onUpdateSettings}
        onMoveDevice={vi.fn()}
        onTransferHost={vi.fn()}
        onStartMatch={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Opções/i }));
    fireEvent.click(screen.getByTestId('btn-tv-quality-eco'));
    expect(onUpdateSettings).toHaveBeenCalledWith({ tvImageQuality: 'eco' });

    fireEvent.click(screen.getByRole('button', { name: /Imagens/i }));
    const thumbImg = screen.getByAltText('Cozinha') as HTMLImageElement;
    expect(thumbImg.getAttribute('src')).toContain('?variant=thumb');
  });

  it('hides team names, colors, and full word lists during TRIAGE when Collective Voting Mode is enabled', () => {
    const snapVotingTriage = makeSnapshot({
      settings: {
        roundDurationSeconds: 120,
        selectedImageIds: ['img-1'],
        showRulesReminder: true,
        votingModeEnabled: true,
      },
    });

    render(
      <>
        <TvReview snapshot={snapVotingTriage} emotes={[]} />
        <MobileReviewHost
          snapshot={{ ...snapVotingTriage, viewerRole: 'HOST', selfDeviceId: 'dev_1' }}
          onResolveTriage={vi.fn(async () => ({}))}
          onReviewDecision={vi.fn(async () => ({}))}
          onStartScoring={vi.fn()}
        />
      </>,
    );

    expect(screen.getByText(/Triagem antes da Votação Anônima/i)).toBeInTheDocument();
    expect(screen.getByText('Palavra 1')).toBeInTheDocument();
    expect(screen.getByText('Palavra 2')).toBeInTheDocument();
    expect(screen.queryByTestId('host-full-word-list')).not.toBeInTheDocument();
    expect(screen.queryByText('Equipe Turquesa')).not.toBeInTheDocument();
    expect(screen.queryByText('Equipe Tangerina')).not.toBeInTheDocument();
  });

  it('displays release version in HomePage footer & CreditsPage and prompts reload when server version differs', async () => {
    const home = render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('link-credits')).toHaveTextContent('Créditos & Licenças');
    expect(screen.getByTestId('app-version-label')).toHaveTextContent(`versão ${CLIENT_VERSION}`);
    home.unmount();

    const credits = render(
      <MemoryRouter>
        <CreditsPage />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('credits-version-badge')).toHaveTextContent(`versão ${CLIENT_VERSION}`);
    credits.unmount();

    // 1. Matching /health version -> banner stays hidden
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({ status: 'ok', version: CLIENT_VERSION }),
    }));
    vi.stubGlobal('fetch', fetchMock);
    const onReload = vi.fn();

    const sameVer = render(<VersionUpdateBanner onReload={onReload} minCheckGapMs={0} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/health', { cache: 'no-store' }));
    expect(screen.queryByTestId('version-update-banner')).not.toBeInTheDocument();

    // 2. Socket.IO reconnect reports newer serverVersion -> banner appears immediately and triggers reload
    reportServerVersion('9.9.9');
    await waitFor(() => expect(screen.getByTestId('version-update-banner')).toBeInTheDocument());
    expect(screen.getByTestId('version-update-banner')).toHaveTextContent('v9.9.9');
    expect(screen.getByTestId('version-update-banner')).toHaveTextContent(`v${CLIENT_VERSION}`);

    fireEvent.click(screen.getByTestId('btn-reload-app'));
    expect(onReload).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('btn-dismiss-update'));
    expect(screen.queryByTestId('version-update-banner')).not.toBeInTheDocument();
    sameVer.unmount();
  });

  it('shows mobile fullscreen micro-tutorial for Android (1-tap) and iPhone (2-step guide + FullscreenButton modal)', async () => {
    const origInnerW = window.innerWidth;
    const origUa = navigator.userAgent;
    const origReqFs = document.documentElement.requestFullscreen;
    const origFsEnabled = Object.getOwnPropertyDescriptor(document, 'fullscreenEnabled');

    try {
      // Simulate Android mobile viewport with Fullscreen API
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
      Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        value: {
          width: 390,
          height: 844,
          offsetTop: 0,
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
        },
      });
      Object.defineProperty(navigator, 'userAgent', {
        configurable: true,
        value: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/130.0.0.0 Mobile',
      });
      const reqFs = vi.fn(async () => undefined);
      Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
      Object.defineProperty(document.documentElement, 'requestFullscreen', {
        configurable: true,
        value: reqFs,
      });

      const androidTip = render(<MobileFullscreenTip />);
      expect(screen.getByTestId('mobile-fullscreen-tip')).toHaveTextContent(/Jogue em Tela Cheia/i);
      fireEvent.click(screen.getByTestId('btn-fs-tip-activate'));
      await waitFor(() => expect(reqFs).toHaveBeenCalledTimes(1));
      expect(localStorage.getItem(MOBILE_FULLSCREEN_TIP_STORAGE_KEY)).toBe('1');
      expect(screen.queryByTestId('mobile-fullscreen-tip')).not.toBeInTheDocument();
      androidTip.unmount();

      // Simulate iPhone Safari/WebKit (even if a stub webkitRequestFullscreen exists, iPhone blocks Element Fullscreen)
      localStorage.clear();
      Object.defineProperty(navigator, 'userAgent', {
        configurable: true,
        value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 Mobile',
      });
      Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: false });
      Object.defineProperty(document.documentElement, 'requestFullscreen', {
        configurable: true,
        value: reqFs,
      });

      const iosView = render(
        <>
          <FullscreenButton variant="mobile" />
          <MobileFullscreenTip />
        </>,
      );
      // Fullscreen button MUST stay completely hidden on iPhone/WebKit so nobody taps a dead button
      expect(screen.queryByTestId('btn-fullscreen-mobile')).not.toBeInTheDocument();
      // Helpful Safari lobby tip still guides the user
      expect(screen.getByTestId('mobile-fullscreen-tip')).toHaveTextContent(/Tela Cheia no iPhone/i);
      expect(screen.getByTestId('mobile-fullscreen-tip')).toHaveTextContent(/Adicionar à Tela de Início/i);
      iosView.unmount();

      // Simulate non-iPhone WebKit / WKWebView with explicit fullscreenEnabled=false despite requestFullscreen stub
      Object.defineProperty(navigator, 'userAgent', {
        configurable: true,
        value: 'Mozilla/5.0 (iPad; CPU OS 18_4 like Mac OS X) AppleWebKit/605.1.15 CriOS/130.0',
      });
      Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: false });
      Object.defineProperty(document.documentElement, 'requestFullscreen', {
        configurable: true,
        value: reqFs,
      });
      const wkWebView = render(<FullscreenButton variant="mobile" />);
      expect(screen.queryByTestId('btn-fullscreen-mobile')).not.toBeInTheDocument();
      wkWebView.unmount();
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: origInnerW });
      Object.defineProperty(navigator, 'userAgent', { configurable: true, value: origUa });
      Object.defineProperty(document.documentElement, 'requestFullscreen', {
        configurable: true,
        value: origReqFs,
      });
      if (origFsEnabled) {
        Object.defineProperty(document, 'fullscreenEnabled', origFsEnabled);
      }
    }
  });
});
