import React from 'react';
import { motion } from 'framer-motion';
import { QRCodeSVG } from 'qrcode.react';
import { Clock, Images, BookOpen, Users, Trophy } from 'lucide-react';
import {
  getActiveTeamIds,
  getDeviceIcon,
  getTeamColor,
  MATCH_SCORING_MODE_OPTIONS,
  parseHouseRulesLines,
  type ClientRoomSnapshot,
  type TeamId,
} from '@vibe-foco/shared';
import { BrandLogo, SheriffBadge } from '../common/BrandLogo.js';

interface TvLobbyProps {
  snapshot: ClientRoomSnapshot;
}

export const TvLobby: React.FC<TvLobbyProps> = ({ snapshot }) => {
  const joinUrl = `${window.location.origin}/join/${snapshot.code}`;
  const houseRulesLines = parseHouseRulesLines(snapshot.settings.houseRulesText);
  const activeTeamIds = getActiveTeamIds(snapshot);
  const isMultiTeam = activeTeamIds.length >= 3;

  const renderTeamColumn = (teamId: TeamId) => {
    const team = snapshot.teams[teamId];
    if (!team) return null;
    const palette = getTeamColor(team.colorId);
    const teamDevices = snapshot.devices.filter((d) => d.teamId === teamId);
    const peopleCount = teamDevices.reduce((sum, d) => sum + d.playerNames.length, 0);

    // Individual player rows, each carrying its device's icon
    const playerRows = teamDevices.flatMap((dev) => {
      const icon = getDeviceIcon(dev.iconId);
      const isHost = snapshot.hostDeviceId === dev.id;
      return dev.playerNames.map((name, idx) => ({
        key: `${dev.id}-${idx}`,
        name,
        icon,
        isHost,
        connected: dev.connected,
      }));
    });

    const denseGridClass =
      activeTeamIds.length === 4
        ? playerRows.length >= 10
          ? 'grid-cols-2 xl:grid-cols-4 gap-1'
          : playerRows.length >= 7
            ? 'grid-cols-2 xl:grid-cols-3 gap-1.5'
            : 'grid-cols-2 gap-1.5'
        : activeTeamIds.length === 3
          ? playerRows.length >= 10
            ? 'grid-cols-2 xl:grid-cols-3 gap-1.5'
            : 'grid-cols-2 gap-1.5'
          : playerRows.length >= 13
            ? 'grid-cols-2 xl:grid-cols-4 gap-1.5'
            : playerRows.length >= 7
              ? 'grid-cols-2 gap-1.5'
              : 'grid-cols-1 xl:grid-cols-2 gap-2';
    const compactRow = playerRows.length >= 7 || isMultiTeam;

    return (
      <div
        key={teamId}
        data-testid={`tv-lobby-team-${teamId}`}
        className={`rounded-3xl ${isMultiTeam ? 'p-3 gap-2' : 'p-4 gap-3'} flex flex-col border-2 min-h-0 overflow-hidden transition-colors`}
        style={{
          backgroundColor: `${palette.primary}1c`,
          borderColor: `${palette.primary}88`,
        }}
      >
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="w-3.5 h-3.5 rounded-full shrink-0 shadow-md"
              style={{ backgroundColor: palette.primary }}
            />
            <h2
              className={`font-display ${
                isMultiTeam ? 'text-lg xl:text-xl' : 'text-xl xl:text-2xl'
              } font-bold truncate text-cream`}
            >
              {team.name}
            </h2>
          </div>
          <span
            className="rounded-full px-2.5 py-0.5 font-display text-xs font-bold flex items-center gap-1 shrink-0"
            style={{ backgroundColor: palette.primary, color: palette.textOnPrimary }}
          >
            <Users className="w-3.5 h-3.5" />
            {peopleCount} {peopleCount === 1 ? 'pessoa' : 'pessoas'}
          </span>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto">
          {playerRows.length === 0 ? (
            <div className="h-full flex items-center justify-center text-cream/45 font-semibold text-base py-4">
              Aguardando jogadores entrarem...
            </div>
          ) : (
            <div className={`grid ${denseGridClass} content-start`}>
              {playerRows.map((p) => (
                <motion.div
                  key={p.key}
                  initial={{ opacity: 0, scale: 0.85, y: 8 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  className={`flex items-center gap-2 rounded-2xl bg-plum-950/65 border border-white/10 min-w-0 ${
                    compactRow ? 'px-2.5 py-1.5' : 'px-3 py-2'
                  } ${p.connected ? '' : 'opacity-50'}`}
                >
                  <span
                    className={`${compactRow ? 'text-lg' : 'text-xl'} leading-none shrink-0`}
                    title={p.icon.label}
                  >
                    {p.icon.emoji}
                  </span>
                  <span
                    className={`font-bold ${compactRow ? 'text-sm' : 'text-base'} text-cream truncate flex-1`}
                  >
                    {p.name}
                  </span>
                  {p.isHost && <SheriffBadge className="w-4 h-4 shrink-0" />}
                </motion.div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      data-testid="tv-lobby-screen"
      className="app-viewport overflow-hidden stage-spotlight p-4 xl:p-5 flex flex-col gap-3.5"
    >
      {/* Top Bar: Logo + Live Settings + Join Code/QR */}
      <header className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center shrink-0">
        <div className="lg:col-span-4 flex flex-col items-start gap-1.5">
          <BrandLogo size="sm" />
          <p className="text-xs xl:text-sm text-cream/75 font-semibold">
            {snapshot.hostDeviceId
              ? 'O anfitrião (⭐) está configurando a partida no celular!'
              : 'O primeiro celular a entrar se torna o anfitrião da sala!'}
          </p>
        </div>

        {/* Live settings pills */}
        <div className="lg:col-span-4 flex flex-wrap items-center justify-center gap-2.5">
          <div className="party-card rounded-2xl px-3.5 py-2 flex items-center gap-2">
            <Clock className="w-4 h-4 text-brand-gold" />
            <div>
              <div className="text-[0.625rem] uppercase tracking-wider text-cream/60 font-bold">
                Duração
              </div>
              <div className="font-display text-lg font-bold text-cream leading-tight">
                {snapshot.settings.roundDurationSeconds}s
              </div>
            </div>
          </div>

          <div className="party-card rounded-2xl px-3.5 py-2 flex items-center gap-2">
            <Images className="w-4 h-4 text-brand-teal" />
            <div>
              <div className="text-[0.625rem] uppercase tracking-wider text-cream/60 font-bold">
                Imagens
              </div>
              <div className="font-display text-lg font-bold text-cream leading-tight">
                {snapshot.settings.selectedImageIds.length} / {snapshot.availableImages.length}
              </div>
            </div>
          </div>

          <div className="party-card rounded-2xl px-3.5 py-2 flex items-center gap-2">
            <Trophy className="w-4 h-4 text-brand-tangerine" />
            <div>
              <div className="text-[0.625rem] uppercase tracking-wider text-cream/60 font-bold">
                Placar
              </div>
              <div
                data-testid="tv-lobby-scoring-mode"
                className="font-display text-lg font-bold text-cream leading-tight"
              >
                {
                  MATCH_SCORING_MODE_OPTIONS.find(
                    (o) => o.id === (snapshot.settings.scoringMode ?? 'total_points'),
                  )?.shortLabel
                }
              </div>
            </div>
          </div>
        </div>

        {/* Join Code & QR */}
        <div className="lg:col-span-4 flex items-center justify-end">
          <div className="party-card rounded-3xl p-3 flex items-center gap-3.5 border-brand-gold/40">
            <div className="bg-white p-1.5 rounded-2xl shadow-inner shrink-0">
              <QRCodeSVG value={joinUrl} size={256} level="M" className="w-20 h-20" />
            </div>
            <div className="pr-1.5">
              <div className="text-[0.6875rem] uppercase tracking-widest text-cream/70 font-bold">
                Código da Sala
              </div>
              <div
                data-testid="tv-room-code"
                className="font-display text-3xl xl:text-4xl font-bold tracking-[0.16em] text-brand-gold leading-tight"
              >
                {snapshot.code}
              </div>
              <div className="text-[0.6875rem] text-cream/65 mt-0.5 max-w-[13rem] leading-snug">
                Escaneie o QR • <span className="text-cream/85 font-bold">iPhone: use o app Câmera</span>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Teams Grid (2 cols for 2 teams, 3 cols for 3 teams, 2x2 quadrants for 4 teams) */}
      <main
        className={`flex-1 min-h-0 grid gap-3 overflow-hidden ${
          activeTeamIds.length === 3
            ? 'grid-cols-1 md:grid-cols-3'
            : activeTeamIds.length === 4
              ? 'grid-cols-2 grid-rows-2'
              : 'grid-cols-1 md:grid-cols-2'
        }`}
      >
        {activeTeamIds.map((tid) => renderTeamColumn(tid))}
      </main>

      {/* Optional Rules Cheat-Sheet */}
      {snapshot.settings.showRulesReminder && houseRulesLines.length > 0 && (
        <footer
          data-testid="tv-lobby-house-rules"
          className="party-card rounded-2xl px-4 py-2 flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-xs xl:text-sm text-cream/85 leading-snug max-h-[6.5rem] overflow-hidden shrink-0"
        >
          <span className="inline-flex items-center gap-1.5 font-display font-bold text-brand-gold">
            <BookOpen className="w-4 h-4 shrink-0" />
            Combinado da Sala:
          </span>
          {houseRulesLines.map((rule, idx) => (
            <span key={idx}>• {rule}</span>
          ))}
        </footer>
      )}
    </div>
  );
};
