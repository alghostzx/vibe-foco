import React, { useMemo, useState } from 'react';
import {
  Play,
  ArrowLeftRight,
  Clock,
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
} from 'lucide-react';
import {
  buildImageVariantUrl,
  getDeviceIcon,
  getTeamColor,
  groupImagesByCollection,
  MATCH_SCORING_MODE_OPTIONS,
  MAX_ROUND_SECONDS,
  MAX_TEAM_NAME_LENGTH,
  MIN_ROUND_SECONDS,
  ROUND_DURATION_PRESETS,
  TEAM_COLORS,
  TV_IMAGE_QUALITY_OPTIONS,
  TV_STREAM_RESOLUTION_OPTIONS,
  type ClientRoomSnapshot,
  type MatchScoringMode,
  type TeamId,
  type TvImageQuality,
  type TvRenderMode,
  type TvStreamResolution,
} from '@vibe-foco/shared';
import { SheriffBadge } from '../common/BrandLogo.js';

interface HostLobbyControlsProps {
  snapshot: ClientRoomSnapshot;
  onUpdateTeam: (teamId: TeamId, name: string, colorId: string) => void;
  onUpdateSettings: (patch: {
    roundDurationSeconds?: number;
    selectedImageIds?: string[];
    showRulesReminder?: boolean;
    tvImageQuality?: TvImageQuality;
    tvRenderMode?: TvRenderMode;
    tvStreamResolution?: TvStreamResolution;
    scoringMode?: MatchScoringMode;
  }) => void;
  onMoveDevice: (deviceId: string, targetTeamId: TeamId) => void;
  onTransferHost: (targetDeviceId: string) => void;
  onStartMatch: () => void;
}

export const HostLobbyControls: React.FC<HostLobbyControlsProps> = ({
  snapshot,
  onUpdateTeam,
  onUpdateSettings,
  onMoveDevice,
  onTransferHost,
  onStartMatch,
}) => {
  const [nameA, setNameA] = useState(snapshot.teams.A.name);
  const [nameB, setNameB] = useState(snapshot.teams.B.name);
  const [tab, setTab] = useState<'teams' | 'rules' | 'images'>('teams');

  const collections = useMemo(
    () => groupImagesByCollection(snapshot.availableImages),
    [snapshot.availableImages],
  );
  const [expandedCollections, setExpandedCollections] = useState<Record<string, boolean>>({});

  const peopleA = snapshot.devices
    .filter((d) => d.teamId === 'A')
    .reduce((sum, d) => sum + d.playerNames.length, 0);
  const peopleB = snapshot.devices
    .filter((d) => d.teamId === 'B')
    .reduce((sum, d) => sum + d.playerNames.length, 0);

  const selectedImages = new Set(snapshot.settings.selectedImageIds);
  const canStart = peopleA >= 1 && peopleB >= 1 && selectedImages.size >= 1;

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
    <div className="space-y-4">
      {/* Sheriff Header */}
      <div className="party-card rounded-2xl p-3.5 flex items-center justify-between border-brand-gold/50">
        <div className="flex items-center gap-2.5">
          <SheriffBadge className="w-7 h-7" />
          <div>
            <div className="font-display text-base font-bold text-brand-gold leading-tight">
              Controles do Anfitrião
            </div>
            <div className="text-[11px] text-cream/70">
              Você joga normalmente e conduz a sala
            </div>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-plum-950/75 border border-white/10">
        <button
          type="button"
          onClick={() => setTab('teams')}
          className={`cursor-pointer rounded-xl py-2 text-xs font-bold flex items-center justify-center gap-1 ${
            tab === 'teams' ? 'bg-brand-gold text-plum-950' : 'text-cream/75'
          }`}
        >
          <Palette className="w-3.5 h-3.5" />
          Equipes
        </button>
        <button
          type="button"
          onClick={() => setTab('rules')}
          className={`cursor-pointer rounded-xl py-2 text-xs font-bold flex items-center justify-center gap-1 ${
            tab === 'rules' ? 'bg-brand-gold text-plum-950' : 'text-cream/75'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          Tempo
        </button>
        <button
          type="button"
          onClick={() => setTab('images')}
          className={`cursor-pointer rounded-xl py-2 text-xs font-bold flex items-center justify-center gap-1 ${
            tab === 'images' ? 'bg-brand-gold text-plum-950' : 'text-cream/75'
          }`}
        >
          <Images className="w-3.5 h-3.5" />
          Imagens ({selectedImages.size})
        </button>
      </div>

      {tab === 'teams' && (
        <div className="space-y-4">
          {/* Edit Teams */}
          {(['A', 'B'] as const).map((tid) => {
            const team = snapshot.teams[tid];
            const otherColor = snapshot.teams[tid === 'A' ? 'B' : 'A'].colorId;
            const localName = tid === 'A' ? nameA : nameB;
            const setLocalName = tid === 'A' ? setNameA : setNameB;

            return (
              <div key={tid} className="party-card rounded-2xl p-4 space-y-3">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={localName}
                    maxLength={MAX_TEAM_NAME_LENGTH}
                    onChange={(e) => setLocalName(e.target.value)}
                    onBlur={() => {
                      const trimmed = localName.trim();
                      if (trimmed && trimmed !== team.name) {
                        onUpdateTeam(tid, trimmed, team.colorId);
                      }
                    }}
                    className="flex-1 rounded-xl bg-plum-950/80 border border-white/20 px-3 py-2 text-sm font-bold text-cream"
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  {TEAM_COLORS.map((col) => {
                    const disabled = col.id === otherColor;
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
              const targetTeam: TeamId = dev.teamId === 'A' ? 'B' : 'A';
              const palette = getTeamColor(snapshot.teams[dev.teamId].colorId);
              const isSelf = dev.id === snapshot.selfDeviceId;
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
                      <div className="text-[11px] font-bold" style={{ color: palette.secondary }}>
                        {snapshot.teams[dev.teamId].name}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onMoveDevice(dev.id, targetTeam)}
                      title={`Mover para ${snapshot.teams[targetTeam].name}`}
                      className="cursor-pointer rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5 text-xs font-bold text-cream flex items-center gap-1"
                    >
                      <ArrowLeftRight className="w-3.5 h-3.5" />
                      Mover
                    </button>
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

          {/* TV Display Mode & Resolution Profile (keeps TV 100% passive) */}
          {(() => {
            const avail = snapshot.streamAvailability;
            const streamModeEnabled = Boolean(avail?.enabled && avail?.online);
            const renderMode: TvRenderMode = snapshot.settings.tvRenderMode ?? 'native';
            const streamRes: TvStreamResolution = snapshot.settings.tvStreamResolution ?? '4k';
            const hasSeatOrActive = renderMode === 'stream' || (avail?.availableSeats ?? 0) > 0;

            return (
              <div className="space-y-2.5 pt-1 border-t border-white/10">
                <div className="flex items-center justify-between gap-2 text-xs font-bold text-cream">
                  <span className="flex items-center gap-1.5">
                    <Monitor className="w-4 h-4 text-brand-gold shrink-0" />
                    {renderMode === 'stream'
                      ? 'Qualidade do Stream & Fotos na TV'
                      : 'Qualidade das imagens na TV'}
                  </span>
                  {streamModeEnabled && avail && (
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-cyan-200">
                      GPU: {avail.availableSeats}/{avail.maxConcurrent}{' '}
                      {avail.availableSeats === 1 ? 'vaga' : 'vagas'}
                    </span>
                  )}
                </div>

                {streamModeEnabled && (
                  <div
                    data-testid="tv-render-mode-selector"
                    className="grid grid-cols-2 gap-2"
                  >
                    <button
                      type="button"
                      data-testid="btn-tv-render-native"
                      onClick={() => onUpdateSettings({ tvRenderMode: 'native' })}
                      className={`cursor-pointer rounded-xl py-2 px-2 font-display font-bold text-xs transition ${
                        renderMode === 'native'
                          ? 'bg-brand-teal text-white'
                          : 'bg-plum-950/70 text-cream/75 border border-white/10 hover:border-white/25'
                      }`}
                    >
                      Nativo (Browser)
                    </button>
                    <button
                      type="button"
                      disabled={!hasSeatOrActive}
                      data-testid="btn-tv-render-stream"
                      onClick={() =>
                        onUpdateSettings({
                          tvRenderMode: 'stream',
                          tvStreamResolution: streamRes,
                        })
                      }
                      className={`cursor-pointer rounded-xl py-2 px-2 font-display font-bold text-xs transition disabled:opacity-40 disabled:cursor-not-allowed ${
                        renderMode === 'stream'
                          ? 'bg-brand-gold text-plum-950'
                          : 'bg-plum-950/70 text-cream/75 border border-white/10 hover:border-white/25'
                      }`}
                    >
                      {hasSeatOrActive ? 'Stream GPU (Vídeo)' : 'Stream GPU (Lotado)'}
                    </button>
                  </div>
                )}

                {renderMode === 'stream' ? (
                  <>
                    <div
                      data-testid="tv-stream-resolution-selector"
                      className="grid grid-cols-3 gap-2"
                    >
                      {TV_STREAM_RESOLUTION_OPTIONS.map((opt) => {
                        const active = streamRes === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid={`btn-stream-res-${opt.id}`}
                            onClick={() =>
                              onUpdateSettings({
                                tvRenderMode: 'stream',
                                tvStreamResolution: opt.id,
                              })
                            }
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
                        TV_STREAM_RESOLUTION_OPTIONS.find((o) => o.id === streamRes)?.hint
                      }
                      {snapshot.streamState?.stageLabel
                        ? ` • ${snapshot.streamState.stageLabel}`
                        : ''}
                    </p>
                  </>
                ) : (
                  <>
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
                  </>
                )}
              </div>
            );
          })()}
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

      {/* Start Match CTA */}
      <div className="space-y-2 pt-1">
        {!canStart && (
          <div className="rounded-xl bg-amber-500/20 border border-amber-400/40 px-3 py-2 text-xs font-bold text-amber-100 text-center">
            {peopleA < 1 || peopleB < 1
              ? 'É preciso pelo menos 1 jogador em cada equipe para começar.'
              : 'Selecione pelo menos 1 imagem no pool para começar.'}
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
    </div>
  );
};
