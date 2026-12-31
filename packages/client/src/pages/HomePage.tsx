import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Smartphone, Tv, RotateCcw, ArrowRight } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { isValidRoomCode, normalizeRoomCode, ROOM_CODE_LENGTH } from '@vibe-foco/shared';
import { soundManager } from '../audio/soundManager.js';
import { BrandLogo } from '../components/common/BrandLogo.js';
import { loadPlayerSession, loadTvSession, saveTvSession } from '../lib/socket.js';
import { CLIENT_VERSION } from '../lib/version.js';

export const HomePage: React.FC = () => {
  const navigate = useNavigate();
  const [joinCode, setJoinCode] = useState('');
  const [recoverTvCode, setRecoverTvCode] = useState('');
  const [showRecoverTv, setShowRecoverTv] = useState(false);
  const [loadingTv, setLoadingTv] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const savedTv = loadTvSession();
  const savedPlayer = loadPlayerSession();

  // Warm up dynamic audio playlists before TV room opens so Lobby starts immediately on the shuffled track
  useEffect(() => {
    void soundManager.loadPlaylists();
  }, []);

  const handleStartTv = async () => {
    setError(null);
    soundManager.unlock();
    setLoadingTv(true);
    try {
      const res = await fetch('/api/rooms', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? 'Não foi possível criar uma sala agora.');
        return;
      }
      saveTvSession({ code: data.code, tvToken: data.tvToken });
      navigate(`/tv/${data.code}`);
    } catch {
      setError('Falha ao conectar ao servidor. Tente novamente.');
    } finally {
      setLoadingTv(false);
    }
  };

  const handleRecoverTv = (e: React.FormEvent) => {
    e.preventDefault();
    soundManager.unlock();
    const clean = normalizeRoomCode(recoverTvCode);
    if (!isValidRoomCode(clean)) {
      setError(`Digite o código de ${ROOM_CODE_LENGTH} caracteres exibido na sala.`);
      return;
    }
    navigate(`/tv/${clean}`);
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const clean = normalizeRoomCode(joinCode);
    if (!isValidRoomCode(clean)) {
      setError(`Digite o código válido de ${ROOM_CODE_LENGTH} caracteres da TV.`);
      return;
    }
    navigate(`/join/${clean}`);
  };

  return (
    <div className="min-h-screen stage-spotlight flex flex-col items-center justify-center px-4 py-8">
      <motion.div
        initial={{ opacity: 0, y: -24, scale: 0.94 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: 'spring', stiffness: 220, damping: 18 }}
        className="mb-8 text-center"
      >
        <BrandLogo size="lg" />
        <p className="mt-4 text-base sm:text-lg text-cream/85 max-w-xl mx-auto font-semibold">
          Duas equipes, uma imagem, uma letra e o relógio correndo. Olho vivo na TV e dedos rápidos no celular!
        </p>
      </motion.div>

      {error && (
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          className="mb-6 w-full max-w-2xl rounded-2xl bg-red-500/20 border-2 border-red-400/60 px-4 py-3 text-center text-red-100 font-bold"
          role="alert"
        >
          {error}
        </motion.div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full max-w-3xl">
        {/* TV Mode Card */}
        <motion.div
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.08 }}
          data-testid="home-tv-card"
          className="party-card rounded-3xl p-6 flex flex-col justify-between gap-5 min-w-0"
        >
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-brand-teal/20 border border-brand-teal/40 px-3 py-1 text-sm font-bold text-cyan-200 mb-3">
              <Tv className="w-4 h-4" />
              Tela Principal
            </div>
            <h2 className="font-display text-2xl font-bold text-cream">Modo Televisão</h2>
            <p className="mt-2 text-sm text-cream/75">
              Abre a sala na TV com código e QR Code. Depois de abrir, a TV fica 100% passiva — todo o controle vai para o celular do anfitrião.
            </p>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={handleStartTv}
              disabled={loadingTv}
              data-testid="btn-start-tv"
              className="w-full cursor-pointer rounded-2xl bg-brand-teal hover:bg-cyan-500 active:translate-y-0.5 transition px-5 py-4 font-display text-xl font-bold text-white tile-shadow flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <Tv className="w-6 h-6" />
              {loadingTv ? 'Abrindo sala...' : 'Criar Nova Sala na TV'}
            </button>

            {savedTv && (
              <button
                type="button"
                onClick={() => {
                  soundManager.unlock();
                  navigate(`/tv/${savedTv.code}`);
                }}
                className="w-full cursor-pointer rounded-xl bg-white/10 hover:bg-white/15 transition px-4 py-2.5 text-sm font-bold text-cyan-200 flex items-center justify-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                Reconectar TV à sala {savedTv.code}
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowRecoverTv((v) => !v)}
              className="w-full cursor-pointer text-xs font-bold text-cream/65 hover:text-cream underline underline-offset-4"
            >
              {showRecoverTv ? 'Ocultar recuperação por código' : 'Recuperar sessão de TV com código de 6 caracteres'}
            </button>

            {showRecoverTv && (
              <form
                onSubmit={handleRecoverTv}
                data-testid="form-recover-tv"
                className="flex w-full min-w-0 gap-2 pt-1"
              >
                <input
                  type="text"
                  value={recoverTvCode}
                  onChange={(e) => setRecoverTvCode(e.target.value.toUpperCase())}
                  maxLength={6}
                  placeholder="EX: A7K9M2"
                  data-testid="input-recover-tv-code"
                  className="flex-1 min-w-0 w-full rounded-xl bg-plum-950/80 border-2 border-white/20 px-3 py-2 text-center font-display text-lg tracking-widest uppercase text-cream focus:outline-none focus:border-brand-teal"
                />
                <button
                  type="submit"
                  data-testid="btn-recover-tv-submit"
                  className="shrink-0 cursor-pointer rounded-xl bg-brand-gold text-plum-950 font-bold px-4 py-2 hover:bg-yellow-300"
                >
                  Abrir
                </button>
              </form>
            )}
          </div>
        </motion.div>

        {/* Player Mode Card */}
        <motion.div
          initial={{ opacity: 0, x: 20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ delay: 0.14 }}
          className="party-card rounded-3xl p-6 flex flex-col justify-between gap-5"
        >
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-brand-tangerine/20 border border-brand-tangerine/40 px-3 py-1 text-sm font-bold text-orange-200 mb-3">
              <Smartphone className="w-4 h-4" />
              Celular
            </div>
            <h2 className="font-display text-2xl font-bold text-cream">Entrar como Jogador</h2>
            <p className="mt-2 text-sm text-cream/75">
              Digite o código de 6 caracteres exibido na TV (ou escaneie o QR Code). O primeiro aparelho conectado vira o anfitrião da sala.
            </p>
          </div>

          <form onSubmit={handleJoinSubmit} className="space-y-3">
            <input
              type="text"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              maxLength={6}
              placeholder="CÓDIGO DA SALA"
              aria-label="Código da sala"
              data-testid="input-room-code"
              className="w-full rounded-2xl bg-plum-950/85 border-2 border-white/25 px-4 py-3.5 text-center font-display text-2xl tracking-[0.22em] uppercase text-cream placeholder:text-cream/35 focus:outline-none focus:border-brand-tangerine"
            />
            <button
              type="submit"
              data-testid="btn-join-room"
              className="w-full cursor-pointer rounded-2xl bg-brand-tangerine hover:bg-orange-500 active:translate-y-0.5 transition px-5 py-4 font-display text-xl font-bold text-white tile-shadow flex items-center justify-center gap-2"
            >
              Entrar na Sala
              <ArrowRight className="w-5 h-5" />
            </button>

            {savedPlayer && (
              <button
                type="button"
                onClick={() => navigate(`/join/${savedPlayer.code}`)}
                className="w-full cursor-pointer rounded-xl bg-white/10 hover:bg-white/15 transition px-4 py-2.5 text-sm font-bold text-orange-200 flex items-center justify-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                Voltar para a sala {savedPlayer.code}
              </button>
            )}
          </form>
        </motion.div>
      </div>

      <footer className="mt-8 text-center text-xs font-bold text-cream/55 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
        <Link
          to="/credits"
          data-testid="link-credits"
          className="hover:text-cream underline underline-offset-4 transition"
        >
          Créditos & Licenças
        </Link>
        <span>•</span>
        <a
          href="https://github.com/alghostzx/vibe-foco"
          target="_blank"
          rel="noreferrer"
          className="hover:text-cream underline underline-offset-4 transition"
        >
          GitHub (MIT)
        </a>
        <span>•</span>
        <span data-testid="app-version-label" className="text-cream/65">
          versão {CLIENT_VERSION}
        </span>
      </footer>
    </div>
  );
};
