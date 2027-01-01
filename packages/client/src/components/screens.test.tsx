import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_DRAW_ALPHABET, EASY_DRAW_ALPHABET, type ClientRoomSnapshot } from '@vibe-foco/shared';
import { CreditsPage } from '../pages/CreditsPage.js';
import { DefaultRoomSettingsPanel } from './admin/DefaultRoomSettingsPanel.js';
import { AutoFitWord } from './common/AutoFitWord.js';
import { FullscreenButton } from './common/FullscreenButton.js';
import { HostLobbyControls } from './play/HostLobbyControls.js';
import { MobilePauseScreen } from './play/MobilePauseScreen.js';
import { MobileReviewHost } from './play/MobileReviewHost.js';
import { MobileReviewPlayer } from './play/MobileReviewPlayer.js';
import { MobileRoundPlay } from './play/MobileRoundPlay.js';
import { MobileVotingScreen } from './play/MobileVotingScreen.js';
import { AwardsAutoScroller } from './tv/AwardsAutoScroller.js';
import { TvGameOver } from './tv/TvGameOver.js';
import { TvInterRound } from './tv/TvInterRound.js';
import { TvLobby } from './tv/TvLobby.js';
import { TvPlaying } from './tv/TvPlaying.js';
import { TvReview } from './tv/TvReview.js';
import { TvRoundPrep } from './tv/TvRoundPrep.js';
import { TvScoring } from './tv/TvScoring.js';
import { selectNonOverlappingPins } from './tv/votingLens.js';

function baseSnapshot(overrides: Partial<ClientRoomSnapshot> = {}): ClientRoomSnapshot {
  return {
    code: 'A7K9M2',
    phase: 'LOBBY',
    viewerRole: 'TV',
    selfDeviceId: null,
    tvConnected: true,
    hostDeviceId: 'dev_1',
    teams: {
      A: { id: 'A', name: 'Equipe Turquesa', colorId: 'teal', score: 3 },
      B: { id: 'B', name: 'Equipe Tangerina', colorId: 'tangerine', score: 2 },
    },
    devices: [
      {
        id: 'dev_1',
        iconId: 'fox',
        playerNames: ['Alice', 'Ana'],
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
      selectedImageIds: ['img-1', 'img-2'],
      showRulesReminder: true,
    },
    availableImages: [
      {
        id: 'img-1',
        filename: '01.png',
        label: 'Cozinha',
        url: '/api/images/img-1',
        collectionId: 'col-demo',
        collectionName: 'Coleção de Demonstração',
      },
      {
        id: 'img-2',
        filename: '02.png',
        label: 'Praia',
        url: '/api/images/img-2',
        collectionId: 'col-wally',
        collectionName: 'Coletânia Onde Está Wally',
      },
    ],
    usedLetters: [],
    usedImageIds: [],
    remainingImagesCount: 2,
    currentRound: null,
    lastRoundSummary: null,
    mvpStats: null,
    serverNow: Date.now(),
    ...overrides,
  };
}

describe('TV Screens', () => {
  it('renders TvLobby with 6-char code, individual names with shared device icon, and rules cheat-sheet', () => {
    render(<TvLobby snapshot={baseSnapshot()} />);
    expect(screen.getByTestId('tv-room-code')).toHaveTextContent('A7K9M2');
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(screen.getByText('Bruno')).toBeInTheDocument();
    expect(screen.getByText(/2 pessoas/i)).toBeInTheDocument();
    expect(screen.getByText(/Combinado da Sala/i)).toBeInTheDocument();
  });

  it('renders TvPlaying 4:3 image, hides image on PAUSED, and shows grace banner on GRACE_PERIOD', () => {
    const round = {
      roundNumber: 1,
      letter: 'B',
      imageId: 'img-1',
      imageUrl: '/api/images/img-1',
      durationMs: 120_000,
      remainingMs: 90_000,
      phaseEndsAt: Date.now() + 90_000,
      wordCountA: 3,
      wordCountB: 2,
      wordsA: [],
      wordsB: [],
      graceSubmittedDeviceIds: [],
      triagePair: null,
      triageRemainingCount: 0,
      reviewCursor: null,
      scoring: null,
      letterRollNonce: 1,
      imageRollNonce: 1,
    };

    const { rerender } = render(
      <TvPlaying snapshot={baseSnapshot({ phase: 'PLAYING', currentRound: round })} />,
    );
    expect(screen.getByTestId('tv-round-image')).toBeInTheDocument();
    expect(screen.getByTestId('tv-active-letter')).toHaveTextContent('B');

    rerender(
      <TvPlaying
        snapshot={baseSnapshot({
          phase: 'PAUSED',
          currentRound: { ...round, imageId: null, imageUrl: null },
        })}
      />,
    );
    expect(screen.getByTestId('tv-paused-overlay')).toBeInTheDocument();
    expect(screen.queryByTestId('tv-round-image')).not.toBeInTheDocument();

    rerender(
      <TvPlaying
        snapshot={baseSnapshot({
          phase: 'GRACE_PERIOD',
          currentRound: { ...round, imageId: null, imageUrl: null },
        })}
      />,
    );
    expect(screen.getByTestId('tv-grace-banner')).toBeInTheDocument();
  });

  it('renders TvScoring collision pairs (1x0 and 5x1), TvReview vertical stack expand/contract, and TvGameOver MVP cards', () => {
    const wordA = {
      id: 'w1',
      teamId: 'A' as const,
      deviceId: 'dev_1',
      originalText: 'bola',
      displayText: 'bola',
      normalizedKey: 'bola',
      status: 'APPROVED' as const,
      submittedAt: 1,
      typingDurationMs: 500,
      charCount: 4,
      annihilated: true,
    };
    const wordB = { ...wordA, id: 'w2', teamId: 'B' as const, deviceId: 'dev_2' };
    const uniqueA = {
      ...wordA,
      id: 'w3',
      originalText: 'bicicleta',
      displayText: 'bicicleta',
      normalizedKey: 'bicicleta',
      annihilated: false,
    };

    const { rerender: rerenderScoring } = render(
      <TvScoring
        snapshot={baseSnapshot({
          phase: 'SCORING',
          currentRound: {
            roundNumber: 1,
            letter: 'B',
            imageId: 'img-1',
            imageUrl: '/api/images/img-1',
            durationMs: 60_000,
            remainingMs: 0,
            phaseEndsAt: null,
            wordCountA: 1,
            wordCountB: 1,
            wordsA: [wordA],
            wordsB: [wordB],
            graceSubmittedDeviceIds: [],
            triagePair: null,
            triageRemainingCount: 0,
            reviewCursor: null,
            scoring: {
              annihilatedPairs: [{ normalizedKey: 'bola', wordA, wordB }],
              uniqueWordsA: [],
              uniqueWordsB: [],
              roundPointsA: 0,
              roundPointsB: 0,
              roundMvpA: null,
              roundMvpB: null,
            },
            letterRollNonce: 1,
            imageRollNonce: 1,
          },
        })}
      />,
    );
    expect(screen.getByTestId('tv-scoring-screen')).toBeInTheDocument();
    expect(screen.getByText(/Palavras em colisão \(0 pt\): bola/i)).toBeInTheDocument();

    // Focus Classic 5x1 scoring shows (+1 pt cada) for collisions and +5 pills for uniques
    rerenderScoring(
      <TvScoring
        snapshot={baseSnapshot({
          phase: 'SCORING',
          currentRound: {
            roundNumber: 1,
            letter: 'B',
            imageId: 'img-1',
            imageUrl: '/api/images/img-1',
            durationMs: 60_000,
            remainingMs: 0,
            phaseEndsAt: null,
            wordCountA: 2,
            wordCountB: 1,
            wordsA: [wordA, uniqueA],
            wordsB: [wordB],
            graceSubmittedDeviceIds: [],
            triagePair: null,
            triageRemainingCount: 0,
            reviewCursor: null,
            scoring: {
              annihilatedPairs: [{ normalizedKey: 'bola', wordA, wordB }],
              uniqueWordsA: [uniqueA],
              uniqueWordsB: [],
              roundPointsA: 6,
              roundPointsB: 1,
              roundMvpA: null,
              roundMvpB: null,
              wordScoringMode: 'classic_5_1',
              uniqueWordPoints: 5,
              collisionWordPoints: 1,
            },
            letterRollNonce: 1,
            imageRollNonce: 1,
          },
        })}
      />,
    );
    expect(screen.getByText(/Palavras em colisão \(\+1 pt cada\): bola/i)).toBeInTheDocument();

    // TvReview vertical stack: active team expands and inactive contracts in REVIEW; equal in FINAL_TOUCHES
    const reviewRound = {
      roundNumber: 1,
      letter: 'B',
      imageId: 'img-1',
      imageUrl: '/api/images/img-1',
      durationMs: 60_000,
      remainingMs: 0,
      phaseEndsAt: null,
      wordCountA: 1,
      wordCountB: 1,
      wordsA: [{ ...uniqueA, status: 'PENDING' as const }],
      wordsB: [{ ...wordB, status: 'PENDING' as const }],
      graceSubmittedDeviceIds: [],
      triagePair: null,
      triageRemainingCount: 0,
      reviewCursor: { teamOrder: ['A', 'B'] as ['A', 'B'], teamIndex: 0 as const, wordIndex: 0 },
      scoring: null,
      letterRollNonce: 1,
      imageRollNonce: 1,
    };
    const { rerender: rerenderReview, unmount: unmountReview } = render(
      <TvReview snapshot={baseSnapshot({ phase: 'REVIEW', currentRound: reviewRound })} emotes={[]} />,
    );
    expect(screen.getByTestId('tv-review-lists-stack')).toBeInTheDocument();
    expect(screen.getByTestId('tv-review-team-A')).toHaveAttribute('data-team-expanded', 'true');
    expect(screen.getByTestId('tv-review-team-B')).toHaveAttribute('data-team-expanded', 'false');

    rerenderReview(
      <TvReview
        snapshot={baseSnapshot({
          phase: 'FINAL_TOUCHES',
          currentRound: { ...reviewRound, reviewCursor: null },
        })}
        emotes={[]}
      />,
    );
    expect(screen.getByTestId('tv-review-team-A')).toHaveAttribute('data-team-expanded', 'equal');
    expect(screen.getByTestId('tv-review-team-B')).toHaveAttribute('data-team-expanded', 'equal');
    unmountReview();

    render(
      <TvGameOver
        snapshot={baseSnapshot({
          phase: 'GAME_OVER',
          mvpStats: {
            mostTyped: [
              {
                deviceId: 'dev_1',
                teamId: 'A',
                iconId: 'fox',
                playerNames: ['Alice', 'Ana'],
                totalTyped: 6,
                totalScored: 4,
                avgCps: 8.2,
              },
            ],
            mostScored: [],
            fastestTypist: [],
            slowestTypist: [],
            allDevices: [],
          },
        })}
      />,
    );
    expect(screen.getByTestId('tv-game-over')).toBeInTheDocument();
    expect(screen.getByText('Alice & Ana')).toBeInTheDocument();
  });
});

describe('Mobile Host & Review Controls', () => {
  it('enables Start Match in HostLobbyControls only when both teams have players and >=1 image', () => {
    const onStartMatch = vi.fn();
    const { rerender } = render(
      <HostLobbyControls
        snapshot={baseSnapshot({ viewerRole: 'HOST', selfDeviceId: 'dev_1' })}
        onUpdateTeam={vi.fn()}
        onUpdateSettings={vi.fn()}
        onMoveDevice={vi.fn()}
        onTransferHost={vi.fn()}
        onStartMatch={onStartMatch}
      />,
    );

    const startBtn = screen.getByTestId('btn-host-start-match');
    expect(startBtn).not.toBeDisabled();
    fireEvent.click(startBtn);
    expect(onStartMatch).toHaveBeenCalledTimes(1);

    // Disable if 0 images selected
    rerender(
      <HostLobbyControls
        snapshot={baseSnapshot({
          viewerRole: 'HOST',
          selfDeviceId: 'dev_1',
          settings: { roundDurationSeconds: 120, selectedImageIds: [], showRulesReminder: true },
        })}
        onUpdateTeam={vi.fn()}
        onUpdateSettings={vi.fn()}
        onMoveDevice={vi.fn()}
        onTransferHost={vi.fn()}
        onStartMatch={onStartMatch}
      />,
    );
    expect(screen.getByTestId('btn-host-start-match')).toBeDisabled();
  });

  it('supports word correction validation in MobileReviewHost and emotes in MobileReviewPlayer', async () => {
    const onDecision = vi.fn(async () => ({ removedAsDuplicate: false }));
    const snap = baseSnapshot({
      phase: 'REVIEW',
      viewerRole: 'HOST',
      selfDeviceId: 'dev_1',
      currentRound: {
        roundNumber: 1,
        letter: 'A',
        imageId: 'img-1',
        imageUrl: '/api/images/img-1',
        durationMs: 60_000,
        remainingMs: 0,
        phaseEndsAt: null,
        wordCountA: 1,
        wordCountB: 0,
        wordsA: [
          {
            id: 'w1',
            teamId: 'A',
            deviceId: 'dev_1',
            originalText: 'arvr',
            displayText: 'arvr',
            normalizedKey: 'arvr',
            status: 'PENDING',
            submittedAt: 1,
            typingDurationMs: 600,
            charCount: 4,
          },
        ],
        wordsB: [],
        graceSubmittedDeviceIds: [],
        triagePair: null,
        triageRemainingCount: 0,
        reviewCursor: { teamOrder: ['A', 'B'], teamIndex: 0, wordIndex: 0 },
        scoring: null,
        letterRollNonce: 1,
        imageRollNonce: 1,
      },
    });

    render(
      <MobileReviewHost
        snapshot={snap}
        onReviewDecision={onDecision}
        onStartScoring={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId('btn-review-correct'));
    const input = screen.getByTestId('input-correction');
    // Invalid starting letter blocked client-side
    fireEvent.change(input, { target: { value: 'banana' } });
    fireEvent.click(screen.getByTestId('btn-confirm-correction'));
    expect(onDecision).not.toHaveBeenCalled();
    expect(screen.getByTestId('review-notice')).toHaveTextContent(/começar com a letra/i);

    // Valid correction calls callback
    fireEvent.change(input, { target: { value: 'árvore' } });
    fireEvent.click(screen.getByTestId('btn-confirm-correction'));
    await waitFor(() => expect(onDecision).toHaveBeenCalledWith('review', 'w1', 'correct', 'árvore'));

    // Non-host player can fire emotes
    const onSendEmote = vi.fn();
    render(<MobileReviewPlayer snapshot={snap} onSendEmote={onSendEmote} />);
    fireEvent.click(screen.getByTestId('btn-emote-laugh'));
    expect(onSendEmote).toHaveBeenCalledWith('laugh');
  });

  it('shows the complete dual-team word list in MobileReviewHost during REVIEW, auto-scrolls TvReview, renders Auto-confirmada, and toggles Fullscreen', () => {
    const scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock;

    const snap = baseSnapshot({
      phase: 'REVIEW',
      viewerRole: 'HOST',
      selfDeviceId: 'dev_1',
      currentRound: {
        roundNumber: 1,
        letter: 'A',
        imageId: 'img-1',
        imageUrl: '/api/images/img-1',
        durationMs: 60_000,
        remainingMs: 0,
        phaseEndsAt: null,
        wordCountA: 2,
        wordCountB: 2,
        wordsA: [
          {
            id: 'w1',
            teamId: 'A',
            deviceId: 'dev_1',
            originalText: 'água',
            displayText: 'água',
            normalizedKey: 'agua',
            status: 'APPROVED',
            autoConfirmedMatch: true,
            submittedAt: 1,
            typingDurationMs: 500,
            charCount: 4,
          },
          {
            id: 'w2',
            teamId: 'A',
            deviceId: 'dev_1',
            originalText: 'abacaxi',
            displayText: 'abacaxi',
            normalizedKey: 'abacaxi',
            status: 'PENDING',
            submittedAt: 2,
            typingDurationMs: 600,
            charCount: 7,
          },
        ],
        wordsB: [
          {
            id: 'w3',
            teamId: 'B',
            deviceId: 'dev_2',
            originalText: 'agua',
            displayText: 'agua',
            normalizedKey: 'agua',
            status: 'APPROVED',
            autoConfirmedMatch: true,
            submittedAt: 3,
            typingDurationMs: 500,
            charCount: 4,
          },
          {
            id: 'w4',
            teamId: 'B',
            deviceId: 'dev_2',
            originalText: 'anel',
            displayText: 'anel',
            normalizedKey: 'anel',
            status: 'PENDING',
            submittedAt: 4,
            typingDurationMs: 600,
            charCount: 4,
          },
        ],
        graceSubmittedDeviceIds: [],
        triagePair: null,
        triageRemainingCount: 0,
        reviewCursor: { teamOrder: ['A', 'B'], teamIndex: 0, wordIndex: 1 },
        scoring: null,
        letterRollNonce: 1,
        imageRollNonce: 1,
      },
    });

    // Host sees the full word list of BOTH teams during REVIEW
    render(
      <MobileReviewHost
        snapshot={snap}
        onReviewDecision={vi.fn(async () => ({}))}
        onStartScoring={vi.fn()}
      />,
    );
    const fullList = screen.getByTestId('host-full-word-list');
    expect(fullList).toHaveTextContent('água');
    expect(fullList).toHaveTextContent('abacaxi');
    expect(fullList).toHaveTextContent('agua');
    expect(fullList).toHaveTextContent('anel');

    // TV review shows icon-only Auto-confirmada badges and triggers scrollIntoView for active word
    render(<TvReview snapshot={snap} emotes={[]} />);
    expect(screen.getByTestId('auto-confirmed-w1')).toHaveAttribute('aria-label', 'Auto-confirmada');
    expect(screen.getByTestId('auto-confirmed-w1').textContent).toBe('');
    expect(screen.getByTestId('auto-confirmed-w3')).toHaveAttribute('aria-label', 'Auto-confirmada');
    expect(screen.getByTestId('auto-confirmed-w3').textContent).toBe('');
    expect(scrollIntoViewMock).toHaveBeenCalled();

    // AutoFitWord renders complete text without truncation
    render(<AutoFitWord text="anticonstitucionalissimo" />);
    expect(screen.getByText('anticonstitucionalissimo')).toBeInTheDocument();

    // FullscreenButton invokes requestFullscreen
    const reqFs = vi.fn(async () => undefined);
    Object.defineProperty(document.documentElement, 'requestFullscreen', {
      configurable: true,
      value: reqFs,
    });
    render(<FullscreenButton variant="tv" />);
    fireEvent.click(screen.getByTestId('btn-fullscreen-tv'));
    expect(reqFs).toHaveBeenCalledTimes(1);
  });

  it('supports selecting a closed collection or mixing collections in HostLobbyControls and displays TV preload progress in TvRoundPrep', () => {
    const onUpdateSettings = vi.fn();
    render(
      <HostLobbyControls
        snapshot={baseSnapshot({ viewerRole: 'HOST', selfDeviceId: 'dev_1' })}
        onUpdateTeam={vi.fn()}
        onUpdateSettings={onUpdateSettings}
        onMoveDevice={vi.fn()}
        onTransferHost={vi.fn()}
        onStartMatch={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Imagens/i }));
    expect(screen.getByTestId('collection-card-col-demo')).toHaveTextContent('Coleção de Demonstração');
    expect(screen.getByTestId('collection-card-col-wally')).toHaveTextContent('Coletânia Onde Está Wally');

    // Quick closed-collection selection ("Só esta")
    fireEvent.click(screen.getByTestId('btn-use-collection-col-wally'));
    expect(onUpdateSettings).toHaveBeenCalledWith({ selectedImageIds: ['img-2'] });

    // TvRoundPrep shows loading progress bar while preloading high-res scene
    render(
      <TvRoundPrep
        snapshot={baseSnapshot({
          phase: 'ROUND_PREP',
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
        })}
        preloadStatus={{
          activeImageId: 'img-1',
          activePercent: 64,
          activeReady: false,
          preloadedCount: 0,
          totalSelectedCount: 2,
        }}
      />,
    );
    expect(screen.getByTestId('tv-preload-bar')).toHaveTextContent('64%');
    expect(screen.getByTestId('tv-preload-pool-count')).toHaveTextContent('0/2');
  });

  it('allows Host to toggle scoringMode and renders round_wins labels across TV screens', () => {
    const onUpdateSettings = vi.fn();
    const { unmount } = render(
      <HostLobbyControls
        snapshot={baseSnapshot({ viewerRole: 'HOST', selfDeviceId: 'dev_1' })}
        onUpdateTeam={vi.fn()}
        onUpdateSettings={onUpdateSettings}
        onMoveDevice={vi.fn()}
        onTransferHost={vi.fn()}
        onStartMatch={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Opções/i }));
    fireEvent.click(screen.getByTestId('btn-scoring-mode-round_wins'));
    expect(onUpdateSettings).toHaveBeenCalledWith({ scoringMode: 'round_wins' });
    unmount();

    const roundWinsSettings = {
      roundDurationSeconds: 120,
      selectedImageIds: ['img-1', 'img-2'],
      showRulesReminder: true,
      scoringMode: 'round_wins' as const,
    };

    // TvLobby pill reflects Vitórias
    const lobby = render(<TvLobby snapshot={baseSnapshot({ settings: roundWinsSettings })} />);
    expect(screen.getByTestId('tv-lobby-scoring-mode')).toHaveTextContent('Vitórias');
    lobby.unmount();

    // TvInterRound displays Placar de Vitórias + round winner pill
    const interRound = render(
      <TvInterRound
        snapshot={baseSnapshot({
          phase: 'INTER_ROUND',
          settings: roundWinsSettings,
          teams: {
            A: { id: 'A', name: 'Equipe Turquesa', colorId: 'teal', score: 1 },
            B: { id: 'B', name: 'Equipe Tangerina', colorId: 'tangerine', score: 0 },
          },
          lastRoundSummary: {
            roundNumber: 1,
            letter: 'B',
            pointsA: 5,
            pointsB: 2,
            scoring: {
              annihilatedPairs: [],
              uniqueWordsA: [],
              uniqueWordsB: [],
              roundPointsA: 5,
              roundPointsB: 2,
              roundMvpA: null,
              roundMvpB: null,
            },
          },
        })}
      />,
    );
    expect(screen.getByText('Placar de Vitórias')).toBeInTheDocument();
    expect(screen.getByText(/\+1 vitória \(5 pts na rodada\)/i)).toBeInTheDocument();
    expect(screen.getByText(/^2 pts na rodada$/i)).toBeInTheDocument();
    interRound.unmount();

    // TvGameOver displays vitória / vitórias under final scores
    render(
      <TvGameOver
        snapshot={baseSnapshot({
          phase: 'GAME_OVER',
          settings: roundWinsSettings,
          teams: {
            A: { id: 'A', name: 'Equipe Turquesa', colorId: 'teal', score: 2 },
            B: { id: 'B', name: 'Equipe Tangerina', colorId: 'tangerine', score: 1 },
          },
        })}
      />,
    );
    expect(screen.getByText(/^vitórias$/i)).toBeInTheDocument();
    expect(screen.getByText(/^vitória$/i)).toBeInTheDocument();
  });

  it('pauses AwardsAutoScroller on MVPs first, then activates seamless auto-scroll and renders pair/highlight awards', () => {
    vi.useFakeTimers();
    try {
      render(
        <AwardsAutoScroller
          heading="Destaques da Rodada"
          visibleSlots={2}
          initialPauseMs={4000}
          awards={[
            {
              id: 'round_mvp_a',
              emoji: '🏆',
              title: 'MVP • Equipe Turquesa',
              subtitle: 'Maior pontuador da equipe',
              tone: 'gold',
              metricLabel: '4 pts',
              winners: [{ deviceId: 'dev_1', iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }],
            },
            {
              id: 'round_longest_word',
              emoji: '📚',
              title: 'Aurélio da Rodada',
              subtitle: 'Maior palavra válida',
              tone: 'teal',
              metricLabel: '12 letras',
              highlightText: 'estetoscopio',
              winners: [{ deviceId: 'dev_1', iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }],
            },
            {
              id: 'round_connected_minds',
              emoji: '👯',
              title: 'Mentes Conectadas',
              subtitle: 'Dupla rival que pensou igual',
              tone: 'magenta',
              metricLabel: '2 palavras iguais',
              winners: [
                {
                  deviceId: 'dev_1',
                  iconId: 'fox',
                  playerNames: ['Alice'],
                  teamId: 'A',
                  partner: { deviceId: 'dev_2', iconId: 'robot', playerNames: ['Bruno'], teamId: 'B' },
                },
              ],
            },
          ]}
        />,
      );

      const scroller = screen.getByTestId('awards-auto-scroller');
      // Initially paused so players celebrate the MVP first
      expect(scroller).toHaveAttribute('data-scrolling', 'false');
      expect(screen.getByText(/Celebrando o MVP/i)).toBeInTheDocument();
      expect(screen.getByText(/“estetoscopio”/i)).toBeInTheDocument();
      expect(screen.getByText('🤝')).toBeInTheDocument();

      // After initialPauseMs, auto-scrolling kicks in smoothly
      act(() => {
        vi.advanceTimersByTime(4100);
      });
      expect(scroller).toHaveAttribute('data-scrolling', 'true');
      expect(screen.getByText(/Deslizando todos os prêmios/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('supports TV Performance Mode switch in Opções tab, auto Smart TV badge, lite XY emotes, and paginated awards', () => {
    const onUpdateSettings = vi.fn();
    const { unmount } = render(
      <HostLobbyControls
        snapshot={baseSnapshot({
          viewerRole: 'HOST',
          selfDeviceId: 'dev_1',
          tvAutoPerformanceMode: true,
        })}
        onUpdateTeam={vi.fn()}
        onUpdateSettings={onUpdateSettings}
        onMoveDevice={vi.fn()}
        onTransferHost={vi.fn()}
        onStartMatch={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByTestId('host-tab-options'));
    expect(screen.getByTestId('tv-perf-auto-badge')).toHaveTextContent('Auto: Smart TV');
    const toggle = screen.getByTestId('toggle-tv-performance-mode');
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(toggle);
    expect(onUpdateSettings).toHaveBeenCalledWith({ tvPerformanceMode: false });
    unmount();

    // TvReview in performanceMode caps emotes to 8 and uses pure XY lite mode
    const manyEmotes = Array.from({ length: 12 }, (_, idx) => ({
      id: `em_${idx}`,
      emoteId: 'fire',
      emoji: '🔥',
      label: 'Fogo',
      deviceId: 'dev_2',
      iconId: 'robot',
      teamId: 'B' as const,
      timestamp: Date.now() + idx,
      leftPct: 20 + idx * 5,
      driftX: 18,
      durationSec: 3,
    }));
    const rev = render(
      <TvReview
        snapshot={baseSnapshot({
          phase: 'REVIEW',
          currentRound: {
            roundNumber: 1,
            letter: 'B',
            imageId: 'img-1',
            imageUrl: '/api/images/img-1',
            durationMs: 120_000,
            remainingMs: 0,
            phaseEndsAt: null,
            wordCountA: 1,
            wordCountB: 0,
            wordsA: [
              {
                id: 'w1',
                teamId: 'A',
                deviceId: 'dev_1',
                originalText: 'bola',
                displayText: 'bola',
                normalizedKey: 'bola',
                status: 'PENDING',
                submittedAt: 1,
                typingDurationMs: 500,
                charCount: 4,
              },
            ],
            wordsB: [],
            graceSubmittedDeviceIds: [],
            triagePair: null,
            triageRemainingCount: 0,
            reviewCursor: { teamOrder: ['A', 'B'], teamIndex: 0, wordIndex: 0 },
            scoring: null,
            letterRollNonce: 1,
            imageRollNonce: 1,
          },
        })}
        emotes={manyEmotes}
        performanceMode={true}
      />,
    );
    const renderedEmotes = screen.getAllByTestId('tv-floating-emote');
    expect(renderedEmotes).toHaveLength(8);
    expect(renderedEmotes[0]).toHaveAttribute('data-emote-mode', 'lite');
    rev.unmount();

    // AwardsAutoScroller in performanceMode uses paginated block switching instead of continuous marquee
    vi.useFakeTimers();
    try {
      render(
        <AwardsAutoScroller
          heading="Destaques da Rodada"
          visibleSlots={2}
          initialPauseMs={3000}
          performanceMode={true}
          awards={[
            {
              id: 'a1',
              emoji: '🏆',
              title: 'MVP A',
              subtitle: 'Sub',
              tone: 'gold',
              metricLabel: '4 pts',
              winners: [{ deviceId: 'dev_1', iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }],
            },
            {
              id: 'a2',
              emoji: '📚',
              title: 'Aurélio',
              subtitle: 'Sub',
              tone: 'teal',
              metricLabel: '10 letras',
              winners: [{ deviceId: 'dev_1', iconId: 'fox', playerNames: ['Alice'], teamId: 'A' }],
            },
            {
              id: 'a3',
              emoji: '🔥',
              title: 'Polêmico',
              subtitle: 'Sub',
              tone: 'red',
              metricLabel: '5 reações',
              winners: [{ deviceId: 'dev_2', iconId: 'robot', playerNames: ['Bruno'], teamId: 'B' }],
            },
          ]}
        />,
      );
      const scroller = screen.getByTestId('awards-auto-scroller');
      expect(scroller).toHaveAttribute('data-mode', 'paginated');
      expect(screen.getByText('Página 1/2')).toBeInTheDocument();
      expect(screen.getByTestId('award-card-a1')).toBeInTheDocument();
      expect(screen.queryByTestId('award-card-a3')).not.toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(3100);
      });
      expect(screen.getByText('Página 2/2')).toBeInTheDocument();
      expect(screen.getByTestId('award-card-a3')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('renders CreditsPage with author, Antigravity/Gemini 4, open-source licenses, and live /api/audio/credits data', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        creditsText: 'Music by Kevin MacLeod (CC BY 4.0) - normalized to -16 LUFS',
        tracks: {
          lobby: [{ id: 'lobby/01.mp3', scene: 'lobby', filename: '01.mp3', title: 'Lobby Time', url: '/api/audio/lobby/01.mp3' }],
          round: [{ id: 'round/01.mp3', scene: 'round', filename: '01.mp3', title: 'Spy Groove', url: '/api/audio/round/01.mp3' }],
        },
      }),
    }));
    vi.stubGlobal('fetch', fetchMock);

    try {
      render(
        <MemoryRouter>
          <CreditsPage />
        </MemoryRouter>,
      );

      expect(screen.getByTestId('credits-page')).toBeInTheDocument();
      expect(screen.getByText(/Augusto Massini Pinto/i)).toBeInTheDocument();
      expect(screen.getByText(/Antigravity/i)).toBeInTheDocument();
      expect(screen.getByText(/Gemini 4/i)).toBeInTheDocument();
      expect(screen.getByText(/dictionary-pt/i)).toBeInTheDocument();
      expect(screen.getByText(/SIL OFL 1.1/i)).toBeInTheDocument();

      await waitFor(() => {
        expect(screen.getByText(/“Lobby Time” — Kevin MacLeod/)).toBeInTheDocument();
        expect(screen.getByText(/“Spy Groove” — Kevin MacLeod/)).toBeInTheDocument();
      });

      fireEvent.click(screen.getByTestId('btn-toggle-raw-credits'));
      expect(screen.getByTestId('raw-audio-credits')).toHaveTextContent('-16 LUFS');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('guides a first-time Host through Equipes -> Opções -> Imagens spotlight tour, persists seen flag, and reopens via help button', () => {
    window.localStorage.clear();

    const { unmount } = render(
      <HostLobbyControls
        snapshot={baseSnapshot({ viewerRole: 'HOST', selfDeviceId: 'dev_1' })}
        onUpdateTeam={vi.fn()}
        onUpdateSettings={vi.fn()}
        onMoveDevice={vi.fn()}
        onTransferHost={vi.fn()}
        onStartMatch={vi.fn()}
      />,
    );

    // 1. Opens automatically on first visit at step 1 (Equipes)
    expect(screen.getByTestId('host-lobby-tour-card')).toHaveAttribute('data-tour-step', 'teams');
    expect(screen.getByText(/Você é o Anfitrião/i)).toBeInTheDocument();

    // Tapping outside backdrop intentionally does NOT close the tutorial
    fireEvent.click(screen.getByTestId('host-lobby-tour-backdrop'));
    expect(screen.getByTestId('host-lobby-tour-card')).toHaveAttribute('data-tour-step', 'teams');

    // 2. Hybrid advance: clicking directly on Opções tab advances to step 2 (rules) and reveals options
    fireEvent.click(screen.getByTestId('host-tab-options'));
    expect(screen.getByTestId('host-lobby-tour-card')).toHaveAttribute('data-tour-step', 'rules');
    expect(screen.getByTestId('toggle-tv-performance-mode')).toBeInTheDocument();

    // 3. Clicking Próximo advances to step 3 (images) and opens Imagens tab
    fireEvent.click(screen.getByTestId('btn-host-tour-next'));
    expect(screen.getByTestId('host-lobby-tour-card')).toHaveAttribute('data-tour-step', 'images');
    expect(screen.getByTestId('btn-host-tour-next')).toHaveTextContent(/Entendi!/i);

    // 4. Completing marks localStorage and closes the tour
    fireEvent.click(screen.getByTestId('btn-host-tour-next'));
    expect(screen.queryByTestId('host-lobby-tour-card')).not.toBeInTheDocument();
    expect(window.localStorage.getItem('vibe_foco_host_lobby_tour_seen_v1')).toBe('1');
    unmount();

    // 5. Second mount does NOT auto-open, but ? button reopens and Pular dismisses
    render(
      <HostLobbyControls
        snapshot={baseSnapshot({ viewerRole: 'HOST', selfDeviceId: 'dev_1' })}
        onUpdateTeam={vi.fn()}
        onUpdateSettings={vi.fn()}
        onMoveDevice={vi.fn()}
        onTransferHost={vi.fn()}
        onStartMatch={vi.fn()}
      />,
    );
    expect(screen.queryByTestId('host-lobby-tour-card')).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('btn-host-tour-open'));
    expect(screen.getByTestId('host-lobby-tour-card')).toHaveAttribute('data-tour-step', 'teams');
    fireEvent.click(screen.getByTestId('btn-host-tour-skip'));
    expect(screen.queryByTestId('host-lobby-tour-card')).not.toBeInTheDocument();
  });

  it('allows Host to edit/save/reset house rules with localStorage persistence, reroll team names keeping colors, and renders custom rules on TvLobby', () => {
    window.localStorage.clear();
    window.localStorage.setItem('vibe_foco_host_lobby_tour_seen_v1', '1');

    const onUpdateSettings = vi.fn();
    const onUpdateTeam = vi.fn();
    const first = render(
      <HostLobbyControls
        snapshot={baseSnapshot({ viewerRole: 'HOST', selfDeviceId: 'dev_1', code: 'ROOM01' })}
        onUpdateTeam={onUpdateTeam}
        onUpdateSettings={onUpdateSettings}
        onMoveDevice={vi.fn()}
        onTransferHost={vi.fn()}
        onStartMatch={vi.fn()}
      />,
    );

    // 1. Reroll team names button updates both names while keeping existing team colors ('teal' and 'tangerine')
    fireEvent.click(screen.getByTestId('btn-reroll-team-names'));
    expect(onUpdateTeam).toHaveBeenCalledTimes(2);
    expect(onUpdateTeam.mock.calls[0]?.[0]).toBe('A');
    expect(onUpdateTeam.mock.calls[0]?.[2]).toBe('teal');
    expect(onUpdateTeam.mock.calls[1]?.[0]).toBe('B');
    expect(onUpdateTeam.mock.calls[1]?.[2]).toBe('tangerine');
    expect(onUpdateTeam.mock.calls[0]?.[1]).not.toBe(onUpdateTeam.mock.calls[1]?.[1]);

    // 2. Edit & save custom house rules in Opções tab -> updates server + localStorage
    fireEvent.click(screen.getByTestId('host-tab-options'));
    const textarea = screen.getByTestId('input-house-rules');
    fireEvent.change(textarea, { target: { value: 'Vale gíria\nSem diminutivo' } });
    fireEvent.click(screen.getByTestId('btn-save-house-rules'));
    expect(onUpdateSettings).toHaveBeenCalledWith({ houseRulesText: 'Vale gíria\nSem diminutivo' });
    expect(window.localStorage.getItem('vibe_foco_house_rules_v1')).toBe('Vale gíria\nSem diminutivo');
    first.unmount();

    // 3. New room with default rules automatically applies saved localStorage house rules
    const onAutoApply = vi.fn();
    const second = render(
      <HostLobbyControls
        snapshot={baseSnapshot({ viewerRole: 'HOST', selfDeviceId: 'dev_1', code: 'ROOM02' })}
        onUpdateTeam={vi.fn()}
        onUpdateSettings={onAutoApply}
        onMoveDevice={vi.fn()}
        onTransferHost={vi.fn()}
        onStartMatch={vi.fn()}
      />,
    );
    expect(onAutoApply).toHaveBeenCalledWith({ houseRulesText: 'Vale gíria\nSem diminutivo' });

    // Resetting house rules restores default and clears localStorage
    fireEvent.click(screen.getByTestId('host-tab-options'));
    fireEvent.click(screen.getByTestId('btn-reset-house-rules'));
    expect(window.localStorage.getItem('vibe_foco_house_rules_v1')).toBeNull();
    second.unmount();

    // 4. TvLobby renders custom rules (1 bullet per line) and hides footer when empty
    const tvCustom = render(
      <TvLobby
        snapshot={baseSnapshot({
          settings: {
            roundDurationSeconds: 120,
            selectedImageIds: ['img-1'],
            showRulesReminder: true,
            houseRulesText: 'Vale gíria\nProibido plural',
          },
        })}
      />,
    );
    const rulesBar = screen.getByTestId('tv-lobby-house-rules');
    expect(rulesBar).toHaveTextContent('• Vale gíria');
    expect(rulesBar).toHaveTextContent('• Proibido plural');
    tvCustom.unmount();

    render(
      <TvLobby
        snapshot={baseSnapshot({
          settings: {
            roundDurationSeconds: 120,
            selectedImageIds: ['img-1'],
            showRulesReminder: true,
            houseRulesText: '   ',
          },
        })}
      />,
    );
    expect(screen.queryByTestId('tv-lobby-house-rules')).not.toBeInTheDocument();
  });

  it('restores Host house rules to Admin defaultHouseRulesText and lets Admin edit/save/reset DefaultRoomSettingsPanel', async () => {
    window.localStorage.clear();
    window.localStorage.setItem('vibe_foco_host_lobby_tour_seen_v1', '1');
    window.localStorage.setItem('vibe_foco_house_rules_v1', 'Regra local antiga');

    const onUpdateSettings = vi.fn();
    const host = render(
      <HostLobbyControls
        snapshot={baseSnapshot({
          viewerRole: 'HOST',
          selfDeviceId: 'dev_1',
          code: 'ADM001',
          defaultHouseRulesText: 'Regra oficial do Admin',
          settings: {
            roundDurationSeconds: 90,
            selectedImageIds: ['img-1'],
            showRulesReminder: true,
            houseRulesText: 'Regra oficial do Admin',
          },
        })}
        onUpdateTeam={vi.fn()}
        onUpdateSettings={onUpdateSettings}
        onMoveDevice={vi.fn()}
        onTransferHost={vi.fn()}
        onStartMatch={vi.fn()}
      />,
    );

    // Auto-applied localStorage override because room started at Admin default
    expect(onUpdateSettings).toHaveBeenCalledWith({ houseRulesText: 'Regra local antiga' });

    // Clicking "Restaurar padrão" restores to Admin default (not hardcoded factory default) and clears localStorage
    fireEvent.click(screen.getByTestId('host-tab-options'));
    fireEvent.click(screen.getByTestId('btn-reset-house-rules'));
    expect(onUpdateSettings).toHaveBeenLastCalledWith({ houseRulesText: 'Regra oficial do Admin' });
    expect(window.localStorage.getItem('vibe_foco_house_rules_v1')).toBeNull();
    host.unmount();

    // Admin DefaultRoomSettingsPanel: live preview, save PUT, reset POST
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === '/admin/api/defaults' && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body));
        return { ok: true, json: async () => ({ ok: true, defaults: body }) } as Response;
      }
      if (url === '/admin/api/defaults/reset' && init?.method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            ok: true,
            defaults: {
              houseRulesText: 'Linha fábrica',
              showRulesReminder: true,
              roundDurationSeconds: 120,
              scoringMode: 'total_points',
              wordScoringMode: 'standard_1_0',
              votingModeEnabled: false,
              whereIsThreshold: 2,
              showTeamWordsInVotingMode: false,
              allowedLetters: [...DEFAULT_DRAW_ALPHABET],
            },
          }),
        } as Response;
      }
      return { ok: false, json: async () => ({}) } as Response;
    });
    vi.stubGlobal('fetch', fetchMock);

    try {
      const onSaved = vi.fn();
      const onFeedback = vi.fn();
      render(
        <DefaultRoomSettingsPanel
          defaults={{
            houseRulesText: 'Regra inicial',
            showRulesReminder: true,
            roundDurationSeconds: 120,
            scoringMode: 'total_points',
            wordScoringMode: 'standard_1_0',
            votingModeEnabled: false,
            whereIsThreshold: 2,
            showTeamWordsInVotingMode: false,
            allowedLetters: [...DEFAULT_DRAW_ALPHABET],
          }}
          factoryDefaults={{
            houseRulesText: 'Linha fábrica',
            showRulesReminder: true,
            roundDurationSeconds: 120,
            scoringMode: 'total_points',
            wordScoringMode: 'standard_1_0',
            votingModeEnabled: false,
            whereIsThreshold: 2,
            showTeamWordsInVotingMode: false,
            allowedLetters: [...DEFAULT_DRAW_ALPHABET],
          }}
          onSaved={onSaved}
          onFeedback={onFeedback}
        />,
      );

      fireEvent.change(screen.getByTestId('admin-default-house-rules'), {
        target: { value: 'Vale tudo\nSem repetir' },
      });
      expect(screen.getByTestId('admin-default-rules-preview')).toHaveTextContent('Vale tudo');
      expect(screen.getByTestId('admin-default-rules-preview')).toHaveTextContent('Sem repetir');

      fireEvent.click(screen.getByTestId('admin-default-duration-90'));
      fireEvent.click(screen.getByTestId('admin-default-scoring-round_wins'));
      fireEvent.click(screen.getByTestId('admin-default-word-scoring-classic_5_1'));
      fireEvent.click(screen.getByTestId('admin-default-voting-mode'));
      fireEvent.click(screen.getByTestId('admin-default-where-is-3'));
      // Exclude disliked letters Z and V in Admin defaults
      fireEvent.click(screen.getByTestId('admin-default-letter-Z'));
      fireEvent.click(screen.getByTestId('admin-default-letter-V'));
      expect(screen.getByTestId('admin-default-letter-count')).toHaveTextContent('21/26');
      fireEvent.click(screen.getByTestId('btn-admin-save-defaults'));

      const expectedLettersWithoutZV = DEFAULT_DRAW_ALPHABET.filter((l) => l !== 'Z' && l !== 'V');
      await waitFor(() => {
        expect(onSaved).toHaveBeenCalledWith({
          houseRulesText: 'Vale tudo\nSem repetir',
          showRulesReminder: true,
          roundDurationSeconds: 90,
          scoringMode: 'round_wins',
          wordScoringMode: 'classic_5_1',
          votingModeEnabled: true,
          whereIsThreshold: 3,
          showTeamWordsInVotingMode: false,
          allowedLetters: expectedLettersWithoutZV,
        });
      });

      fireEvent.click(screen.getByTestId('btn-admin-reset-defaults'));
      await waitFor(() => {
        expect(onSaved).toHaveBeenLastCalledWith({
          houseRulesText: 'Linha fábrica',
          showRulesReminder: true,
          roundDurationSeconds: 120,
          scoringMode: 'total_points',
          wordScoringMode: 'standard_1_0',
          votingModeEnabled: false,
          whereIsThreshold: 2,
          showTeamWordsInVotingMode: false,
          allowedLetters: [...DEFAULT_DRAW_ALPHABET],
        });
      });
    } finally {
      vi.unstubAllGlobals();
    }

    // HostLobbyControls LetterPoolPicker: toggles individual letters, applies Sem difíceis preset, and locks last active letter
    const onHostUpdateSettings = vi.fn();
    const hostLetters = render(
      <HostLobbyControls
        snapshot={baseSnapshot({
          viewerRole: 'HOST',
          selfDeviceId: 'dev_1',
          settings: {
            roundDurationSeconds: 120,
            selectedImageIds: ['img-1'],
            showRulesReminder: true,
            allowedLetters: ['A', 'Z'],
          },
        })}
        onUpdateTeam={vi.fn()}
        onUpdateSettings={onHostUpdateSettings}
        onMoveDevice={vi.fn()}
        onTransferHost={vi.fn()}
        onStartMatch={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId('host-tab-options'));
    fireEvent.click(screen.getByTestId('btn-word-scoring-mode-classic_5_1'));
    expect(onHostUpdateSettings).toHaveBeenCalledWith({ wordScoringMode: 'classic_5_1' });
    fireEvent.click(screen.getByTestId('host-letter-Z'));
    expect(onHostUpdateSettings).toHaveBeenCalledWith({ allowedLetters: ['A'] });
    fireEvent.click(screen.getByTestId('host-preset-easy'));
    expect(onHostUpdateSettings).toHaveBeenCalledWith({ allowedLetters: [...EASY_DRAW_ALPHABET] });
    hostLetters.unmount();

    // Last single remaining letter button MUST be disabled to prevent empty pool
    const singleLetter = render(
      <HostLobbyControls
        snapshot={baseSnapshot({
          viewerRole: 'HOST',
          selfDeviceId: 'dev_1',
          settings: {
            roundDurationSeconds: 120,
            selectedImageIds: ['img-1'],
            showRulesReminder: true,
            allowedLetters: ['A'],
          },
        })}
        onUpdateTeam={vi.fn()}
        onUpdateSettings={vi.fn()}
        onMoveDevice={vi.fn()}
        onTransferHost={vi.fn()}
        onStartMatch={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByTestId('host-tab-options'));
    expect(screen.getByTestId('host-letter-A')).toBeDisabled();
    singleLetter.unmount();
  });

  it('renders Collective Voting Mode UI on TV (anonymous + pins), MobileVotingScreen (voter/author/locating/host edit), and enforces 3-device/2:1 eligibility in HostLobbyControls', async () => {
    window.localStorage.setItem('vibe_foco_host_lobby_tour_seen_v1', '1');

    // 1. HostLobbyControls blocks Start when votingModeEnabled with only 2 devices
    const lobby = render(
      <HostLobbyControls
        snapshot={baseSnapshot({
          viewerRole: 'HOST',
          selfDeviceId: 'dev_1',
          settings: {
            roundDurationSeconds: 120,
            selectedImageIds: ['img-1'],
            showRulesReminder: true,
            votingModeEnabled: true,
            whereIsThreshold: 2,
            showTeamWordsInVotingMode: false,
          },
        })}
        onUpdateTeam={vi.fn()}
        onUpdateSettings={vi.fn()}
        onMoveDevice={vi.fn()}
        onTransferHost={vi.fn()}
        onStartMatch={vi.fn()}
      />,
    );
    expect(screen.getByTestId('btn-host-start-match')).toBeDisabled();
    expect(screen.getByTestId('host-start-blocked-reason')).toHaveTextContent(/3 aparelhos/);
    lobby.unmount();

    // 2. TvReview renders TvVotingView with anonymous pins (guess + author) and zero team names
    const votingSnap = baseSnapshot({
      phase: 'REVIEW',
      settings: {
        roundDurationSeconds: 120,
        selectedImageIds: ['img-1'],
        showRulesReminder: true,
        votingModeEnabled: true,
        whereIsThreshold: 2,
      },
      currentRound: {
        roundNumber: 1,
        letter: 'A',
        imageId: 'img-1',
        imageUrl: '/api/images/img-1',
        durationMs: 120_000,
        remainingMs: 0,
        phaseEndsAt: null,
        wordCountA: 1,
        wordCountB: 1,
        wordsA: [],
        wordsB: [],
        graceSubmittedDeviceIds: [],
        triagePair: null,
        triageRemainingCount: 0,
        reviewCursor: null,
        scoring: null,
        letterRollNonce: 1,
        imageRollNonce: 1,
        voting: {
          currentIndex: 0,
          totalWords: 2,
          currentWordId: 'w1',
          currentWordText: 'abacaxi',
          wasCorrected: false,
          subPhase: 'VOTING',
          isAuthor: false,
          canVote: true,
          myVote: null,
          hasPlacedPin: false,
          eligibleCount: 3,
          votedCount: 1,
          approveCount: 1,
          rejectCount: 0,
          whereIsCount: 1,
          whereIsThreshold: 2,
          whereIsUsed: false,
          hostEditing: false,
          elapsedVotingMs: 2000,
          votingResumedAt: Date.now(),
          earlyMajorityDelayMs: 10_000,
          hardTimeoutMs: 30_000,
          subPhaseEndsAt: null,
          revealedPins: [
            { x: 0.25, y: 0.35, kind: 'guess' },
            { x: 0.7, y: 0.6, kind: 'author' },
          ],
          authorTimedOut: false,
          lastVerdict: null,
          decidedWords: [],
        },
      },
    });

    const tv = render(<TvReview snapshot={votingSnap} emotes={[]} />);
    expect(screen.getByTestId('tv-voting-view')).toBeInTheDocument();
    expect(screen.getByTestId('tv-voting-current-word')).toHaveTextContent('abacaxi');
    expect(screen.getByTestId('tv-pin-guess')).toBeInTheDocument();
    expect(screen.getByTestId('tv-pin-author')).toBeInTheDocument();
    expect(screen.queryByText('Equipe Turquesa')).not.toBeInTheDocument();
    tv.unmount();

    // 3. MobileVotingScreen for eligible voter -> 3 big buttons + emotes
    const onCastVote = vi.fn(async () => null);
    const onSendEmote = vi.fn(async () => null);
    const voterView = render(
      <MobileVotingScreen
        snapshot={votingSnap}
        isHost={false}
        onCastVote={onCastVote}
        onPlacePin={vi.fn(async () => null)}
        onSetEditing={vi.fn(async () => null)}
        onCorrectWord={vi.fn(async () => ({}))}
        onForceClose={vi.fn(async () => null)}
        onSendEmote={onSendEmote}
      />,
    );
    fireEvent.click(screen.getByTestId('btn-vote-approve'));
    await waitFor(() => expect(onCastVote).toHaveBeenCalledWith('w1', 'approve'));
    fireEvent.click(screen.getByTestId('btn-vote-where-is'));
    await waitFor(() => expect(onCastVote).toHaveBeenCalledWith('w1', 'where_is'));
    voterView.unmount();

    // 4. MobileVotingScreen for author -> vote buttons locked with disguise prompt
    const authorSnap = {
      ...votingSnap,
      currentRound: {
        ...votingSnap.currentRound!,
        voting: {
          ...votingSnap.currentRound!.voting!,
          isAuthor: true,
          canVote: false,
        },
      },
    };
    const authorView = render(
      <MobileVotingScreen
        snapshot={authorSnap}
        isHost={true}
        onCastVote={vi.fn(async () => null)}
        onPlacePin={vi.fn(async () => null)}
        onSetEditing={vi.fn(async () => null)}
        onCorrectWord={vi.fn(async () => ({}))}
        onForceClose={vi.fn(async () => null)}
        onSendEmote={vi.fn(async () => null)}
      />,
    );
    expect(screen.getByTestId('mobile-voting-author-locked')).toHaveTextContent(/disfarce/i);
    expect(screen.queryByTestId('btn-vote-approve')).not.toBeInTheDocument();
    expect(screen.getByTestId('btn-voting-host-edit')).toBeInTheDocument();
    authorView.unmount();
  });

  it('exercises MobileVotingScreen LOCATING pin tap, Host live correction & force close, VERDICT banners, emotes cooldown, and TvVotingView sub-phases', async () => {
    const baseVotingRound = {
      roundNumber: 1,
      letter: 'A',
      imageId: 'img-1',
      imageUrl: '/api/images/img-1',
      durationMs: 120_000,
      remainingMs: 0,
      phaseEndsAt: null,
      wordCountA: 2,
      wordCountB: 1,
      wordsA: [],
      wordsB: [],
      graceSubmittedDeviceIds: [],
      triagePair: null,
      triageRemainingCount: 0,
      reviewCursor: null,
      scoring: null,
      letterRollNonce: 1,
      imageRollNonce: 1,
      voting: {
        currentIndex: 1,
        totalWords: 3,
        currentWordId: 'w2',
        currentWordText: 'abacaxi',
        wasCorrected: true,
        subPhase: 'LOCATING' as const,
        isAuthor: true,
        canVote: false,
        myVote: null,
        hasPlacedPin: false,
        eligibleCount: 3,
        votedCount: 1,
        approveCount: 1,
        rejectCount: 0,
        whereIsCount: 0,
        whereIsThreshold: 2,
        whereIsUsed: true,
        hostEditing: false,
        elapsedVotingMs: 4000,
        votingResumedAt: null,
        earlyMajorityDelayMs: 10_000,
        hardTimeoutMs: 30_000,
        subPhaseEndsAt: Date.now() + 12_000,
        revealedPins: [],
        authorTimedOut: false,
        lastVerdict: null,
        decidedWords: [
          { id: 'w0', text: 'anel', status: 'APPROVED' as const },
          { id: 'w1', text: 'azul', status: 'BLOCKED' as const },
        ],
      },
    };

    // 1. MobileVotingScreen LOCATING: author taps image -> normalized (x, y) sent to onPlacePin + ★ local pin
    const onPlacePin = vi.fn(async () => null);
    const onSetEditing = vi.fn(async () => null);
    const onCorrectWord = vi.fn(async () => ({}));
    const onForceClose = vi.fn(async () => null);
    const onSendEmote = vi.fn(async () => null);

    const locSnap = baseSnapshot({ phase: 'REVIEW', currentRound: baseVotingRound });
    const locRender = render(
      <MobileVotingScreen
        snapshot={locSnap}
        isHost={true}
        onCastVote={vi.fn(async () => null)}
        onPlacePin={onPlacePin}
        onSetEditing={onSetEditing}
        onCorrectWord={onCorrectWord}
        onForceClose={onForceClose}
        onSendEmote={onSendEmote}
      />,
    );

    const locateImg = screen.getByTestId('voting-locate-image');
    vi.spyOn(locateImg, 'getBoundingClientRect').mockReturnValue({
      left: 100,
      top: 50,
      width: 200,
      height: 150,
      right: 300,
      bottom: 200,
      x: 100,
      y: 50,
      toJSON: () => ({}),
    });
    fireEvent.click(locateImg, { clientX: 180, clientY: 125 });
    await waitFor(() => expect(onPlacePin).toHaveBeenCalledWith('w2', 0.4, 0.5));
    expect(screen.getByTestId('voting-local-pin')).toHaveTextContent('★');

    // Live edit button MUST NOT be shown during LOCATING (prevents LOCATING timer conflict)
    expect(screen.queryByTestId('btn-voting-host-edit')).not.toBeInTheDocument();

    // Force close & emote with cooldown work during LOCATING
    fireEvent.click(screen.getByTestId('btn-voting-host-force-close'));
    await waitFor(() => expect(onForceClose).toHaveBeenCalledWith('w2'));
    fireEvent.click(screen.getByTestId('voting-emote-fire'));
    await waitFor(() => expect(onSendEmote).toHaveBeenCalledWith('fire'));
    fireEvent.click(screen.getByTestId('voting-emote-clown'));
    expect(onSendEmote).toHaveBeenCalledTimes(1); // blocked during 1.2s cooldown
    locRender.unmount();

    // 1b. Host live correction in subPhase='VOTING': open -> invalid letter rejected -> valid word saved (via form submit)
    const votingSnap = baseSnapshot({
      phase: 'REVIEW',
      currentRound: {
        ...baseVotingRound,
        voting: {
          ...baseVotingRound.voting,
          subPhase: 'VOTING' as const,
        },
      },
    });
    const hostEditRender = render(
      <MobileVotingScreen
        snapshot={votingSnap}
        isHost={true}
        onCastVote={vi.fn(async () => null)}
        onPlacePin={onPlacePin}
        onSetEditing={onSetEditing}
        onCorrectWord={onCorrectWord}
        onForceClose={onForceClose}
        onSendEmote={onSendEmote}
      />,
    );
    fireEvent.click(screen.getByTestId('btn-voting-host-edit'));
    await waitFor(() => expect(onSetEditing).toHaveBeenCalledWith(true));
    fireEvent.change(screen.getByTestId('input-voting-host-correction'), { target: { value: 'bola' } });
    fireEvent.click(screen.getByTestId('btn-voting-host-save-correction'));
    expect(screen.getByTestId('voting-notice')).toHaveTextContent(/começar com/i);
    expect(onCorrectWord).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('input-voting-host-correction'), { target: { value: 'abacate' } });
    fireEvent.click(screen.getByTestId('btn-voting-host-save-correction'));
    await waitFor(() => expect(onCorrectWord).toHaveBeenCalledWith('w2', 'abacate'));
    hostEditRender.unmount();

    // 2. TvVotingView in LOCATING -> authorTimedOut + hostEditing -> VERDICT (tie approve & reject) + performanceMode
    const tvLoc = render(<TvReview snapshot={locSnap} emotes={[]} performanceMode={true} />);
    expect(screen.getByTestId('tv-voting-locating-banner')).toBeInTheDocument();
    expect(screen.getByText('anel')).toBeInTheDocument();
    expect(screen.getByText('azul')).toBeInTheDocument();
    tvLoc.unmount();

    const timedOutSnap = baseSnapshot({
      phase: 'REVIEW',
      currentRound: {
        ...baseVotingRound,
        voting: {
          ...baseVotingRound.voting,
          subPhase: 'VOTING',
          authorTimedOut: true,
          hostEditing: true,
          revealedPins: [{ x: 0.5, y: 0.5, kind: 'author' }],
        },
      },
    });
    const tvTimedOut = render(<TvReview snapshot={timedOutSnap} emotes={[]} performanceMode={true} />);
    expect(screen.getByTestId('tv-voting-author-timeout')).toBeInTheDocument();
    expect(screen.getByTestId('tv-voting-host-editing')).toBeInTheDocument();
    // Performance mode omits animate-ping ripple
    expect(screen.getByTestId('tv-pin-author').querySelector('.animate-ping')).toBeNull();
    tvTimedOut.unmount();

    const verdictSnap = baseSnapshot({
      phase: 'REVIEW',
      currentRound: {
        ...baseVotingRound,
        voting: {
          ...baseVotingRound.voting,
          subPhase: 'VERDICT',
          lastVerdict: { status: 'APPROVED', approveCount: 2, rejectCount: 2 },
        },
      },
    });
    const tvVerdict = render(<TvReview snapshot={verdictSnap} emotes={[]} />);
    expect(screen.getByTestId('tv-voting-verdict')).toHaveTextContent(/APROVADA/i);
    expect(screen.getByTestId('tv-voting-verdict')).toHaveTextContent(/empate aprova/i);
    tvVerdict.unmount();

    const mobVerdict = render(
      <MobileVotingScreen
        snapshot={{
          ...verdictSnap,
          currentRound: {
            ...verdictSnap.currentRound!,
            voting: {
              ...verdictSnap.currentRound!.voting!,
              lastVerdict: { status: 'BLOCKED', approveCount: 1, rejectCount: 2 },
            },
          },
        }}
        isHost={false}
        onCastVote={vi.fn(async () => null)}
        onPlacePin={vi.fn(async () => null)}
        onSetEditing={vi.fn(async () => null)}
        onCorrectWord={vi.fn(async () => ({}))}
        onForceClose={vi.fn(async () => null)}
        onSendEmote={vi.fn(async () => null)}
      />,
    );
    expect(screen.getByTestId('mobile-voting-verdict')).toHaveTextContent(/REPROVADA/i);
    mobVerdict.unmount();
  });

  it('preserves another Host custom house rules on host transfer, saves on blur, validates 2:1 voting ratio in HostLobbyControls, and shows Voting Mode hidden-words banner in MobileRoundPlay', () => {
    window.localStorage.clear();
    window.localStorage.setItem('vibe_foco_host_lobby_tour_seen_v1', '1');
    window.localStorage.setItem('vibe_foco_house_rules_v1', 'Minha regra antiga');

    // Room already has another Host's custom rules (different from defaultHouseRulesText) -> MUST NOT overwrite!
    const onUpdateSettings = vi.fn();
    const transfer = render(
      <HostLobbyControls
        snapshot={baseSnapshot({
          viewerRole: 'HOST',
          selfDeviceId: 'dev_1',
          code: 'XFER01',
          defaultHouseRulesText: 'Padrão Admin',
          settings: {
            roundDurationSeconds: 120,
            selectedImageIds: ['img-1'],
            showRulesReminder: true,
            houseRulesText: 'Regras de outro anfitrião',
            votingModeEnabled: true,
            whereIsThreshold: 2,
          },
          devices: [
            { id: 'd1', iconId: 'fox', playerNames: ['A'], teamId: 'A', connected: true, joinedAt: 1, lastSeenAt: 1 },
            { id: 'd2', iconId: 'cat', playerNames: ['B1', 'B2', 'B3'], teamId: 'A', connected: true, joinedAt: 2, lastSeenAt: 2 },
            { id: 'd3', iconId: 'dog', playerNames: ['C'], teamId: 'B', connected: true, joinedAt: 3, lastSeenAt: 3 },
          ],
        })}
        onUpdateTeam={vi.fn()}
        onUpdateSettings={onUpdateSettings}
        onMoveDevice={vi.fn()}
        onTransferHost={vi.fn()}
        onStartMatch={vi.fn()}
      />,
    );

    // Did NOT overwrite the room's custom rules with localStorage
    expect(onUpdateSettings).not.toHaveBeenCalled();

    // 3:1 ratio blocks start match
    expect(screen.getByTestId('btn-host-start-match')).toBeDisabled();
    expect(screen.getByTestId('host-start-blocked-reason')).toHaveTextContent(/2:1/);

    // Editing rules and blurring saves automatically
    fireEvent.click(screen.getByTestId('host-tab-options'));
    const textarea = screen.getByTestId('input-house-rules');
    fireEvent.change(textarea, { target: { value: 'Salvo no blur' } });
    fireEvent.blur(textarea);
    expect(onUpdateSettings).toHaveBeenCalledWith({ houseRulesText: 'Salvo no blur' });
    transfer.unmount();

    // MobileRoundPlay displays hidden-teammates banner & own-vs-team counter in Voting Mode
    const playingSnap = baseSnapshot({
      phase: 'PLAYING',
      settings: {
        roundDurationSeconds: 120,
        selectedImageIds: ['img-1'],
        showRulesReminder: true,
        votingModeEnabled: true,
        showTeamWordsInVotingMode: false,
      },
      currentRound: {
        roundNumber: 1,
        letter: 'A',
        imageId: 'img-1',
        imageUrl: '/api/images/img-1',
        durationMs: 120_000,
        remainingMs: 90_000,
        phaseEndsAt: Date.now() + 90_000,
        wordCountA: 3,
        wordCountB: 1,
        wordsA: [
          {
            id: 'w_own',
            teamId: 'A',
            deviceId: 'dev_1',
            originalText: 'abacaxi',
            displayText: 'abacaxi',
            normalizedKey: 'abacaxi',
            status: 'PENDING',
            submittedAt: 1,
            typingDurationMs: 500,
            charCount: 7,
          },
        ],
        wordsB: [],
        graceSubmittedDeviceIds: [],
        triagePair: null,
        triageRemainingCount: 0,
        reviewCursor: null,
        scoring: null,
        letterRollNonce: 1,
        imageRollNonce: 1,
      },
    });
    render(
      <MobileRoundPlay
        snapshot={playingSnap}
        teamId="A"
        isHost={true}
        onSubmitWord={vi.fn(async () => null)}
        onPause={vi.fn()}
      />,
    );
    expect(screen.getByTestId('voting-hidden-teammates-banner')).toBeInTheDocument();
    expect(screen.getByText(/1 sua\(s\) • 3 da equipe/)).toBeInTheDocument();
  });

  it('supports 3-4 teams in HostLobbyControls (add/remove/move), TvLobby, TvReview stack, and unified Round MVPs card', () => {
    const onAddTeam = vi.fn();
    const onRemoveTeam = vi.fn();
    const onMoveDevice = vi.fn();

    const fourTeamSnap = baseSnapshot({
      viewerRole: 'HOST',
      selfDeviceId: 'dev_1',
      activeTeamIds: ['A', 'B', 'C', 'D'],
      teams: {
        A: { id: 'A', name: 'Equipe A', colorId: 'teal', score: 10 },
        B: { id: 'B', name: 'Equipe B', colorId: 'tangerine', score: 10 },
        C: { id: 'C', name: 'Equipe C', colorId: 'magenta', score: 5 },
        D: { id: 'D', name: 'Equipe D', colorId: 'emerald', score: 2 },
      },
      devices: [
        { id: 'dev_1', iconId: 'fox', playerNames: ['Alice'], teamId: 'A', connected: true, joinedAt: 1, lastSeenAt: 1 },
        { id: 'dev_2', iconId: 'robot', playerNames: ['Bruno'], teamId: 'B', connected: true, joinedAt: 2, lastSeenAt: 2 },
        { id: 'dev_3', iconId: 'cat', playerNames: ['Carla'], teamId: 'C', connected: true, joinedAt: 3, lastSeenAt: 3 },
        { id: 'dev_4', iconId: 'dog', playerNames: ['Davi'], teamId: 'D', connected: true, joinedAt: 4, lastSeenAt: 4 },
      ],
    });

    const host = render(
      <HostLobbyControls
        snapshot={fourTeamSnap}
        onUpdateTeam={vi.fn()}
        onAddTeam={onAddTeam}
        onRemoveTeam={onRemoveTeam}
        onUpdateSettings={vi.fn()}
        onMoveDevice={onMoveDevice}
        onTransferHost={vi.fn()}
        onStartMatch={vi.fn()}
      />,
    );
    // At 4 teams: Add Team hidden, Remove D visible, and 1-tap move buttons for all 4 teams
    expect(screen.queryByTestId('btn-add-team')).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId('btn-remove-team'));
    expect(onRemoveTeam).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('move-dev_1-to-C'));
    expect(onMoveDevice).toHaveBeenCalledWith('dev_1', 'C');
    host.unmount();

    // TvLobby renders all 4 team quadrants
    const lobby = render(<TvLobby snapshot={fourTeamSnap} />);
    expect(screen.getByTestId('tv-lobby-team-A')).toBeInTheDocument();
    expect(screen.getByTestId('tv-lobby-team-B')).toBeInTheDocument();
    expect(screen.getByTestId('tv-lobby-team-C')).toBeInTheDocument();
    expect(screen.getByTestId('tv-lobby-team-D')).toBeInTheDocument();
    lobby.unmount();

    // TvInterRound renders unified MVPs da Rodada card with all 4 team MVPs
    const inter = render(
      <TvInterRound
        snapshot={baseSnapshot({
          ...fourTeamSnap,
          phase: 'INTER_ROUND',
          lastRoundSummary: {
            roundNumber: 1,
            letter: 'A',
            pointsA: 10,
            pointsB: 10,
            pointsByTeam: { A: 10, B: 10, C: 5, D: 2 },
            scoring: {
              annihilatedPairs: [],
              collisionGroups: [],
              uniqueWordsA: [],
              uniqueWordsB: [],
              roundPointsA: 10,
              roundPointsB: 10,
              roundPointsByTeam: { A: 10, B: 10, C: 5, D: 2 },
              roundMvpA: { deviceId: 'dev_1', scoredCount: 10 },
              roundMvpB: { deviceId: 'dev_2', scoredCount: 10 },
              roundMvpByTeam: {
                A: { deviceId: 'dev_1', scoredCount: 10 },
                B: { deviceId: 'dev_2', scoredCount: 10 },
                C: { deviceId: 'dev_3', scoredCount: 5 },
                D: { deviceId: 'dev_4', scoredCount: 2 },
              },
            },
          },
        })}
      />,
    );
    expect(screen.getByTestId('award-card-round_mvps')).toBeInTheDocument();
    expect(screen.getByText('MVPs da Rodada')).toBeInTheDocument();
    inter.unmount();
  });

  it('compensates for large client-server clock skew in TvVotingView & MobileVotingScreen, ignores redundant same-vote taps, and labels TRIAGE properly in MobileReviewPlayer', () => {
    // Simulate a TV/phone whose clock is 120 seconds ahead of the server!
    const skewedServerNow = Date.now() - 120_000;
    const skewedSnap = baseSnapshot({
      phase: 'REVIEW',
      serverNow: skewedServerNow,
      currentRound: {
        roundNumber: 1,
        letter: 'A',
        imageId: 'img-1',
        imageUrl: '/api/images/img-1',
        durationMs: 60_000,
        remainingMs: 0,
        phaseEndsAt: null,
        wordCountA: 1,
        wordCountB: 1,
        wordsA: [],
        wordsB: [],
        graceSubmittedDeviceIds: [],
        triagePair: null,
        triageRemainingCount: 0,
        reviewCursor: null,
        scoring: null,
        letterRollNonce: 1,
        imageRollNonce: 1,
        voting: {
          currentIndex: 0,
          totalWords: 2,
          currentWordId: 'w1',
          currentWordText: 'abacaxi',
          wasCorrected: false,
          subPhase: 'VOTING',
          isAuthor: false,
          canVote: true,
          myVote: 'approve',
          hasPlacedPin: false,
          eligibleCount: 3,
          votedCount: 1,
          approveCount: 1,
          rejectCount: 0,
          whereIsCount: 0,
          whereIsThreshold: 2,
          whereIsUsed: false,
          hostEditing: false,
          elapsedVotingMs: 5_000,
          votingResumedAt: skewedServerNow,
          earlyMajorityDelayMs: 10_000,
          hardTimeoutMs: 30_000,
          subPhaseEndsAt: null,
          revealedPins: [],
          authorTimedOut: false,
          lastVerdict: null,
          decidedWords: [],
        },
      },
    });

    // Without server clock sync, 120s skew would clamp voting countdown to 0s; with useServerClock it shows 25s!
    const tvSkew = render(<TvReview snapshot={skewedSnap} emotes={[]} />);
    expect(screen.getByTestId('tv-voting-view')).toHaveTextContent('25s');
    tvSkew.unmount();

    const onCastVote = vi.fn(async () => null);
    const mobSkew = render(
      <MobileVotingScreen
        snapshot={skewedSnap}
        isHost={false}
        onCastVote={onCastVote}
        onPlacePin={vi.fn(async () => null)}
        onSetEditing={vi.fn(async () => null)}
        onCorrectWord={vi.fn(async () => ({}))}
        onForceClose={vi.fn(async () => null)}
        onSendEmote={vi.fn(async () => null)}
      />,
    );
    expect(screen.getByTestId('mobile-voting-screen')).toHaveTextContent('25s');

    // Clicking already-selected 'approve' does NOT send redundant RPC; clicking 'reject' DOES
    fireEvent.click(screen.getByTestId('btn-vote-approve'));
    expect(onCastVote).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('btn-vote-reject'));
    expect(onCastVote).toHaveBeenCalledWith('w1', 'reject');
    mobSkew.unmount();

    // MobileReviewPlayer shows accurate TRIAGE heading instead of generic review text
    render(
      <MobileReviewPlayer
        snapshot={baseSnapshot({
          phase: 'TRIAGE',
          currentRound: skewedSnap.currentRound!,
        })}
        onSendEmote={vi.fn()}
      />,
    );
    expect(screen.getByText('Triagem em Andamento')).toBeInTheDocument();
  });

  it('keeps FINAL_TOUCHES inline edit input mounted in MobileReviewHost even when mobile keyboard is open', () => {
    const origVV = window.visualViewport;
    const origH = window.innerHeight;
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800 });
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: {
        width: 390,
        height: 450,
        offsetTop: 0,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
    try {
      const snap = baseSnapshot({
        phase: 'FINAL_TOUCHES',
        viewerRole: 'HOST',
        selfDeviceId: 'dev_1',
        currentRound: {
          roundNumber: 1,
          letter: 'A',
          imageId: 'img-1',
          imageUrl: '/api/images/img-1',
          durationMs: 60_000,
          remainingMs: 0,
          phaseEndsAt: null,
          wordCountA: 1,
          wordCountB: 0,
          wordsA: [
            {
              id: 'w1',
              teamId: 'A',
              deviceId: 'dev_1',
              originalText: 'abacaxi',
              displayText: 'abacaxi',
              normalizedKey: 'abacaxi',
              status: 'APPROVED',
              submittedAt: 1,
              typingDurationMs: 500,
              charCount: 7,
            },
          ],
          wordsB: [],
          graceSubmittedDeviceIds: [],
          triagePair: null,
          triageRemainingCount: 0,
          reviewCursor: null,
          scoring: null,
          letterRollNonce: 1,
          imageRollNonce: 1,
        },
      });
      render(
        <MobileReviewHost
          snapshot={snap}
          onReviewDecision={vi.fn(async () => ({ removedAsDuplicate: false }))}
          onStartScoring={vi.fn()}
        />,
      );
      expect(screen.getByTestId('host-full-word-list')).toBeInTheDocument();
      expect(screen.getByText('abacaxi')).toBeInTheDocument();
    } finally {
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: origH });
      Object.defineProperty(window, 'visualViewport', { configurable: true, value: origVV });
    }
  });

  it('selects non-overlapping magnifying lens pins (author priority + guess arrival order) and renders clear-center lenses in TvVotingView', () => {
    // Author at (0.5, 0.5) beats overlapping guess at (0.54, 0.5),
    // earlier guess at (0.2, 0.2) beats later overlapping guess at (0.24, 0.2),
    // far guess at (0.85, 0.8) is kept.
    const selected = selectNonOverlappingPins(
      [
        { x: 0.2, y: 0.2, kind: 'guess' },
        { x: 0.24, y: 0.2, kind: 'guess' },
        { x: 0.54, y: 0.5, kind: 'guess' },
        { x: 0.85, y: 0.8, kind: 'guess' },
        { x: 0.5, y: 0.5, kind: 'author' },
      ],
      4 / 3,
    );
    expect(selected.map((s) => `${s.pin.kind}:${s.pin.x},${s.pin.y}`)).toEqual([
      'author:0.5,0.5',
      'guess:0.2,0.2',
      'guess:0.85,0.8',
    ]);
    expect(selected[0]?.diameterRatio).toBe(0.18);
    expect(selected[1]?.diameterRatio).toBe(0.14);

    // TvVotingView renders clear-center 2.5x zoom lenses (no star inside author lens!)
    const votingSnap = baseSnapshot({
      phase: 'REVIEW',
      currentRound: {
        roundNumber: 1,
        letter: 'A',
        imageId: 'img-1',
        imageUrl: '/api/images/img-1',
        durationMs: 60_000,
        remainingMs: 0,
        phaseEndsAt: null,
        wordCountA: 1,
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
        voting: {
          currentIndex: 0,
          totalWords: 1,
          currentWordId: 'w1',
          currentWordText: 'abacaxi',
          wasCorrected: false,
          subPhase: 'VOTING',
          isAuthor: false,
          canVote: true,
          myVote: null,
          hasPlacedPin: false,
          eligibleCount: 2,
          votedCount: 0,
          approveCount: 0,
          rejectCount: 0,
          whereIsCount: 0,
          whereIsThreshold: 2,
          whereIsUsed: true,
          hostEditing: false,
          elapsedVotingMs: 2_000,
          votingResumedAt: Date.now(),
          earlyMajorityDelayMs: 10_000,
          hardTimeoutMs: 30_000,
          subPhaseEndsAt: null,
          revealedPins: [
            { x: 0.5, y: 0.5, kind: 'author' },
            { x: 0.15, y: 0.15, kind: 'guess' },
          ],
          authorTimedOut: false,
          lastVerdict: null,
          decidedWords: [],
        },
      },
    });
    const tv = render(<TvReview snapshot={votingSnap} emotes={[]} />);
    const authorLens = screen.getByTestId('tv-pin-author');
    const guessLens = screen.getByTestId('tv-pin-guess');
    expect(authorLens).toHaveAttribute('data-lens-zoom', '2.5');
    expect(guessLens).toHaveAttribute('data-lens-zoom', '2.5');
    expect(authorLens.textContent).toBe(''); // Zero star/icon obstructing center!
    expect(authorLens.querySelector('img')).toBeTruthy();
    expect(guessLens.querySelector('img')).toBeTruthy();
    tv.unmount();

    // Host gets Pause button in MobileVotingScreen even when locked as author
    const onPause = vi.fn();
    const lockedHostSnap = {
      ...votingSnap,
      viewerRole: 'HOST' as const,
      selfDeviceId: 'dev_1',
      currentRound: {
        ...votingSnap.currentRound!,
        voting: { ...votingSnap.currentRound!.voting!, isAuthor: true, canVote: false },
      },
    };
    const mob = render(
      <MobileVotingScreen
        snapshot={lockedHostSnap}
        isHost={true}
        onCastVote={vi.fn(async () => null)}
        onPlacePin={vi.fn(async () => null)}
        onSetEditing={vi.fn(async () => null)}
        onCorrectWord={vi.fn(async () => ({}))}
        onForceClose={vi.fn(async () => null)}
        onSendEmote={vi.fn(async () => null)}
        onPause={onPause}
      />,
    );
    fireEvent.click(screen.getByTestId('btn-voting-host-pause'));
    expect(onPause).toHaveBeenCalledTimes(1);
    mob.unmount();

    // Voting pause overlays show dedicated copy without stale "Tempo restante: 0s"
    const pausedVotingSnap = baseSnapshot({
      phase: 'PAUSED',
      currentRound: {
        ...votingSnap.currentRound!,
        pausedFromPhase: 'REVIEW',
        imageId: null,
        imageUrl: null,
        voting: null,
      },
    });
    const tvPause = render(<TvPlaying snapshot={pausedVotingSnap} />);
    expect(screen.getByTestId('tv-paused-overlay')).toHaveTextContent('VOTAÇÃO PAUSADA');
    expect(screen.getByTestId('tv-paused-overlay')).not.toHaveTextContent('Tempo restante:');
    tvPause.unmount();

    render(<MobilePauseScreen isHost={true} pausedFromPhase="REVIEW" onResume={vi.fn()} />);
    expect(screen.getByText('Votação Pausada')).toBeInTheDocument();
    expect(screen.getByTestId('btn-host-resume')).toHaveTextContent('Retomar Votação');
  });
});
