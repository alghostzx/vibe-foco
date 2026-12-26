import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Trash2, Shield, Image as ImageIcon, Tv, Users, LogOut, FolderOpen } from 'lucide-react';
import type { AdminRoomSummary, ImageAsset, ImageCollectionGroup } from '@vibe-foco/shared';
import { BrandLogo } from '../components/common/BrandLogo.js';

interface AdminStatus {
  uptimeSeconds: number;
  memoryMb: number;
  activeRooms: number;
  maxConcurrentRooms: number;
  roomTtlHours: number;
  imagesCount: number;
  imagesDir: string;
  images: ImageAsset[];
  collections?: ImageCollectionGroup[];
}

export const AdminPage: React.FC = () => {
  const [authChecked, setAuthChecked] = useState(false);
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [remoteUser, setRemoteUser] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);

  const [status, setStatus] = useState<AdminStatus | null>(null);
  const [rooms, setRooms] = useState<AdminRoomSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setBusy(true);
    try {
      const [stRes, rmRes] = await Promise.all([
        fetch('/admin/api/status'),
        fetch('/admin/api/rooms'),
      ]);
      if (stRes.status === 401 || rmRes.status === 401) {
        setAuthenticated(false);
        return;
      }
      if (stRes.ok) setStatus(await stRes.json());
      if (rmRes.ok) {
        const data = await rmRes.json();
        setRooms(data.rooms ?? []);
      }
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch('/admin/api/auth-status');
        const data = await res.json();
        setPasswordRequired(Boolean(data.passwordRequired));
        setAuthenticated(Boolean(data.authenticated));
        setRemoteUser(data.remoteUser ?? null);
        if (data.authenticated) {
          await loadData();
        }
      } finally {
        setAuthChecked(true);
      }
    })();
  }, [loadData]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    const res = await fetch('/admin/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setLoginError(data.message ?? 'Falha na autenticação.');
      return;
    }
    setPassword('');
    setAuthenticated(true);
    await loadData();
  };

  const handleTerminateRoom = async (code: string) => {
    setFeedback(null);
    const res = await fetch(`/admin/api/rooms/${encodeURIComponent(code)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setFeedback(`Sala ${code} encerrada com sucesso.`);
      await loadData();
    }
  };

  const handleReloadImages = async () => {
    setFeedback(null);
    const res = await fetch('/admin/api/images/reload', { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      const colCount = Array.isArray(data.collections) ? data.collections.length : 0;
      setFeedback(
        `Catálogo recarregado: ${data.imagesCount} imagens em ${colCount} ${
          colCount === 1 ? 'coleção' : 'coleções'
        }.`,
      );
      await loadData();
    }
  };

  const handleLogout = async () => {
    await fetch('/admin/api/logout', { method: 'POST' });
    setAuthenticated(false);
  };

  if (!authChecked) {
    return (
      <div className="min-h-screen stage-spotlight flex items-center justify-center text-cream">
        Carregando Painel Admin...
      </div>
    );
  }

  if (passwordRequired && !authenticated) {
    return (
      <div className="min-h-screen stage-spotlight flex items-center justify-center px-4">
        <form
          onSubmit={handleLogin}
          className="party-card rounded-3xl p-8 w-full max-w-md space-y-5"
        >
          <div className="text-center space-y-2">
            <Shield className="w-10 h-10 text-brand-gold mx-auto" />
            <h1 className="font-display text-2xl font-bold text-cream">Painel Admin — Vibe-Foco</h1>
            <p className="text-sm text-cream/70">Informe a senha de administrador do servidor.</p>
          </div>
          {loginError && (
            <div className="rounded-xl bg-red-500/20 border border-red-400/50 px-3 py-2 text-sm text-red-100 font-bold">
              {loginError}
            </div>
          )}
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Senha de administrador"
            className="w-full rounded-xl bg-plum-950/80 border-2 border-white/20 px-4 py-3 text-cream focus:outline-none focus:border-brand-gold"
          />
          <button
            type="submit"
            className="w-full cursor-pointer rounded-xl bg-brand-gold text-plum-950 font-display font-bold text-lg py-3 hover:bg-yellow-300"
          >
            Entrar
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen stage-spotlight px-4 py-8 text-cream">
      <div className="max-w-5xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <BrandLogo size="sm" />
            <div>
              <h1 className="font-display text-2xl font-bold flex items-center gap-2">
                <Shield className="w-6 h-6 text-brand-gold" />
                Painel Admin
              </h1>
              <p className="text-xs text-cream/70">
                Gerenciamento de sessões zumbis e catálogo de imagens
                {remoteUser ? ` • Autenticado via proxy: ${remoteUser}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void loadData()}
              disabled={busy}
              className="cursor-pointer rounded-xl bg-white/10 hover:bg-white/20 px-4 py-2 text-sm font-bold flex items-center gap-2"
            >
              <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} />
              Atualizar
            </button>
            <button
              type="button"
              onClick={() => void handleReloadImages()}
              className="cursor-pointer rounded-xl bg-brand-teal hover:bg-cyan-500 px-4 py-2 text-sm font-bold flex items-center gap-2"
            >
              <ImageIcon className="w-4 h-4" />
              Recarregar Imagens
            </button>
            {passwordRequired && (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="cursor-pointer rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-400/40 px-3 py-2 text-sm font-bold flex items-center gap-1"
              >
                <LogOut className="w-4 h-4" />
                Sair
              </button>
            )}
          </div>
        </header>

        {feedback && (
          <div className="rounded-2xl bg-emerald-500/20 border border-emerald-400/50 px-4 py-3 text-sm font-bold text-emerald-100">
            {feedback}
          </div>
        )}

        {status && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="party-card rounded-2xl p-4">
              <div className="text-xs text-cream/65 font-bold uppercase">Salas Ativas</div>
              <div className="font-display text-3xl font-bold mt-1">
                {status.activeRooms} / {status.maxConcurrentRooms}
              </div>
            </div>
            <div className="party-card rounded-2xl p-4">
              <div className="text-xs text-cream/65 font-bold uppercase">Imagens Carregadas</div>
              <div className="font-display text-3xl font-bold mt-1">{status.imagesCount}</div>
            </div>
            <div className="party-card rounded-2xl p-4">
              <div className="text-xs text-cream/65 font-bold uppercase">Memória RSS</div>
              <div className="font-display text-3xl font-bold mt-1">{status.memoryMb} MB</div>
            </div>
            <div className="party-card rounded-2xl p-4">
              <div className="text-xs text-cream/65 font-bold uppercase">TTL Inatividade</div>
              <div className="font-display text-3xl font-bold mt-1">{status.roomTtlHours}h</div>
            </div>
          </div>
        )}

        <section className="party-card rounded-3xl p-6 space-y-4">
          <h2 className="font-display text-xl font-bold">Sessões Ativas ({rooms.length})</h2>
          {rooms.length === 0 ? (
            <p className="text-sm text-cream/65 py-6 text-center">
              Nenhuma sala ativa no momento.
            </p>
          ) : (
            <div className="space-y-3">
              {rooms.map((room) => (
                <div
                  key={room.code}
                  data-testid={`admin-room-${room.code}`}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-plum-950/60 border border-white/10 p-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-3">
                      <span className="font-display text-2xl font-bold tracking-widest text-brand-gold">
                        {room.code}
                      </span>
                      <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-bold">
                        {room.phase}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                          room.tvConnected
                            ? 'bg-emerald-500/20 text-emerald-200'
                            : 'bg-amber-500/20 text-amber-200'
                        }`}
                      >
                        <Tv className="w-3.5 h-3.5" />
                        {room.tvConnected ? 'TV online' : 'TV offline'}
                      </span>
                    </div>
                    <div className="text-xs text-cream/70 flex flex-wrap gap-3">
                      <span className="inline-flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" />
                        {room.connectedDevices}/{room.totalDevices} aparelhos • {room.totalPeople} pessoas
                      </span>
                      <span>Rodada: {room.roundNumber}</span>
                      <span>
                        Última atividade: {new Date(room.updatedAt).toLocaleTimeString('pt-BR')}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid={`admin-kill-${room.code}`}
                    onClick={() => void handleTerminateRoom(room.code)}
                    className="cursor-pointer rounded-xl bg-red-500/80 hover:bg-red-500 px-4 py-2 text-sm font-bold text-white flex items-center gap-1.5"
                  >
                    <Trash2 className="w-4 h-4" />
                    Encerrar Sala
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {status?.collections && (
          <section className="party-card rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-bold flex items-center gap-2">
                <FolderOpen className="w-5 h-5 text-brand-gold" />
                Coleções de Imagens ({status.collections.length})
              </h2>
              <span className="text-xs text-cream/60 font-mono truncate max-w-xs">
                {status.imagesDir}
              </span>
            </div>
            {status.collections.length === 0 ? (
              <p className="text-sm text-cream/65 py-4 text-center">
                Nenhuma imagem encontrada no diretório configurado.
              </p>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {status.collections.map((col) => {
                  const totalMb = (
                    col.images.reduce((acc, img) => acc + (img.sizeBytes ?? 0), 0) /
                    (1024 * 1024)
                  ).toFixed(1);
                  return (
                    <div
                      key={col.id}
                      className="rounded-2xl bg-plum-950/60 border border-white/10 p-4 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display font-bold text-base text-cream truncate">
                          {col.name}
                        </span>
                        {col.isLoose && (
                          <span className="rounded-full bg-brand-tangerine/20 border border-brand-tangerine/50 px-2 py-0.5 text-[10px] font-bold text-amber-200 shrink-0">
                            Avulsas
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-cream/70 font-semibold">
                        {col.images.length} {col.images.length === 1 ? 'imagem' : 'imagens'} •{' '}
                        {totalMb} MB
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
