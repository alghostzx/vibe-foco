import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ClientRoomSnapshot } from '@vibe-foco/shared';
import { SheriffBadge } from './common/BrandLogo.js';
import { MobilePauseScreen } from './play/MobilePauseScreen.js';
import { MobileRoundPlay } from './play/MobileRoundPlay.js';
import { TvReview } from './tv/TvReview.js';

function makePlayingSnapshot(overrides: Partial<ClientRoomSnapshot> = {}): ClientRoomSnapshot {
  return {
    code: 'A7K9M2',
    phase: 'PLAYING',
    viewerRole: 'HOST',
    selfDeviceId: 'dev_1',
    tvConnected: true,
    hostDeviceId: 'dev_1',
    teams: {
      A: { id: 'A', name: 'Equipe Turquesa', colorId: 'teal', score: 0 },
      B: { id: 'B', name: 'Equipe Tangerina', colorId: 'tangerine', score: 0 },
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
    ],
    settings: {
      roundDurationSeconds: 120,
      selectedImageIds: ['img-1'],
      showRulesReminder: true,
    },
    availableImages: [
      { id: 'img-1', filename: '01.png', label: 'Cozinha', url: '/api/images/img-1' },
    ],
    usedLetters: ['A'],
    usedImageIds: ['img-1'],
    remainingImagesCount: 0,
    currentRound: {
      roundNumber: 1,
      letter: 'A',
      imageId: 'img-1',
      imageUrl: '/api/images/img-1',
      durationMs: 120_000,
      remainingMs: 100_000,
      phaseEndsAt: Date.now() + 100_000,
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
          status: 'PENDING',
          submittedAt: 10,
          typingDurationMs: 900,
          charCount: 7,
        },
      ],
      wordsB: [],
      graceSubmittedDeviceIds: [],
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

describe('Client UI Components', () => {
  it('renders SheriffBadge authority star for host', () => {
    render(<SheriffBadge />);
    expect(screen.getByTestId('sheriff-badge')).toBeInTheDocument();
  });

  it('hides all words on MobilePauseScreen and shows Resume only for Host', () => {
    const onResume = vi.fn();
    const { rerender } = render(<MobilePauseScreen isHost={false} onResume={onResume} />);
    expect(screen.getByText(/Jogo Pausado/i)).toBeInTheDocument();
    expect(screen.queryByTestId('btn-host-resume')).not.toBeInTheDocument();

    rerender(<MobilePauseScreen isHost={true} onResume={onResume} />);
    const btn = screen.getByTestId('btn-host-resume');
    fireEvent.click(btn);
    expect(onResume).toHaveBeenCalledTimes(1);
  });

  it('validates starting letter (accent-insensitive) and enforces grace period lock in MobileRoundPlay', async () => {
    const onSubmitWord = vi.fn(async (_text: string, _durationMs: number) => null as string | null);
    const onPause = vi.fn();
    const snap = makePlayingSnapshot();

    const { rerender } = render(
      <MobileRoundPlay
        snapshot={snap}
        teamId="A"
        isHost={true}
        onSubmitWord={onSubmitWord}
        onPause={onPause}
      />,
    );

    const input = screen.getByTestId('input-round-word') as HTMLInputElement;
    const submitBtn = screen.getByTestId('btn-submit-word');

    // Wrong starting letter blocked client-side
    fireEvent.change(input, { target: { value: 'banana' } });
    fireEvent.click(submitBtn);
    expect(onSubmitWord).not.toHaveBeenCalled();
    expect(screen.getByTestId('word-feedback')).toHaveTextContent(/começar com a letra "A"/i);

    // Accented valid word accepted
    fireEvent.change(input, { target: { value: 'árvore' } });
    fireEvent.click(submitBtn);
    await waitFor(() => expect(onSubmitWord).toHaveBeenCalledTimes(1));
    expect(onSubmitWord.mock.calls[0]![0]).toBe('árvore');

    // Entering GRACE_PERIOD with empty field locks immediately
    rerender(
      <MobileRoundPlay
        snapshot={makePlayingSnapshot({ phase: 'GRACE_PERIOD' })}
        teamId="A"
        isHost={true}
        onSubmitWord={onSubmitWord}
        onPause={onPause}
      />,
    );
    expect(screen.getByTestId('input-round-word')).toBeDisabled();
  });

  it('renders public review lists, status stamps, and floating emotes on TvReview', () => {
    const snap = makePlayingSnapshot({
      phase: 'REVIEW',
      viewerRole: 'TV',
      selfDeviceId: null,
      currentRound: {
        ...makePlayingSnapshot().currentRound!,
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
            typingDurationMs: 1000,
            charCount: 7,
          },
          {
            id: 'w2',
            teamId: 'A',
            deviceId: 'dev_1',
            originalText: 'aviao',
            displayText: 'avião',
            normalizedKey: 'aviao',
            status: 'CORRECTED',
            submittedAt: 2,
            typingDurationMs: 1000,
            charCount: 5,
          },
        ],
        wordsB: [
          {
            id: 'w3',
            teamId: 'B',
            deviceId: 'dev_2',
            originalText: 'alface',
            displayText: 'alface',
            normalizedKey: 'alface',
            status: 'BLOCKED',
            submittedAt: 3,
            typingDurationMs: 1000,
            charCount: 6,
          },
        ],
        reviewCursor: { teamOrder: ['A', 'B'], teamIndex: 0, wordIndex: 0 },
      },
    });

    render(
      <TvReview
        snapshot={snap}
        emotes={[
          {
            id: 'em_1',
            emoteId: 'fire',
            emoji: '🔥',
            label: 'Genial!',
            deviceId: 'dev_2',
            iconId: 'robot',
            teamId: 'B',
            timestamp: Date.now(),
          },
        ]}
      />,
    );

    expect(screen.getByText('Aprovada')).toBeInTheDocument();
    expect(screen.getByText('Corrigida e Aprovada')).toBeInTheDocument();
    expect(screen.getByText('Bloqueada')).toBeInTheDocument();
    expect(screen.getByText('Genial!')).toBeInTheDocument();
  });
});
