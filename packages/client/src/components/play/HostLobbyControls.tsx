import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  ArrowLeftRight,
  SlidersHorizontal,
  Images,
  Check,
  UserCheck,
  Palette,
  FolderOpen,
  Folder,
  ChevronDown,
  ChevronRight,
  Layers,
  Monitor,
  Trophy,
  Zap,
  HelpCircle,
  Dices,
  RotateCcw,
  Save,
  Vote,
  AlertTriangle,
  Plus,
  Minus,
} from 'lucide-react';
import {
  buildImageVariantUrl,
  DEFAULT_HOUSE_RULES_TEXT,
  DEFAULT_WHERE_IS_THRESHOLD,
  getActiveTeamIds,
  getDeviceIcon,
  getTeamColor,
  groupImagesByCollection,
  MATCH_SCORING_MODE_OPTIONS,
  MAX_HOUSE_RULES_LENGTH,
  MAX_ROUND_SECONDS,
  MAX_TEAM_NAME_LENGTH,
  MAX_TEAMS,
  MAX_WHERE_IS_THRESHOLD,
  MIN_ROUND_SECONDS,
  MIN_TEAMS,
  MIN_WHERE_IS_THRESHOLD,
  pickAdditionalTeamConfig,
  pickTeamNamePair,
  ROUND_DURATION_PRESETS,
  TEAM_COLORS,
  TV_IMAGE_QUALITY_OPTIONS,
  validateVotingModeEligibility,
  WORD_SCORING_MODE_OPTIONS,
  type ClientRoomSnapshot,
  type MatchScoringMode,
  type TeamId,
  type TvImageQuality,
  type WordScoringMode,
} from '@vibe-foco/shared';
import { SheriffBadge } from '../common/BrandLogo.js';
import { LetterPoolPicker } from '../common/LetterPoolPicker.js';
import {
  hasSeenHostLobbyTour,
  HOST_TOUR_STEPS,
  HostLobbyTour,
  markHostLobbyTourSeen,
  type HostLobbyTab,
} from './HostLobbyTour.js';

export const HOUSE_RULES_STORAGE_KEY = 'vibe_foco_house_rules_v1';

function loadSavedHouseRules(): string | null {
  try {
    return window.localStorage.getItem(HOUSE_RULES_STORAGE_KEY);
  } catch {
    return null;
  }
}

function saveHouseRulesToStorage(text: string, defaultText: string): void {
  try {
    if (text === defaultText) {
      window.localStorage.removeItem(HOUSE_RULES_STORAGE_KEY);
    } else {
      window.localStorage.setItem(HOUSE_RULES_STORAGE_KEY, text);
    }
  } catch {
    // Ignore storage errors
  }
}

function clearSavedHouseRulesFromStorage(): void {
  try {
    window.localStorage.removeItem(HOUSE_RULES_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

interface HostLobbyControlsProps {
  snapshot: ClientRoomSnapshot;
  onUpdateTeam: (teamId: TeamId, name: string, colorId: string) => void;
  onAddTeam?: () => void;
  onRemoveTeam?: () => void;
  onUpdateSettings: (patch: {
    roundDurationSeconds?: number;
    selectedImageIds?: string[];
    showRulesReminder?: boolean;
    houseRulesText?: string;
    tvImageQuality?: TvImageQuality;
    scoringMode?: MatchScoringMode;
    wordScoringMode?: WordScoringMode;
    tvPerformanceMode?: boolean;
    votingModeEnabled?: boolean;
    whereIsThreshold?: number;
    showTeamWordsInVotingMode?: boolean;
    allowedLetters?: string[];
  }) => void;
  onMoveDevice: (deviceId: string, targetTeamId: TeamId) => void;
  onTransferHost: (targetDeviceId: string) => void;
  onStartMatch: () => void;
}

export const HostLobbyControls: React.FC<HostLobbyControlsProps> = ({
  snapshot,
  onUpdateTeam,
  onAddTeam,
  onRemoveTeam,
  onUpdateSettings,
  onMoveDevice,
  onTransferHost,
  onStartMatch,
}) => {
  const activeTeamIds = getActiveTeamIds(snapshot);
  const [teamNames, setTeamNames] = useState<Partial<Record<TeamId, string>>>(() => ({
    A: snapshot.teams.A.name,
    B: snapshot.teams.B.name,
    ...(snapshot.teams.C ? { C: snapshot.teams.C.name } : {}),
    ...(snapshot.teams.D ? { D: snapshot.teams.D.name } : {}),
  }));
  const adminDefaultHouseRules = snapshot.defaultHouseRulesText ?? DEFAULT_HOUSE_RULES_TEXT;
  const serverHouseRules = snapshot.settings.houseRulesText ?? adminDefaultHouseRules;
  const [houseRulesDraft, setHouseRulesDraft] = useState(serverHouseRules);
  const [rulesSavedFlash, setRulesSavedFlash] = useState(false);
  const autoAppliedRulesRoomRef = useRef<string | null>(null);
  const [tab, setTab] = useState<HostLobbyTab>('teams');
  const [tourStep, setTourStep] = useState<number | null>(() =>
    hasSeenHostLobbyTour() ? null : 0,
  );

  // Keep team name inputs synced if updated externally, via reroll, or when C/D are added
  useEffect(() => {
    setTeamNames({
      A: snapshot.teams.A.name,
      B: snapshot.teams.B.name,
      ...(snapshot.teams.C ? { C: snapshot.teams.C.name } : {}),
      ...(snapshot.teams.D ? { D: snapshot.teams.D.name } : {}),
    });
  }, [
    snapshot.teams.A.name,
    snapshot.teams.B.name,
    snapshot.teams.C?.name,
    snapshot.teams.D?.name,
  ]);

  // Keep house rules textarea synced with room state
  useEffect(() => {
    setHouseRulesDraft(serverHouseRules);
  }, [serverHouseRules]);

  // Auto-apply saved house rules from this Host's device ONLY if the room still has the server default
  useEffect(() => {
    if (autoAppliedRulesRoomRef.current === snapshot.code) return;
    autoAppliedRulesRoomRef.current = snapshot.code;
    const saved = loadSavedHouseRules();
    if (saved === null || saved === adminDefaultHouseRules) return;
    const roomStillDefault =
      snapshot.settings.houseRulesText === undefined ||
      snapshot.settings.houseRulesText === adminDefaultHouseRules;
    if (roomStillDefault) {
      setHouseRulesDraft(saved);
      onUpdateSettings({ houseRulesText: saved });
    }
  }, [snapshot.code, snapshot.settings.houseRulesText, adminDefaultHouseRules, onUpdateSettings]);

  const commitHouseRules = (nextText: string) => {
    const normalized = nextText.replace(/\r\n/g, '\n').slice(0, MAX_HOUSE_RULES_LENGTH);
    setHouseRulesDraft(normalized);
    saveHouseRulesToStorage(normalized, adminDefaultHouseRules);
    if (normalized !== serverHouseRules) {
      onUpdateSettings({ houseRulesText: normalized });
      setRulesSavedFlash(true);
      window.setTimeout(() => setRulesSavedFlash(false), 1500);
    }
  };

  const handleResetHouseRules = () => {
    clearSavedHouseRulesFromStorage();
    setHouseRulesDraft(adminDefaultHouseRules);
    onUpdateSettings({ houseRulesText: adminDefaultHouseRules });
    setRulesSavedFlash(false);
  };

  const handleRerollTeamNames = () => {
    const pair = pickTeamNamePair();
    const nextNames: Partial<Record<TeamId, string>> = {
      A: pair.teamA,
      B: pair.teamB,
    };
    const usedNames = [pair.teamA, pair.teamB];
    const usedColors = activeTeamIds
      .map((tid) => snapshot.teams[tid]?.colorId)
      .filter((c): c is string => Boolean(c));

    onUpdateTeam('A', pair.teamA, snapshot.teams.A.colorId);
    onUpdateTeam('B', pair.teamB, snapshot.teams.B.colorId);

    for (const extraId of activeTeamIds.slice(2)) {
      const team = snapshot.teams[extraId];
      if (!team) continue;
      const picked = pickAdditionalTeamConfig(pair.vibe, usedNames, usedColors);
      usedNames.push(picked.name);
      nextNames[extraId] = picked.name;
      onUpdateTeam(extraId, picked.name, team.colorId);
    }
    setTeamNames(nextNames);
  };

  const isTourActive = tourStep !== null;
  const activeTourSpec = tourStep !== null ? HOST_TOUR_STEPS[tourStep] ?? null : null;

  const handleSelectTab = (nextTab: HostLobbyTab) => {
    setTab(nextTab);
    if (tourStep !== null) {
      const matchingIndex = HOST_TOUR_STEPS.findIndex((s) => s.id === nextTab);
      if (matchingIndex >= 0) {
        setTourStep(matchingIndex);
      }
    }
  };

  const handleTourNext = () => {
    if (tourStep === null) return;
    if (tourStep + 1 < HOST_TOUR_STEPS.length) {
      const nextIdx = tourStep + 1;
      const nextSpec = HOST_TOUR_STEPS[nextIdx]!;
      setTab(nextSpec.id);
      setTourStep(nextIdx);
      return;
    }
    markHostLobbyTourSeen();
    setTourStep(null);
  };

  const handleTourSkip = () => {
    markHostLobbyTourSeen();
    setTourStep(null);
  };

  const handleReopenTour = () => {
    setTab('teams');
    setTourStep(0);
  };

  const collections = useMemo(
    () => groupImagesByCollection(snapshot.availableImages),
    [snapshot.availableImages],
  );
  const [expandedCollections, setExpandedCollections] = useState<Record<string, boolean>>({});

  const hasEmptyActiveTeam = activeTeamIds.some(
    (tid) =>
      snapshot.devices
        .filter((d) => d.teamId === tid)
        .reduce((sum, d) => sum + d.playerNames.length, 0) < 1,
  );

  const availableImageIdSet = useMemo(
    () => new Set(snapshot.availableImages.map((img) => img.id)),
    [snapshot.availableImages],
  );
  const selectedImages = new Set(
    snapshot.settings.selectedImageIds.filter((id) => availableImageIdSet.has(id)),
  );
  const votingModeEnabled = Boolean(snapshot.settings.votingModeEnabled);
  const votingEligibility = useMemo(
    () => validateVotingModeEligibility(snapshot.devices),
    [snapshot.devices],
  );
  const canStart =
    !hasEmptyActiveTeam &&
    selectedImages.size >= 1 &&
    (!votingModeEnabled || votingEligibility.eligible);
  const effectivePerfMode =
    snapshot.settings.tvPerformanceMode ?? Boolean(snapshot.tvAutoPerformanceMode);
  const isAutoDetectedSmartTv =
    snapshot.settings.tvPerformanceMode === undefined && Boolean(snapshot.tvAutoPerformanceMode);

  const toggleImage = (id: string) => {
    const next = new Set(selectedImages);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onUpdateSettings({ selectedImageIds: Array.from(next) });
  };

  const selectOnlyCollection = (imageIds: string[]) => {
    onUpdateSettings({ selectedImageIds: imageIds });
  };

  const toggleWholeCollection = (imageIds: string[]) => {
    const next = new Set(selectedImages);
    const allSelected = imageIds.every((id) => next.has(id));
    if (allSelected) {
      for (const id of imageIds) next.delete(id);
    } else {
      for (const id of imageIds) next.add(id);
    }
    onUpdateSettings({ selectedImageIds: Array.from(next) });
  };

  const isCollectionExpanded = (colId: string, index: number) => {
    if (colId in expandedCollections) return expandedCollections[colId]!;
    return collections.length === 1 && index === 0;
  };

  return (
    <div className={`space-y-4 ${isTourActive ? 'pb-48' : ''}`}>
      {/* Sheriff Header */}
      <div className="party-card rounded-2xl p-3.5 flex items-center justify-between gap-2 border-brand-gold/50">
        <div className="flex items-center gap-2.5 min-w-0">
          <SheriffBadge className="w-7 h-7 shrink-0" />
          <div className="min-w-0">
            <div className="font-display text-base font-bold text-brand-gold leading-tight">
              Controles do Anfitrião
            </div>
            <div className="text-[11px] text-cream/70">
              Você joga normalmente e conduz a sala
            </div>
          </div>
        </div>
        <button
          type="button"
          data-testid="btn-host-tour-open"
          onClick={handleReopenTour}
          title="Ver tutorial rápido do anfitrião"
          aria-label="Ver tutorial rápido do anfitrião"
          className="cursor-pointer rounded-xl bg-white/10 hover:bg-brand-gold/25 border border-white/15 hover:border-brand-gold/60 p-2 text-cream/80 hover:text-brand-gold transition shrink-0"
        >
          <HelpCircle className="w-4 h-4" />
        </button>
      </div>

      {/* Spotlight container: elevates tab bar + active tab content cleanly above backdrop during tutorial */}
      <div
        className={`space-y-4 ${
          isTourActive
            ? 'relative z-50 rounded-3xl p-2 -m-2 bg-plum-950/55 ring-2 ring-brand-gold shadow-[0_0_28px_rgba(250,204,21,0.3)]'
            : ''
        }`}
      >
        {/* Tabs */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-plum-950/75 border border-white/10">
          <button
            type="button"
            data-testid="host-tab-teams"
            onClick={() => handleSelectTab('teams')}
            className={`cursor-pointer rounded-xl py-2 text-xs font-bold flex items-center justify-center gap-1 transition ${
              tab === 'teams' ? 'bg-brand-gold text-plum-950' : 'text-cream/75'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            Equipes
          </button>
          <button
            type="button"
            data-testid="host-tab-options"
            onClick={() => handleSelectTab('rules')}
            className={`cursor-pointer rounded-xl py-2 text-xs font-bold flex items-center justify-center gap-1 transition ${
              tab === 'rules'
                ? 'bg-brand-gold text-plum-950'
                : activeTourSpec?.highlightNextTab === 'rules'
                  ? 'text-brand-gold ring-2 ring-brand-gold/80 bg-brand-gold/15'
                  : 'text-cream/75'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Opções
          </button>
          <button
            type="button"
            data-testid="host-tab-images"
            onClick={() => handleSelectTab('images')}
            className={`cursor-pointer rounded-xl py-2 text-xs font-bold flex items-center justify-center gap-1 transition ${
              tab === 'images'
                ? 'bg-brand-gold text-plum-950'
                : activeTourSpec?.highlightNextTab === 'images'
                  ? 'text-brand-gold ring-2 ring-brand-gold/80 bg-brand-gold/15'
                  : 'text-cream/75'
            }`}
          >
            <Images className="w-3.5 h-3.5" />
            Imagens ({selectedImages.size})
          </button>
        </div>

      {tab === 'teams' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 px-1 flex-wrap">
            <span className="text-xs font-bold text-cream/75">
              Equipes ({activeTeamIds.length}/{MAX_TEAMS})
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {onAddTeam && activeTeamIds.length < MAX_TEAMS && (
                <button
                  type="button"
                  data-testid="btn-add-team"
                  onClick={onAddTeam}
                  className="cursor-pointer inline-flex items-center gap-1 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400/55 px-2.5 py-1.5 text-xs font-bold text-emerald-100 transition"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Adicionar Equipe
                </button>
              )}
              {onRemoveTeam && activeTeamIds.length > MIN_TEAMS && (
                <button
                  type="button"
                  data-testid="btn-remove-team"
                  onClick={onRemoveTeam}
                  title={`Remover ${snapshot.teams[activeTeamIds[activeTeamIds.length - 1]!]?.name ?? 'última equipe'} e redistribuir jogadores`}
                  className="cursor-pointer inline-flex items-center gap-1 rounded-xl bg-red-500/20 hover:bg-red-500/35 border border-red-400/50 px-2.5 py-1.5 text-xs font-bold text-red-100 transition"
                >
                  <Minus className="w-3.5 h-3.5" />
                  Remover {activeTeamIds[activeTeamIds.length - 1]}
                </button>
              )}
              <button
                type="button"
                data-testid="btn-reroll-team-names"
                onClick={handleRerollTeamNames}
                className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-brand-magenta/25 hover:bg-brand-magenta/40 border border-brand-magenta/55 px-2.5 py-1.5 text-xs font-bold text-pink-100 transition"
              >
                <Dices className="w-3.5 h-3.5" />
                Sortear nomes
              </button>
            </div>
          </div>

          {/* Edit Teams */}
          {activeTeamIds.map((tid) => {
            const team = snapshot.teams[tid];
            if (!team) return null;
            const otherColors = new Set(
              activeTeamIds
                .filter((id) => id !== tid)
                .map((id) => snapshot.teams[id]?.colorId)
                .filter((c): c is string => Boolean(c)),
            );
            const localName = teamNames[tid] ?? team.name;

            return (
              <div key={tid} data-testid={`host-team-card-${tid}`} className="party-card rounded-2xl p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-display font-bold uppercase tracking-wider text-cream/65 shrink-0">
                    Eq. {tid}
                  </span>
                  <input
                    type="text"
                    value={localName}
                    maxLength={MAX_TEAM_NAME_LENGTH}
                    onChange={(e) =>
                      setTeamNames((prev) => ({ ...prev, [tid]: e.target.value }))
                    }
                    onBlur={() => {
                      const trimmed = localName.trim();
                      if (!trimmed) {
                        setTeamNames((prev) => ({ ...prev, [tid]: team.name }));
                      } else if (trimmed !== team.name) {
                        onUpdateTeam(tid, trimmed, team.colorId);
                      }
                    }}
                    className="flex-1 min-w-0 rounded-xl bg-plum-950/80 border border-white/20 px-3 py-2 text-sm font-bold text-cream"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {TEAM_COLORS.map((col) => {
                    const disabled = otherColors.has(col.id);
                    const active = col.id === team.colorId;
                    return (
                      <button
                        key={col.id}
                        type="button"
                        disabled={disabled}
                        title={col.name}
                        onClick={() => onUpdateTeam(tid, localName.trim() || team.name, col.id)}
                        style={{ backgroundColor: col.primary }}
                        className={`w-7 h-7 rounded-full cursor-pointer flex items-center justify-center transition ${
                          active ? 'ring-2 ring-white scale-110' : ''
                        } ${disabled ? 'opacity-20 cursor-not-allowed' : ''}`}
                      >
                        {active && <Check className="w-4 h-4 text-white" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Move Devices Between Teams & Transfer Host */}
          <div className="party-card rounded-2xl p-4 space-y-2.5">
            <h3 className="font-display text-base font-bold text-cream">
              Aparelhos na Sala ({snapshot.devices.length})
            </h3>
            {snapshot.devices.map((dev) => {
              const icon = getDeviceIcon(dev.iconId);
              const devTeam = snapshot.teams[dev.teamId] ?? snapshot.teams.A;
              const palette = getTeamColor(devTeam.colorId);
              const isSelf = dev.id === snapshot.selfDeviceId;
              const singleOtherTeam =
                activeTeamIds.length === 2
                  ? activeTeamIds.find((id) => id !== dev.teamId) ?? 'B'
                  : null;
              return (
                <div
                  key={dev.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-plum-950/70 px-3 py-2 border border-white/10"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xl">{icon.emoji}</span>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-cream truncate">
                        {dev.playerNames.join(' & ')}
                      </div>
                      <div className="text-[11px] font-bold truncate" style={{ color: palette.secondary }}>
                        {devTeam.name}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {singleOtherTeam ? (
                      <button
                        type="button"
                        onClick={() => onMoveDevice(dev.id, singleOtherTeam)}
                        title={`Mover para ${snapshot.teams[singleOtherTeam]?.name ?? singleOtherTeam}`}
                        className="cursor-pointer rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-xs font-bold text-cream flex items-center gap-1"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        Mover
                      </button>
                    ) : (
                      <div className="flex items-center gap-1">
                        {activeTeamIds.map((targetId) => {
                          const targetTeam = snapshot.teams[targetId];
                          if (!targetTeam) return null;
                          const targetPal = getTeamColor(targetTeam.colorId);
                          const isCurrent = dev.teamId === targetId;
                          return (
                            <button
                              key={targetId}
                              type="button"
                              disabled={isCurrent}
                              data-testid={`move-${dev.id}-to-${targetId}`}
                              onClick={() => onMoveDevice(dev.id, targetId)}
                              title={`Mover para ${targetTeam.name}`}
                              style={{
                                backgroundColor: isCurrent ? targetPal.primary : `${targetPal.primary}28`,
                                borderColor: targetPal.primary,
                                color: isCurrent ? targetPal.textOnPrimary : '#fff',
                              }}
                              className={`w-6 h-6 rounded-md border text-[11px] font-display font-bold flex items-center justify-center transition ${
                                isCurrent ? 'ring-1 ring-white cursor-default' : 'cursor-pointer hover:brightness-125'
                              }`}
                            >
                              {targetId}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {!isSelf && dev.connected && (
                      <button
                        type="button"
                        onClick={() => onTransferHost(dev.id)}
                        title="Transferir papel de anfitrião"
                        className="cursor-pointer rounded-lg bg-brand-gold/20 hover:bg-brand-gold/30 border border-brand-gold/40 p-1.5 text-brand-gold"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'rules' && (
        <div className="party-card rounded-2xl p-4 space-y-4">
          <div>
            <label className="text-sm font-bold text-cream block mb-2">
              Duração da Rodada:{' '}
              <span className="text-brand-gold font-display text-lg">
                {snapshot.settings.roundDurationSeconds}s
              </span>
            </label>
            <div className="grid grid-cols-4 gap-2 mb-3">
              {ROUND_DURATION_PRESETS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => onUpdateSettings({ roundDurationSeconds: sec })}
                  className={`cursor-pointer rounded-xl py-2 font-display font-bold text-sm ${
                    snapshot.settings.roundDurationSeconds === sec
                      ? 'bg-brand-teal text-white'
                      : 'bg-plum-950/70 text-cream/75 border border-white/10'
                  }`}
                >
                  {sec}s
                </button>
              ))}
            </div>
            <input
              type="range"
              min={MIN_ROUND_SECONDS}
              max={MAX_ROUND_SECONDS}
              step={5}
              value={snapshot.settings.roundDurationSeconds}
              onChange={(e) =>
                onUpdateSettings({ roundDurationSeconds: Number(e.target.value) })
              }
              className="w-full accent-brand-teal"
            />
          </div>

          {/* Scoring Mode between rounds */}
          <div className="space-y-2 pt-1 border-t border-white/10">
            <div className="flex items-center gap-1.5 text-xs font-bold text-cream">
              <Trophy className="w-4 h-4 text-brand-gold shrink-0" />
              Placar entre rodadas
            </div>
            <div
              data-testid="scoring-mode-selector"
              className="grid grid-cols-2 gap-2"
            >
              {MATCH_SCORING_MODE_OPTIONS.map((opt) => {
                const active = (snapshot.settings.scoringMode ?? 'total_points') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`btn-scoring-mode-${opt.id}`}
                    onClick={() => onUpdateSettings({ scoringMode: opt.id })}
                    className={`cursor-pointer rounded-xl py-2.5 px-2 font-display font-bold text-xs transition ${
                      active
                        ? 'bg-brand-gold text-plum-950'
                        : 'bg-plum-950/70 text-cream/75 border border-white/10 hover:border-white/25'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] font-semibold text-cream/65">
              {
                MATCH_SCORING_MODE_OPTIONS.find(
                  (o) => o.id === (snapshot.settings.scoringMode ?? 'total_points'),
                )?.hint
              }
            </p>
          </div>

          {/* Per-word scoring rule (1x0 standard vs 5x1 Focus Classic) */}
          <div className="space-y-2 pt-1 border-t border-white/10">
            <div className="flex items-center gap-1.5 text-xs font-bold text-cream">
              <Trophy className="w-4 h-4 text-brand-teal shrink-0" />
              Pontuação por palavra
            </div>
            <div
              data-testid="word-scoring-mode-selector"
              className="grid grid-cols-2 gap-2"
            >
              {WORD_SCORING_MODE_OPTIONS.map((opt) => {
                const active = (snapshot.settings.wordScoringMode ?? 'standard_1_0') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`btn-word-scoring-mode-${opt.id}`}
                    onClick={() => onUpdateSettings({ wordScoringMode: opt.id })}
                    className={`cursor-pointer rounded-xl py-2.5 px-2 font-display font-bold text-xs transition ${
                      active
                        ? 'bg-brand-teal text-white'
                        : 'bg-plum-950/70 text-cream/75 border border-white/10 hover:border-white/25'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] font-semibold text-cream/65">
              {
                WORD_SCORING_MODE_OPTIONS.find(
                  (o) => o.id === (snapshot.settings.wordScoringMode ?? 'standard_1_0'),
                )?.hint
              }
            </p>
          </div>

          {/* Collective Voting Mode (Opt-in) */}
          <div className="space-y-2.5 pt-1 border-t border-white/10">
            <div className="flex items-center justify-between gap-3 rounded-xl bg-plum-950/70 p-3 border border-white/10">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center flex-wrap gap-1.5">
                  <Vote className="w-4 h-4 text-brand-gold shrink-0" />
                  <span className="text-xs font-bold text-cream">
                    Modo Votação Coletiva
                  </span>
                </div>
                <p className="text-[11px] font-semibold text-cream/65 leading-snug">
                  Todos votam anonimamente nas palavras embaralhadas (exceto quem mandou). Exige 3+ aparelhos e proporção máx. 2:1 pessoas/aparelho.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={votingModeEnabled}
                aria-label="Modo Votação Coletiva"
                data-testid="toggle-voting-mode"
                onClick={() => onUpdateSettings({ votingModeEnabled: !votingModeEnabled })}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 transition-colors ${
                  votingModeEnabled
                    ? 'bg-brand-gold border-brand-gold'
                    : 'bg-white/15 border-white/25'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 rounded-full transition-transform ${
                    votingModeEnabled
                      ? 'translate-x-5 bg-plum-950'
                      : 'translate-x-0.5 bg-cream'
                  }`}
                />
              </button>
            </div>

            {votingModeEnabled && (
              <div className="rounded-xl bg-plum-950/60 p-3 border border-brand-gold/30 space-y-3">
                {!votingEligibility.eligible && (
                  <div
                    data-testid="voting-ineligible-banner"
                    className="rounded-lg bg-amber-500/20 border border-amber-400/50 px-2.5 py-2 text-[11px] font-bold text-amber-100 flex items-start gap-1.5"
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
                    <span>{votingEligibility.reason}</span>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold text-cream/85">
                    <span>Votos em “Onde está?” para apontar na imagem</span>
                    <span className="text-brand-gold tabular-nums">
                      {snapshot.settings.whereIsThreshold ?? DEFAULT_WHERE_IS_THRESHOLD}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {Array.from(
                      { length: MAX_WHERE_IS_THRESHOLD - MIN_WHERE_IS_THRESHOLD + 1 },
                      (_, i) => MIN_WHERE_IS_THRESHOLD + i,
                    ).map((n) => (
                      <button
                        key={n}
                        type="button"
                        data-testid={`btn-where-is-threshold-${n}`}
                        onClick={() => onUpdateSettings({ whereIsThreshold: n })}
                        className={`cursor-pointer rounded-lg py-1.5 font-display font-bold text-xs transition ${
                          (snapshot.settings.whereIsThreshold ?? DEFAULT_WHERE_IS_THRESHOLD) === n
                            ? 'bg-brand-teal text-white'
                            : 'bg-plum-950/80 text-cream/75 border border-white/10 hover:border-white/25'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <span className="text-[11px] font-bold text-cream/85">
                    Mostrar palavras da própria equipe durante a rodada
                  </span>
                  <input
                    type="checkbox"
                    data-testid="toggle-voting-show-team-words"
                    checked={Boolean(snapshot.settings.showTeamWordsInVotingMode)}
                    onChange={(e) =>
                      onUpdateSettings({ showTeamWordsInVotingMode: e.target.checked })
                    }
                    className="w-4 h-4 accent-brand-gold shrink-0"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Allowed Letters for Random Draw */}
          <div className="pt-1 border-t border-white/10">
            <LetterPoolPicker
              value={snapshot.settings.allowedLetters}
              onChange={(allowedLetters) => onUpdateSettings({ allowedLetters })}
              testIdPrefix="host"
              compact={true}
            />
          </div>

          <div className="space-y-2.5 pt-1 border-t border-white/10">
            <label className="flex items-center justify-between gap-3 rounded-xl bg-plum-950/70 p-3 border border-white/10 cursor-pointer">
              <span className="text-xs font-bold text-cream">
                Exibir cola de regras combinadas no lobby da TV
              </span>
              <input
                type="checkbox"
                checked={snapshot.settings.showRulesReminder}
                onChange={(e) => onUpdateSettings({ showRulesReminder: e.target.checked })}
                className="w-5 h-5 accent-brand-gold"
              />
            </label>

            {snapshot.settings.showRulesReminder && (
              <div className="rounded-xl bg-plum-950/60 p-3 border border-white/10 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="host-house-rules-input"
                    className="text-[11px] font-bold text-cream/85"
                  >
                    Regras da casa (1 por linha na TV)
                  </label>
                  <span className="text-[10px] font-bold text-cream/55 tabular-nums">
                    {houseRulesDraft.length}/{MAX_HOUSE_RULES_LENGTH}
                  </span>
                </div>
                <textarea
                  id="host-house-rules-input"
                  data-testid="input-house-rules"
                  rows={4}
                  maxLength={MAX_HOUSE_RULES_LENGTH}
                  value={houseRulesDraft}
                  onChange={(e) => setHouseRulesDraft(e.target.value)}
                  onBlur={() => commitHouseRules(houseRulesDraft)}
                  placeholder="Digite 1 regra por linha..."
                  className="w-full rounded-xl bg-plum-950/90 border border-white/20 px-3 py-2 text-xs font-semibold text-cream placeholder:text-cream/35 focus:outline-none focus:border-brand-gold resize-y"
                />
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid="btn-reset-house-rules"
                    onClick={handleResetHouseRules}
                    className="cursor-pointer inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-[11px] font-bold text-cream/80 transition"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Restaurar padrão
                  </button>
                  <button
                    type="button"
                    data-testid="btn-save-house-rules"
                    onClick={() => commitHouseRules(houseRulesDraft)}
                    className="cursor-pointer inline-flex items-center gap-1 rounded-lg bg-brand-teal hover:bg-cyan-500 px-3 py-1.5 text-[11px] font-bold text-white transition"
                  >
                    <Save className="w-3 h-3" />
                    {rulesSavedFlash ? 'Salvo!' : 'Salvar regras'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* TV Image Quality / Downsample Profile (keeps TV 100% passive) */}
          <div className="space-y-2 pt-1 border-t border-white/10">
            <div className="flex items-center gap-1.5 text-xs font-bold text-cream">
              <Monitor className="w-4 h-4 text-brand-gold shrink-0" />
              Qualidade das imagens na TV
            </div>
            <div
              data-testid="tv-quality-selector"
              className="grid grid-cols-5 gap-1.5"
            >
              {TV_IMAGE_QUALITY_OPTIONS.map((opt) => {
                const active = (snapshot.settings.tvImageQuality ?? 'auto') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`btn-tv-quality-${opt.id}`}
                    onClick={() => onUpdateSettings({ tvImageQuality: opt.id })}
                    className={`cursor-pointer rounded-xl py-2 px-1 font-display font-bold text-xs transition ${
                      active
                        ? 'bg-brand-gold text-plum-950'
                        : 'bg-plum-950/70 text-cream/75 border border-white/10 hover:border-white/25'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] font-semibold text-cream/65">
              {
                TV_IMAGE_QUALITY_OPTIONS.find(
                  (o) => o.id === (snapshot.settings.tvImageQuality ?? 'auto'),
                )?.hint
              }
            </p>
          </div>

          {/* TV Performance Mode (1 direct switch, auto-enabled on Smart TVs) */}
          <div className="pt-1 border-t border-white/10">
            <div className="flex items-center justify-between gap-3 rounded-xl bg-plum-950/70 p-3 border border-white/10">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center flex-wrap gap-1.5">
                  <Zap className="w-4 h-4 text-brand-gold shrink-0" />
                  <span className="text-xs font-bold text-cream">
                    Modo Performance da TV
                  </span>
                  {isAutoDetectedSmartTv && (
                    <span
                      data-testid="tv-perf-auto-badge"
                      className="rounded-full bg-brand-teal/25 border border-brand-teal/50 px-2 py-0.5 text-[10px] font-bold text-cyan-200"
                    >
                      Auto: Smart TV
                    </span>
                  )}
                </div>
                <p className="text-[11px] font-semibold text-cream/65 leading-snug">
                  Desativa blur, sombras pesadas e simplifica animações na TV mantendo a resolução das imagens.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={effectivePerfMode}
                aria-label="Modo Performance da TV"
                data-testid="toggle-tv-performance-mode"
                onClick={() => onUpdateSettings({ tvPerformanceMode: !effectivePerfMode })}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border-2 transition-colors ${
                  effectivePerfMode
                    ? 'bg-brand-gold border-brand-gold'
                    : 'bg-white/15 border-white/25'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 rounded-full transition-transform ${
                    effectivePerfMode
                      ? 'translate-x-5 bg-plum-950'
                      : 'translate-x-0.5 bg-cream'
                  }`}
                />
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'images' && (
        <div className="party-card rounded-2xl p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-cream/85 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-brand-gold shrink-0" />
              {selectedImages.size} de {snapshot.availableImages.length} selecionadas
            </span>
            <div className="flex gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({
                    selectedImageIds: snapshot.availableImages.map((i) => i.id),
                  })
                }
                className="cursor-pointer text-xs font-bold text-brand-teal underline"
              >
                Todas
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ selectedImageIds: [] })}
                className="cursor-pointer text-xs font-bold text-cream/60 underline"
              >
                Limpar
              </button>
            </div>
          </div>

          <div className="space-y-2.5 max-h-80 overflow-y-auto pr-0.5">
            {collections.map((col, idx) => {
              const colIds = col.images.map((i) => i.id);
              const selectedInCol = colIds.filter((id) => selectedImages.has(id)).length;
              const allInColSelected = colIds.length > 0 && selectedInCol === colIds.length;
              const isExclusiveActive =
                allInColSelected && selectedImages.size === colIds.length;
              const expanded = isCollectionExpanded(col.id, idx);

              return (
                <div
                  key={col.id}
                  data-testid={`collection-card-${col.id}`}
                  className={`rounded-2xl border transition overflow-hidden ${
                    isExclusiveActive
                      ? 'bg-brand-gold/15 border-brand-gold/70'
                      : selectedInCol > 0
                        ? 'bg-plum-950/75 border-brand-teal/50'
                        : 'bg-plum-950/60 border-white/10'
                  }`}
                >
                  <div className="p-2.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCollections((prev) => ({
                          ...prev,
                          [col.id]: !expanded,
                        }))
                      }
                      className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      {expanded ? (
                        <ChevronDown className="w-4 h-4 text-cream/60 shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-cream/60 shrink-0" />
                      )}
                      {col.isLoose ? (
                        <Images className="w-4 h-4 text-brand-tangerine shrink-0" />
                      ) : expanded ? (
                        <FolderOpen className="w-4 h-4 text-brand-gold shrink-0" />
                      ) : (
                        <Folder className="w-4 h-4 text-brand-gold shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-cream truncate">{col.name}</div>
                        <div className="text-[10px] font-bold text-cream/65">
                          {selectedInCol}/{col.images.length}{' '}
                          {col.images.length === 1 ? 'cena' : 'cenas'}
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        data-testid={`btn-use-collection-${col.id}`}
                        onClick={() => selectOnlyCollection(colIds)}
                        title="Usar somente esta coleção fechada"
                        className={`cursor-pointer rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                          isExclusiveActive
                            ? 'bg-brand-gold text-plum-950'
                            : 'bg-white/10 hover:bg-brand-gold/25 text-cream'
                        }`}
                      >
                        Só esta
                      </button>
                      <button
                        type="button"
                        data-testid={`btn-toggle-collection-${col.id}`}
                        onClick={() => toggleWholeCollection(colIds)}
                        title={
                          allInColSelected
                            ? 'Desmarcar coleção mantendo as demais'
                            : 'Adicionar coleção inteira à seleção'
                        }
                        className={`cursor-pointer rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                          allInColSelected
                            ? 'bg-brand-teal/30 border border-brand-teal/60 text-cyan-100'
                            : 'bg-white/10 hover:bg-white/20 text-cream/85'
                        }`}
                      >
                        {allInColSelected ? '✓ Todas' : '+ Todas'}
                      </button>
                    </div>
                  </div>

                  {expanded && (
                    <div className="grid grid-cols-3 gap-1.5 px-2.5 pb-2.5 pt-1 border-t border-white/10">
                      {col.images.map((img) => {
                        const checked = selectedImages.has(img.id);
                        return (
                          <button
                            key={img.id}
                            type="button"
                            onClick={() => toggleImage(img.id)}
                            title={img.label}
                            className={`relative cursor-pointer rounded-xl overflow-hidden border-2 aspect-[4/3] transition ${
                              checked
                                ? 'border-brand-gold scale-[0.98]'
                                : 'border-white/10 opacity-45'
                            }`}
                          >
                            <img
                              src={img.thumbUrl ?? buildImageVariantUrl(img.url, 'thumb')}
                              alt={img.label}
                              className="w-full h-full object-cover"
                              loading="lazy"
                            />
                            <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-1 py-0.5 text-[9px] font-bold text-white truncate">
                              {img.label}
                            </span>
                            {checked && (
                              <span className="absolute top-1 right-1 w-5 h-5 rounded-full bg-brand-gold text-plum-950 flex items-center justify-center">
                                <Check className="w-3.5 h-3.5 stroke-[3]" />
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
      </div>

      {/* Start Match CTA */}
      <div className="space-y-2 pt-1">
        {!canStart && (
          <div
            data-testid="host-start-blocked-reason"
            className="rounded-xl bg-amber-500/20 border border-amber-400/40 px-3 py-2 text-xs font-bold text-amber-100 text-center"
          >
            {hasEmptyActiveTeam
              ? 'É preciso pelo menos 1 jogador em cada equipe ativa para começar.'
              : selectedImages.size < 1
                ? 'Selecione pelo menos 1 imagem no pool para começar.'
                : votingEligibility.reason}
          </div>
        )}
        <button
          type="button"
          disabled={!canStart}
          data-testid="btn-host-start-match"
          onClick={onStartMatch}
          className="w-full cursor-pointer rounded-2xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 py-4 font-display text-xl font-bold text-plum-950 tile-shadow flex items-center justify-center gap-2"
        >
          <Play className="w-6 h-6 fill-current" />
          Iniciar Partida!
        </button>
      </div>

      <HostLobbyTour
        stepIndex={tourStep}
        onNext={handleTourNext}
        onSkip={handleTourSkip}
      />
    </div>
  );
};
