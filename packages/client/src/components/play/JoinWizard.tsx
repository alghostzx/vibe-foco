import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, ArrowRight, RefreshCw, ShieldAlert, Users, UserCheck } from 'lucide-react';
import {
  DEVICE_ICONS,
  getActiveTeamIds,
  getDeviceIcon,
  getTeamColor,
  MAX_PLAYER_NAME_LENGTH,
  MAX_PLAYERS_PER_DEVICE,
  type RoomPreviewResponse,
  type TeamId,
} from '@vibe-foco/shared';
import { isIosDevice, isStandalonePwa } from '../../hooks/useWakeLock.js';
import { BrandLogo, SheriffBadge } from '../common/BrandLogo.js';

interface JoinWizardProps {
  code: string;
  onJoinNew: (payload: {
    iconId: string;
    playerNames: string[];
    teamId: TeamId;
  }) => Promise<string | null>;
  onAdoptDevice: (deviceId: string, force: boolean) => Promise<string | null>;
  onBackHome: () => void;
}

export const JoinWizard: React.FC<JoinWizardProps> = ({
  code,
  onJoinNew,
  onAdoptDevice,
  onBackHome,
}) => {
  const [preview, setPreview] = useState<RoomPreviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [mode, setMode] = useState<'new' | 'adopt'>('new');
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [iconId, setIconId] = useState<string>(DEVICE_ICONS[0]!.id);
  const [playerCount, setPlayerCount] = useState<number>(1);
  const [playerNames, setPlayerNames] = useState<string[]>(['']);
  const [submitting, setSubmitting] = useState(false);
  const [showIosTip, setShowIosTip] = useState<boolean>(
    () => isIosDevice() && !isStandalonePwa(),
  );

  const loadPreview = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/preview`);
      const data = (await res.json()) as RoomPreviewResponse & { message?: string };
      if (!res.ok || !data.exists) {
        setError(data.message ?? `Sala ${code} não encontrada.`);
        setPreview(null);
        return;
      }
      setPreview(data);
      if (!data.canJoinNew) {
        setMode('adopt');
      } else if ((data.devices?.length ?? 0) === 0) {
        setMode('new');
      }
    } catch {
      setError('Falha ao consultar a sala. Verifique sua conexão.');
    } finally {
      setLoading(false);
    }
  };

  const refreshPreviewQuietly = async () => {
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/preview`);
      const data = (await res.json()) as RoomPreviewResponse;
      if (res.ok && data.exists) {
        setPreview(data);
        if (!data.canJoinNew) {
          setMode('adopt');
        }
      }
    } catch {
      // Keep existing preview on transient network hiccup
    }
  };

  useEffect(() => {
    void loadPreview();
  }, [code]);

  const handlePlayerCountChange = (nextCount: number) => {
    const clamped = Math.max(1, Math.min(MAX_PLAYERS_PER_DEVICE, nextCount));
    setPlayerCount(clamped);
    setPlayerNames((prev) => {
      const copy = [...prev];
      while (copy.length < clamped) copy.push('');
      return copy.slice(0, clamped);
    });
  };

  const handleConfirmTeam = async (teamId: TeamId) => {
    setSubmitting(true);
    setError(null);
    const cleanedNames = playerNames.map((n) => n.trim()).filter(Boolean);
    const err = await onJoinNew({ iconId, playerNames: cleanedNames, teamId });
    if (err) {
      setError(err);
      void refreshPreviewQuietly();
    }
    setSubmitting(false);
  };

  const handleAdopt = async (deviceId: string, force: boolean) => {
    setSubmitting(true);
    setError(null);
    const err = await onAdoptDevice(deviceId, force);
    if (err) {
      setError(err);
      void refreshPreviewQuietly();
    }
    setSubmitting(false);
  };

  if (loading) {
    return (
      <div className="min-h-screen stage-spotlight flex items-center justify-center p-6 text-cream font-display text-xl">
        Consultando sala {code}...
      </div>
    );
  }

  if (!preview) {
    return (
      <div className="min-h-screen stage-spotlight flex items-center justify-center p-6">
        <div className="party-card rounded-3xl p-7 max-w-md w-full text-center space-y-4">
          <div className="text-4xl">🔍</div>
          <h1 className="font-display text-2xl font-bold text-cream">Sala não encontrada</h1>
          <p className="text-sm text-cream/75 font-semibold">{error}</p>
          <button
            type="button"
            onClick={onBackHome}
            className="w-full cursor-pointer rounded-2xl bg-brand-tangerine py-3 font-display text-lg font-bold text-white"
          >
            Voltar ao Início
          </button>
        </div>
      </div>
    );
  }

  const disconnectedDevices = (preview.devices ?? []).filter((d) => !d.connected);
  const onlineDevices = (preview.devices ?? []).filter((d) => d.connected);
  const namesValid =
    playerNames.length === playerCount && playerNames.every((n) => n.trim().length > 0);

  return (
    <div className="min-h-screen stage-spotlight px-4 py-6 flex flex-col items-center">
      <div className="w-full max-w-md space-y-5">
        <header className="flex items-center justify-between">
          <BrandLogo size="sm" />
          <div className="rounded-xl bg-plum-950/75 border border-brand-gold/50 px-3 py-1.5 text-center">
            <div className="text-[10px] uppercase font-bold text-cream/60">Sala</div>
            <div className="font-display text-lg font-bold tracking-widest text-brand-gold leading-none">
              {preview.code}
            </div>
          </div>
        </header>

        {showIosTip && (
          <div
            data-testid="ios-safari-tip"
            className="rounded-2xl bg-cyan-500/15 border border-cyan-300/45 px-3.5 py-2.5 text-xs text-cyan-100 flex items-start justify-between gap-2"
          >
            <p className="leading-snug font-semibold">
              <strong>Dica iPhone:</strong> se abriu pelo <em>Leitor de Códigos</em>, toque no ícone do{' '}
              <strong>Safari (🧭)</strong> no canto inferior para manter a aba aberta se a tela apagar.
            </p>
            <button
              type="button"
              onClick={() => setShowIosTip(false)}
              className="cursor-pointer font-bold text-cyan-200 hover:text-white px-1 shrink-0"
              aria-label="Fechar dica"
            >
              ✕
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-2xl bg-red-500/20 border-2 border-red-400/60 px-4 py-3 text-sm font-bold text-red-100"
          >
            {error}
          </div>
        )}

        {/* Mode toggle if existing devices exist & room is in LOBBY */}
        {preview.canJoinNew && (preview.devices?.length ?? 0) > 0 && (
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-plum-950/70 border border-white/10">
            <button
              type="button"
              onClick={() => setMode('new')}
              className={`cursor-pointer rounded-xl py-2 text-sm font-bold transition ${
                mode === 'new' ? 'bg-brand-tangerine text-white' : 'text-cream/70'
              }`}
            >
              Novo Aparelho
            </button>
            <button
              type="button"
              onClick={() => setMode('adopt')}
              data-testid="tab-adopt-session"
              className={`cursor-pointer rounded-xl py-2 text-sm font-bold transition ${
                mode === 'adopt' ? 'bg-brand-teal text-white' : 'text-cream/70'
              }`}
            >
              Assumir Sessão
            </button>
          </div>
        )}

        {/* ADOPT EXISTING SESSION VIEW */}
        {mode === 'adopt' ? (
          <div className="party-card rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="font-display text-2xl font-bold text-cream">
                  {preview.canJoinNew ? 'Assumir Aparelho' : 'Partida em Andamento'}
                </h1>
                <p className="text-xs text-cream/70 mt-0.5">
                  {preview.canJoinNew
                    ? 'Perdeu a conexão ou trocou de celular? Assuma seu aparelho abaixo.'
                    : 'Novos aparelhos estão bloqueados após o início. Reconecte assumindo um aparelho existente:'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadPreview()}
                className="cursor-pointer rounded-xl bg-white/10 p-2 text-cream hover:bg-white/20"
                title="Atualizar lista"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>

            {disconnectedDevices.length > 0 && (
              <div className="space-y-2">
                <h2 className="text-xs uppercase tracking-wider font-bold text-emerald-300 flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4" />
                  Aparelhos Desconectados (Assumir direto)
                </h2>
                {disconnectedDevices.map((dev) => {
                  const ic = getDeviceIcon(dev.iconId);
                  return (
                    <button
                      key={dev.id}
                      type="button"
                      disabled={submitting}
                      data-testid={`adopt-btn-${dev.id}`}
                      onClick={() => void handleAdopt(dev.id, false)}
                      className="w-full cursor-pointer rounded-2xl bg-emerald-500/15 hover:bg-emerald-500/25 border-2 border-emerald-400/50 p-3.5 flex items-center justify-between gap-3 text-left"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-2xl">{ic.emoji}</span>
                        <span className="font-display font-bold text-cream truncate">
                          {dev.playerNames.join(' & ')}
                        </span>
                        {dev.isHost && <SheriffBadge className="w-4 h-4 shrink-0" />}
                      </div>
                      <span className="rounded-xl bg-emerald-500 text-plum-950 font-bold text-xs px-3 py-1.5 shrink-0">
                        Assumir
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {onlineDevices.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-white/10">
                <h2 className="text-xs uppercase tracking-wider font-bold text-amber-300 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4" />
                  Aparelhos Online (Forçar Retomada)
                </h2>
                <p className="text-[11px] text-cream/60">
                  Use se o celular antigo travou e ainda aparece online — a sessão antiga será desconectada.
                </p>
                {onlineDevices.map((dev) => {
                  const ic = getDeviceIcon(dev.iconId);
                  return (
                    <button
                      key={dev.id}
                      type="button"
                      disabled={submitting}
                      data-testid={`force-adopt-btn-${dev.id}`}
                      onClick={() => void handleAdopt(dev.id, true)}
                      className="w-full cursor-pointer rounded-2xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/40 p-3 flex items-center justify-between gap-3 text-left"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="text-2xl">{ic.emoji}</span>
                        <span className="font-display font-bold text-cream truncate">
                          {dev.playerNames.join(' & ')}
                        </span>
                        {dev.isHost && <SheriffBadge className="w-4 h-4 shrink-0" />}
                      </div>
                      <span className="rounded-xl bg-amber-400/90 text-plum-950 font-bold text-xs px-3 py-1.5 shrink-0">
                        Forçar Retomada
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {(preview.devices?.length ?? 0) === 0 && (
              <p className="text-sm text-cream/65 text-center py-4">
                Nenhum aparelho cadastrado nesta sala.
              </p>
            )}
          </div>
        ) : (
          /* 3-STEP NEW DEVICE ONBOARDING */
          <motion.div
            key={step}
            initial={{ opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            className="party-card rounded-3xl p-5 space-y-5"
          >
            {/* Progress pills */}
            <div className="flex items-center justify-between text-xs font-bold text-cream/70">
              <span>Passo {step} de 3</span>
              <div className="flex gap-1.5">
                {[1, 2, 3].map((n) => (
                  <span
                    key={n}
                    className={`h-2 w-8 rounded-full ${
                      n <= step ? 'bg-brand-gold' : 'bg-white/15'
                    }`}
                  />
                ))}
              </div>
            </div>

            {step === 1 && (
              <div className="space-y-4">
                <div>
                  <h1 className="font-display text-2xl font-bold text-cream">
                    1. Escolha o ícone do aparelho
                  </h1>
                  <p className="text-xs text-cream/70 mt-1">
                    Todos os jogadores cadastrados neste celular usarão este ícone na TV.
                  </p>
                </div>

                <div className="grid grid-cols-6 gap-2">
                  {DEVICE_ICONS.map((ic) => (
                    <button
                      key={ic.id}
                      type="button"
                      onClick={() => setIconId(ic.id)}
                      data-testid={`icon-opt-${ic.id}`}
                      title={ic.label}
                      className={`cursor-pointer aspect-square rounded-2xl text-2xl flex items-center justify-center border-2 transition ${
                        iconId === ic.id
                          ? 'bg-brand-gold/25 border-brand-gold scale-105'
                          : 'bg-plum-950/60 border-white/10 hover:border-white/30'
                      }`}
                    >
                      {ic.emoji}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  data-testid="wizard-next-1"
                  onClick={() => setStep(2)}
                  className="w-full cursor-pointer rounded-2xl bg-brand-tangerine hover:bg-orange-500 py-3.5 font-display text-lg font-bold text-white tile-shadow flex items-center justify-center gap-2"
                >
                  Continuar
                  <ArrowRight className="w-5 h-5" />
                </button>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <div>
                  <h1 className="font-display text-2xl font-bold text-cream">
                    2. Quem joga neste celular?
                  </h1>
                  <p className="text-xs text-cream/70 mt-1">
                    Informe quantas pessoas respondem por este aparelho e o nome de cada uma.
                  </p>
                </div>

                <div className="flex items-center justify-between rounded-2xl bg-plum-950/70 border border-white/10 px-4 py-3">
                  <span className="text-sm font-bold text-cream flex items-center gap-2">
                    <Users className="w-4 h-4 text-brand-teal" />
                    Jogadores neste aparelho
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => handlePlayerCountChange(playerCount - 1)}
                      className="w-8 h-8 cursor-pointer rounded-xl bg-white/15 font-bold text-lg"
                    >
                      -
                    </button>
                    <span
                      data-testid="wizard-player-count"
                      className="font-display text-xl font-bold w-6 text-center"
                    >
                      {playerCount}
                    </span>
                    <button
                      type="button"
                      onClick={() => handlePlayerCountChange(playerCount + 1)}
                      className="w-8 h-8 cursor-pointer rounded-xl bg-white/15 font-bold text-lg"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="space-y-2.5">
                  {playerNames.map((name, idx) => (
                    <input
                      key={idx}
                      type="text"
                      value={name}
                      maxLength={MAX_PLAYER_NAME_LENGTH}
                      onChange={(e) => {
                        const copy = [...playerNames];
                        copy[idx] = e.target.value;
                        setPlayerNames(copy);
                      }}
                      placeholder={`Nome do jogador ${idx + 1}`}
                      data-testid={`wizard-player-name-${idx}`}
                      className="w-full rounded-2xl bg-plum-950/80 border-2 border-white/20 px-4 py-3 font-bold text-cream placeholder:text-cream/40 focus:outline-none focus:border-brand-teal"
                    />
                  ))}
                </div>

                <div className="flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="cursor-pointer rounded-2xl bg-white/10 px-4 py-3.5 font-bold text-cream flex items-center gap-1"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Voltar
                  </button>
                  <button
                    type="button"
                    disabled={!namesValid}
                    data-testid="wizard-next-2"
                    onClick={() => {
                      setStep(3);
                      void refreshPreviewQuietly();
                    }}
                    className="flex-1 cursor-pointer rounded-2xl bg-brand-tangerine hover:bg-orange-500 disabled:opacity-40 py-3.5 font-display text-lg font-bold text-white tile-shadow flex items-center justify-center gap-2"
                  >
                    Escolher Equipe
                    <ArrowRight className="w-5 h-5" />
                  </button>
                </div>
              </div>
            )}

            {step === 3 && preview.teams && (() => {
              const activeTeamIds = getActiveTeamIds(preview);
              return (
              <div className="space-y-4">
                <div>
                  <h1 className="font-display text-2xl font-bold text-cream">
                    3. Escolha sua equipe
                  </h1>
                  <p className="text-xs text-cream/70 mt-1">
                    Confira a divisão das equipes na TV e toque na equipe que você vai defender.
                  </p>
                </div>

                <div className={activeTeamIds.length > 2 ? 'grid grid-cols-2 gap-2.5' : 'space-y-3'}>
                  {activeTeamIds.map((tid) => {
                    const team = preview.teams![tid];
                    if (!team) return null;
                    const palette = getTeamColor(team.colorId);
                    const peopleInTeam = (preview.devices ?? [])
                      .filter((d) => d.teamId === tid)
                      .reduce((sum, d) => sum + d.playerNames.length, 0);
                    return (
                      <button
                        key={tid}
                        type="button"
                        disabled={submitting}
                        data-testid={`wizard-pick-team-${tid}`}
                        onClick={() => void handleConfirmTeam(tid)}
                        style={{ backgroundColor: palette.primary, color: palette.textOnPrimary }}
                        className={`w-full cursor-pointer rounded-2xl font-display font-bold tile-shadow hover:brightness-110 active:translate-y-0.5 transition disabled:opacity-50 ${
                          activeTeamIds.length > 2 ? 'p-4 text-lg' : 'p-5 text-2xl'
                        }`}
                      >
                        <div className="truncate">{team.name}</div>
                        <div className="text-[11px] font-sans font-bold opacity-85 mt-0.5">
                          {peopleInTeam === 0
                            ? 'Vazia'
                            : peopleInTeam === 1
                              ? '1 pessoa'
                              : `${peopleInTeam} pessoas`}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="w-full cursor-pointer rounded-xl bg-white/10 py-2.5 text-sm font-bold text-cream"
                >
                  Voltar aos nomes
                </button>
              </div>
              );
            })()}
          </motion.div>
        )}
      </div>
    </div>
  );
};
