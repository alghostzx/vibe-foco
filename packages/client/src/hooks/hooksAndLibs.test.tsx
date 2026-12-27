import React from 'react';
import { render, act, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ClientRoomSnapshot, TvPreloadStatus } from '@vibe-foco/shared';
import { soundManager } from '../audio/soundManager.js';
import {
  clearPlayerSession,
  clearTvSession,
  loadPlayerSession,
  loadTvSession,
  savePlayerSession,
  saveTvSession,
} from '../lib/socket.js';
import {
  detectSmartTvBrowser,
  resolveTvImageProfile,
  useTvImagePreloader,
  type TvImagePreloaderState,
} from './useTvImagePreloader.js';
import { syncViewportCssVars, useViewportMetrics } from './useViewport.js';
import { isIosDevice, isStandalonePwa, useWakeLock } from './useWakeLock.js';

function makePreloadSnapshot(overrides: Partial<ClientRoomSnapshot> = {}): ClientRoomSnapshot {
  return {
    code: 'A7K9M2',
    phase: 'ROUND_PREP',
    viewerRole: 'TV',
    selfDeviceId: null,
    tvConnected: true,
    hostDeviceId: 'dev_1',
    teams: {
      A: { id: 'A', name: 'Equipe A', colorId: 'teal', score: 0 },
      B: { id: 'B', name: 'Equipe B', colorId: 'tangerine', score: 0 },
    },
    devices: [],
    settings: {
      roundDurationSeconds: 120,
      selectedImageIds: ['img-1', 'img-2'],
      showRulesReminder: true,
    },
    availableImages: [
      {
        id: 'img-1',
        filename: '01.jpg',
        label: 'Cena 1',
        url: '/api/images/img-1',
        collectionId: 'col-1',
        collectionName: 'Demo',
        sizeBytes: 100,
      },
      {
        id: 'img-2',
        filename: '02.jpg',
        label: 'Cena 2',
        url: '/api/images/img-2',
        collectionId: 'col-1',
        collectionName: 'Demo',
        sizeBytes: 100,
      },
    ],
    usedLetters: [],
    usedImageIds: [],
    remainingImagesCount: 2,
    currentRound: {
      roundNumber: 1,
      letter: 'A',
      imageId: 'img-1',
      imageUrl: '/api/images/img-1',
      durationMs: 120_000,
      remainingMs: 120_000,
      phaseEndsAt: null,
      wordCountA: 0,
      wordCountB: 0,
      wordsA: [],
      wordsB: [],
      graceSubmittedDeviceIds: [],
      triagePair: null,
      triageRemainingCount: 0,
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
});

describe('Client Hooks & Browser Utilities', () => {
  it('resolves auto TV image variant exclusively from viewport resolution while flagging lowMemoryMode for Smart TVs / low RAM', () => {
    const desktopUa = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36';

    expect(
      resolveTvImageProfile('auto', {
        screenWidth: 1280,
        innerWidth: 1280,
        devicePixelRatio: 1,
        userAgent: desktopUa,
        hardwareConcurrency: 8,
        deviceMemory: 8,
      }),
    ).toEqual({ variant: 'eco', lowMemoryMode: false });

    expect(
      resolveTvImageProfile('auto', {
        screenWidth: 1920,
        innerWidth: 1920,
        devicePixelRatio: 1,
        userAgent: desktopUa,
        hardwareConcurrency: 8,
        deviceMemory: 8,
      }),
    ).toEqual({ variant: 'hd', lowMemoryMode: false });

    expect(
      resolveTvImageProfile('auto', {
        screenWidth: 3840,
        innerWidth: 3840,
        devicePixelRatio: 1,
        userAgent: desktopUa,
        hardwareConcurrency: 8,
        deviceMemory: 8,
      }),
    ).toEqual({ variant: 'uhd', lowMemoryMode: false });

    // Even an ancient 4K Smart TV with 2GB RAM / saveData STILL gets 4K (uhd) in auto mode,
    // while enabling lowMemoryMode to cap preload lookahead to 2 scenes!
    expect(
      resolveTvImageProfile('auto', {
        screenWidth: 3840,
        innerWidth: 3840,
        devicePixelRatio: 1,
        saveData: true,
        deviceMemory: 2,
        userAgent: 'Mozilla/5.0 (SMART-TV; Linux; Tizen 5.5) AppleWebKit/537.36',
      }),
    ).toEqual({ variant: 'uhd', lowMemoryMode: true });

    expect(
      resolveTvImageProfile('auto', {
        screenWidth: 1920,
        innerWidth: 1920,
        devicePixelRatio: 1,
        deviceMemory: 2,
        userAgent: desktopUa,
      }),
    ).toEqual({ variant: 'hd', lowMemoryMode: true });

    // Manual override still respected
    expect(
      resolveTvImageProfile('original', {
        screenWidth: 1920,
        innerWidth: 1920,
        devicePixelRatio: 1,
        userAgent: desktopUa,
        hardwareConcurrency: 8,
        deviceMemory: 8,
      }),
    ).toEqual({ variant: 'original', lowMemoryMode: false });

    // Smart TV UA / constrained hardware detection
    expect(
      detectSmartTvBrowser({ userAgent: 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/537.36' }),
    ).toBe(true);
    expect(
      detectSmartTvBrowser({ userAgent: 'Mozilla/5.0 (Linux; Android 11; BRAVIA 4K VH2)' }),
    ).toBe(true);
    expect(
      detectSmartTvBrowser({ userAgent: desktopUa, hardwareConcurrency: 2, deviceMemory: 8 }),
    ).toBe(true);
    expect(
      detectSmartTvBrowser({ userAgent: desktopUa, hardwareConcurrency: 8, deviceMemory: 8 }),
    ).toBe(false);
  });

  it('preloads active round image first and limits lookahead to 2 upcoming scenes in eco mode', async () => {
    const createUrlMock = vi.fn(() => `blob:mock-${createUrlMock.mock.calls.length + 1}`);
    const revokeUrlMock = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createUrlMock });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeUrlMock });

    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'image/webp', 'content-length': '4' }),
      body: null,
      blob: async () => new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/webp' }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    class MockImage {
      src = '';
      decoding = 'async';
      complete = true;
      async decode() {
        return undefined;
      }
    }
    vi.stubGlobal('Image', MockImage);

    const statuses: TvPreloadStatus[] = [];
    let latestState: TvImagePreloaderState | null = null;

    const Harness: React.FC<{ snap: ClientRoomSnapshot | null }> = ({ snap }) => {
      latestState = useTvImagePreloader(snap, (st) => statuses.push(st));
      return null;
    };

    const fiveImages = Array.from({ length: 5 }, (_, idx) => ({
      id: `img-${idx + 1}`,
      filename: `0${idx + 1}.jpg`,
      label: `Cena ${idx + 1}`,
      url: `/api/images/img-${idx + 1}`,
      collectionId: 'col-1',
      collectionName: 'Demo',
      sizeBytes: 100,
    }));

    const { rerender, unmount } = render(
      <Harness
        snap={makePreloadSnapshot({
          settings: {
            roundDurationSeconds: 120,
            selectedImageIds: fiveImages.map((i) => i.id),
            showRulesReminder: true,
            tvImageQuality: 'eco',
          },
          availableImages: fiveImages,
        })}
      />,
    );

    // Eco mode caps preload queue to active (img-1) + max 2 upcoming (img-2, img-3) = 3 total!
    await waitFor(() => {
      expect(latestState?.status.preloadedCount).toBe(3);
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenCalledWith('/api/images/img-1?variant=eco', expect.any(Object));
    expect(fetchMock).toHaveBeenCalledWith('/api/images/img-2?variant=eco', expect.any(Object));
    expect(fetchMock).toHaveBeenCalledWith('/api/images/img-3?variant=eco', expect.any(Object));
    expect(latestState!.status.resolvedVariant).toBe('eco');
    expect(latestState!.status.activeReady).toBe(true);
    expect(latestState!.status.activePercent).toBe(100);
    expect(latestState!.resolveSrc('img-1', '/api/images/img-1')).toMatch(/^blob:mock-/);
    expect(statuses.length).toBeGreaterThan(0);

    // Returning to LOBBY clears cache and revokes object URLs
    rerender(<Harness snap={makePreloadSnapshot({ phase: 'LOBBY', currentRound: null })} />);
    expect(revokeUrlMock).toHaveBeenCalledTimes(3);
    unmount();
  });

  it('syncs viewport CSS variables and detects virtual keyboard open via visualViewport', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });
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

    const initial = syncViewportCssVars();
    expect(initial.keyboardOpen).toBe(false);
    expect(document.documentElement.style.getPropertyValue('--app-vh')).toBe('844px');

    // Simulate soft keyboard shrinking visualViewport height by 320px
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: {
        width: 390,
        height: 524,
        offsetTop: 12,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
    const withKb = syncViewportCssVars();
    expect(withKb.keyboardOpen).toBe(true);
    expect(withKb.offsetTop).toBe(12);
    expect(document.documentElement.style.getPropertyValue('--app-vh')).toBe('524px');

    let capturedHeight = 0;
    const VpHarness: React.FC = () => {
      const m = useViewportMetrics();
      capturedHeight = m.height;
      return null;
    };
    render(<VpHarness />);
    expect(capturedHeight).toBe(524);
  });

  it('acquires and releases screen wake lock and detects iOS/PWA helpers', async () => {
    const releaseMock = vi.fn(async () => undefined);
    const requestMock = vi.fn(async () => ({
      released: false,
      addEventListener: vi.fn(),
      release: releaseMock,
    }));
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: { request: requestMock },
    });

    const WakeHarness: React.FC<{ enabled: boolean }> = ({ enabled }) => {
      useWakeLock(enabled);
      return null;
    };

    const { unmount } = render(<WakeHarness enabled={true} />);
    await waitFor(() => expect(requestMock).toHaveBeenCalledWith('screen'));
    unmount();
    expect(releaseMock).toHaveBeenCalledTimes(1);

    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X)',
    });
    expect(isIosDevice()).toBe(true);
    expect(isStandalonePwa()).toBe(false);
  });

  it('persists, loads, clears, and safely handles corrupt localStorage sessions', () => {
    saveTvSession({ code: 'A7K9M2', tvToken: 'tv-secret' });
    expect(loadTvSession()).toEqual({ code: 'A7K9M2', tvToken: 'tv-secret' });
    clearTvSession();
    expect(loadTvSession()).toBeNull();

    savePlayerSession({ code: 'A7K9M2', deviceId: 'dev_1', deviceToken: 'dev-secret' });
    expect(loadPlayerSession()).toEqual({
      code: 'A7K9M2',
      deviceId: 'dev_1',
      deviceToken: 'dev-secret',
    });
    clearPlayerSession();
    expect(loadPlayerSession()).toBeNull();

    localStorage.setItem('vibe_foco_tv_session_v1', '{broken-json');
    expect(loadTvSession()).toBeNull();
  });

  it('safely unlocks, switches BGM, shuffles custom playlists, detects autoplay rejection, plays SFX, and stops audio via soundManager', async () => {
    const playSpy = vi
      .spyOn(HTMLMediaElement.prototype, 'play')
      .mockImplementation(async () => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);

    soundManager.setPlaylists({
      lobby: ['/api/audio/lobby/01-Lobby-Time.mp3', '/api/audio/lobby/02-Airport-Lounge.mp3'],
      round: ['/api/audio/round/01-Morgana-Rides.mp3', '/api/audio/round/02-Spy-Glass.mp3'],
    });
    expect(soundManager.getPlaylist('lobby')).toHaveLength(2);
    expect(soundManager.getPlaylist('round')).toHaveLength(2);

    act(() => {
      soundManager.unlock();
      soundManager.setBgm('lobby');
      soundManager.setBgm('round');
      soundManager.playSfx('word-approved');
      soundManager.playSfx('round-end-buzzer');
      soundManager.stopAll();
    });
    expect(playSpy).toHaveBeenCalled();

    // Autoplay NotAllowedError notifies subscribers and clears cleanly on unlock()
    const blockedEvents: boolean[] = [];
    const unsubscribe = soundManager.subscribeAutoplayBlocked((val) => blockedEvents.push(val));
    const notAllowed = Object.assign(new Error('Autoplay blocked'), { name: 'NotAllowedError' });
    playSpy.mockRejectedValueOnce(notAllowed);

    act(() => {
      soundManager.setBgm('lobby');
    });
    await waitFor(() => expect(soundManager.isAutoplayBlocked()).toBe(true));
    expect(blockedEvents).toContain(true);

    playSpy.mockResolvedValue(undefined);
    act(() => {
      soundManager.unlock();
      soundManager.stopAll();
    });
    expect(soundManager.isAutoplayBlocked()).toBe(false);
    unsubscribe();

    // Pause -> Resume (PLAYING -> PAUSED -> PLAYING) resumes the exact paused track via play()
    const pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause');
    playSpy.mockClear();
    pauseSpy.mockClear();
    act(() => {
      soundManager.setBgm('round');
    });
    expect(playSpy).toHaveBeenCalledTimes(1);

    act(() => {
      soundManager.pauseBgm();
    });
    expect(pauseSpy).toHaveBeenCalledTimes(1);

    act(() => {
      soundManager.setBgm('round');
    });
    expect(playSpy).toHaveBeenCalledTimes(2);

    act(() => {
      soundManager.stopAll();
    });

    // Reset back to fallback when empty
    soundManager.setPlaylists({ lobby: [], round: [] });
    expect(soundManager.getPlaylist('lobby')).toEqual(['/audio/bgm-lobby.mp3']);
  });
});
