import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  RefreshCw,
  Trash2,
  Shield,
  Image as ImageIcon,
  Tv,
  Users,
  LogOut,
  FolderOpen,
  HardDrive,
  RotateCcw,
  Loader2,
  X,
  ExternalLink,
  Maximize2,
  FolderPlus,
  Pencil,
  Sparkles,
} from 'lucide-react';
import {
  buildImageVariantUrl,
  FACTORY_DEFAULT_ROOM_SETTINGS,
  type AdminImageDetail,
  type AdminRoomSummary,
  type DefaultRoomSettings,
  type FactoryImageMetadata,
  type ImageAsset,
  type ImageCacheStats,
  type ImageCollectionGroup,
} from '@vibe-foco/shared';
import { DefaultRoomSettingsPanel } from '../components/admin/DefaultRoomSettingsPanel.js';
import { ImageFactoryPanel } from '../components/admin/ImageFactoryPanel.js';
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
  imageDetails?: AdminImageDetail[];
  cache?: ImageCacheStats;
  defaultRoomSettings?: DefaultRoomSettings;
  factoryDefaultRoomSettings?: DefaultRoomSettings;
}

function formatBytes(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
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
  const [rebuildingCache, setRebuildingCache] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Collection Browser, Management & Lightbox state
  const [selectedCollectionId, setSelectedCollectionId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<AdminImageDetail | null>(null);
  const [lightboxMeta, setLightboxMeta] = useState<FactoryImageMetadata | null>(null);
  const [stagingPreview, setStagingPreview] = useState<{
    title: string;
    url: string;
    subtitle?: string;
  } | null>(null);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [creatingCollection, setCreatingCollection] = useState(false);
  const [renamingLabel, setRenamingLabel] = useState('');
  const [editingImageName, setEditingImageName] = useState(false);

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

  // Auto-poll while background cache warmup is actively running
  useEffect(() => {
    if (!authenticated || !status?.cache?.processing) return;
    const id = window.setInterval(() => {
      void loadData();
    }, 2000);
    return () => window.clearInterval(id);
  }, [authenticated, status?.cache?.processing, loadData]);

  // Close lightbox on Escape key
  useEffect(() => {
    if (!lightboxImage && !stagingPreview) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxImage(null);
        setStagingPreview(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxImage, stagingPreview]);

  // Fetch optional AI generation metadata when opening a published image in lightbox
  useEffect(() => {
    setLightboxMeta(null);
    setEditingImageName(false);
    if (!lightboxImage) return;
    setRenamingLabel(lightboxImage.label);
    let active = true;
    void (async () => {
      const res = await fetch(`/admin/api/factory/metadata/${encodeURIComponent(lightboxImage.id)}`);
      if (!res.ok || !active) return;
      const data = await res.json().catch(() => null);
      if (active && data?.metadata) {
        setLightboxMeta(data.metadata as FactoryImageMetadata);
      }
    })();
    return () => {
      active = false;
    };
  }, [lightboxImage]);

  const detailById = useMemo(() => {
    const map = new Map<string, AdminImageDetail>();
    for (const d of status?.imageDetails ?? []) {
      map.set(d.id, d);
    }
    return map;
  }, [status?.imageDetails]);

  const activeCollection = useMemo(() => {
    if (!status?.collections || status.collections.length === 0) return null;
    if (selectedCollectionId) {
      const found = status.collections.find((c) => c.id === selectedCollectionId);
      if (found) return found;
    }
    return null;
  }, [status?.collections, selectedCollectionId]);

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
      const orphans = typeof data.orphansRemoved === 'number' && data.orphansRemoved > 0
        ? ` (${data.orphansRemoved} arquivos órfãos removidos do cache)`
        : '';
      setFeedback(
        `Catálogo recarregado: ${data.imagesCount} imagens em ${colCount} ${
          colCount === 1 ? 'coleção' : 'coleções'
        }${orphans}.`,
      );
      await loadData();
    }
  };

  const handleRebuildCache = async () => {
    setFeedback(null);
    setRebuildingCache(true);
    try {
      const res = await fetch('/admin/api/cache/rebuild', { method: 'POST' });
      if (res.ok) {
        setFeedback('Reconstrução completa do cache de imagens iniciada em segundo plano.');
        await loadData();
      }
    } finally {
      setRebuildingCache(false);
    }
  };

  const handleLogout = async () => {
    await fetch('/admin/api/logout', { method: 'POST' });
    setAuthenticated(false);
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCollectionName.trim()) return;
    setCreatingCollection(true);
    try {
      const res = await fetch('/admin/api/collections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newCollectionName.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setNewCollectionName('');
        setFeedback(`Coleção "${data.folderName}" criada com sucesso.`);
        await loadData();
      } else {
        setFeedback(data.message ?? 'Erro ao criar coleção.');
      }
    } finally {
      setCreatingCollection(false);
    }
  };

  const handleDeleteCollection = async (col: ImageCollectionGroup) => {
    if (
      !window.confirm(
        `Excluir a coleção "${col.name}" e todas as suas ${col.images.length} imagem(ns)? Esta ação não pode ser desfeita.`,
      )
    ) {
      return;
    }
    const res = await fetch(`/admin/api/collections/${encodeURIComponent(col.id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      if (selectedCollectionId === col.id) setSelectedCollectionId(null);
      setFeedback(`Coleção "${col.name}" excluída.`);
      await loadData();
    }
  };

  const handleRenameImage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lightboxImage || !renamingLabel.trim()) return;
    const res = await fetch(`/admin/api/images/${encodeURIComponent(lightboxImage.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: renamingLabel.trim() }),
    });
    if (res.ok) {
      setEditingImageName(false);
      setLightboxImage(null);
      setFeedback(`Imagem renomeada para "${renamingLabel.trim()}".`);
      await loadData();
    }
  };

  const handleDeleteImage = async (img: AdminImageDetail) => {
    if (!window.confirm(`Excluir permanentemente a imagem "${img.label}"?`)) return;
    const res = await fetch(`/admin/api/images/${encodeURIComponent(img.id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      setLightboxImage(null);
      setFeedback(`Imagem "${img.label}" excluída.`);
      await loadData();
    }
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

  const cache = status?.cache;
  const cachePct =
    cache && cache.queueTotal > 0
      ? Math.min(100, Math.round((cache.queueProcessed / cache.queueTotal) * 100))
      : 100;

  return (
    <div className="min-h-screen stage-spotlight px-4 py-8 text-cream">
      <div className="max-w-6xl mx-auto space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <BrandLogo size="sm" />
            <div>
              <h1 className="font-display text-2xl font-bold flex items-center gap-2">
                <Shield className="w-6 h-6 text-brand-gold" />
                Painel Admin
              </h1>
              <p className="text-xs text-cream/70">
                Sessões ativas, regras padrão, coleções, fábrica IA e cache de miniaturas
                {remoteUser ? ` • Autenticado via proxy: ${remoteUser}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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

        {/* 1. Active Rooms Section */}
        <section data-testid="admin-rooms-section" className="party-card rounded-3xl p-6 space-y-4">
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

        {/* 2. Default Room Settings Section */}
        {status && (
          <DefaultRoomSettingsPanel
            defaults={status.defaultRoomSettings ?? FACTORY_DEFAULT_ROOM_SETTINGS}
            factoryDefaults={status.factoryDefaultRoomSettings ?? FACTORY_DEFAULT_ROOM_SETTINGS}
            onSaved={(next) =>
              setStatus((prev) => (prev ? { ...prev, defaultRoomSettings: next } : prev))
            }
            onFeedback={setFeedback}
          />
        )}

        {/* 3. Collection Browser & Management */}
        {status?.collections && (
          <section
            data-testid="admin-collection-browser"
            className="party-card rounded-3xl p-6 space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold flex items-center gap-2">
                  <FolderOpen className="w-5 h-5 text-brand-gold" />
                  Coleções & Imagens ({status.collections.length})
                </h2>
                <p className="text-xs text-cream/65 mt-0.5">
                  Crie coleções, inspecione miniaturas, renomeie ou exclua imagens e veja o roteiro IA.
                </p>
              </div>
              <form onSubmit={handleCreateCollection} className="flex items-center gap-2">
                <input
                  type="text"
                  data-testid="input-new-collection"
                  value={newCollectionName}
                  onChange={(e) => setNewCollectionName(e.target.value)}
                  placeholder="Nova coleção..."
                  className="rounded-xl bg-plum-950/80 border border-white/20 px-3 py-1.5 text-xs text-cream focus:outline-none focus:border-brand-gold"
                />
                <button
                  type="submit"
                  data-testid="btn-create-collection"
                  disabled={creatingCollection || !newCollectionName.trim()}
                  className="cursor-pointer rounded-xl bg-brand-gold hover:bg-yellow-300 text-plum-950 font-bold px-3 py-1.5 text-xs inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  Criar
                </button>
              </form>
            </div>

            {status.collections.length === 0 ? (
              <p className="text-sm text-cream/65 py-4 text-center">
                Nenhuma imagem encontrada no diretório configurado.
              </p>
            ) : (
              <>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {status.collections.map((col) => {
                    const totalOrigBytes = col.images.reduce(
                      (acc, img) => acc + (img.sizeBytes ?? 0),
                      0,
                    );
                    const totalCacheBytes = col.images.reduce(
                      (acc, img) => acc + (detailById.get(img.id)?.cachedBytes ?? 0),
                      0,
                    );
                    const isSelected = activeCollection?.id === col.id;
                    return (
                      <button
                        key={col.id}
                        type="button"
                        data-testid={`admin-collection-btn-${col.id}`}
                        onClick={() =>
                          setSelectedCollectionId(isSelected ? null : col.id)
                        }
                        className={`text-left cursor-pointer rounded-2xl p-4 space-y-1.5 border-2 transition ${
                          isSelected
                            ? 'bg-brand-gold/15 border-brand-gold'
                            : 'bg-plum-950/60 border-white/10 hover:border-brand-teal/60'
                        }`}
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
                        <div className="text-xs text-cream/75 font-semibold">
                          {col.images.length} {col.images.length === 1 ? 'imagem' : 'imagens'} •{' '}
                          Original: {formatBytes(totalOrigBytes)}
                          {totalCacheBytes > 0 ? ` • Cache: ${formatBytes(totalCacheBytes)}` : ''}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {activeCollection && (
                  <div
                    data-testid="admin-collection-grid"
                    className="space-y-3 pt-4 border-t border-white/10"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="font-display text-lg font-bold text-brand-gold">
                        {activeCollection.name} ({activeCollection.images.length})
                      </h3>
                      <div className="flex items-center gap-3">
                        {!activeCollection.isLoose && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteCollection(activeCollection)}
                            className="cursor-pointer rounded-lg bg-red-500/20 hover:bg-red-500/35 border border-red-400/40 px-2.5 py-1 text-xs font-bold text-red-200 inline-flex items-center gap-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Excluir Coleção
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSelectedCollectionId(null)}
                          className="cursor-pointer text-xs font-bold text-cream/70 hover:text-cream underline"
                        >
                          Fechar coleção
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                      {activeCollection.images.map((img) => {
                        const detail: AdminImageDetail = detailById.get(img.id) ?? {
                          ...img,
                          cachedBytes: 0,
                          cachedVariants: [],
                        };
                        return (
                          <button
                            key={img.id}
                            type="button"
                            data-testid={`admin-thumb-${img.id}`}
                            onClick={() => setLightboxImage(detail)}
                            className="group text-left cursor-pointer rounded-2xl bg-plum-950/75 border border-white/10 hover:border-brand-gold overflow-hidden flex flex-col transition"
                          >
                            <div className="relative aspect-[4/3] w-full bg-plum-950 overflow-hidden">
                              <img
                                src={img.thumbUrl ?? buildImageVariantUrl(img.url, 'thumb')}
                                alt={img.label}
                                loading="lazy"
                                className="w-full h-full object-cover group-hover:scale-105 transition duration-200"
                              />
                              <span className="absolute top-2 right-2 rounded-lg bg-black/65 p-1.5 text-white opacity-0 group-hover:opacity-100 transition">
                                <Maximize2 className="w-3.5 h-3.5" />
                              </span>
                            </div>
                            <div className="p-2.5 space-y-1 flex-1 flex flex-col justify-between">
                              <div>
                                <div className="font-display font-bold text-sm text-cream truncate">
                                  {detail.label}
                                </div>
                                <div className="text-[10px] text-cream/55 font-mono truncate">
                                  {detail.filename}
                                </div>
                              </div>
                              <div className="space-y-1 pt-1">
                                <div className="text-[11px] font-semibold text-cream/75 flex items-center justify-between gap-1">
                                  <span>
                                    {detail.width && detail.height
                                      ? `${detail.width}×${detail.height}`
                                      : '—'}
                                  </span>
                                  <span>{formatBytes(detail.sizeBytes)}</span>
                                </div>
                                {detail.cachedVariants.length > 0 && (
                                  <div className="flex flex-wrap gap-1">
                                    {detail.cachedVariants.map((v) => (
                                      <span
                                        key={v}
                                        className="rounded bg-brand-teal/20 border border-brand-teal/40 px-1.5 py-0.5 text-[9px] font-bold uppercase text-cyan-200"
                                      >
                                        {v}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {/* 4. AI Image Factory Section */}
        <ImageFactoryPanel
          onPublished={loadData}
          onFeedback={setFeedback}
          onOpenPreview={(title, url, subtitle) => setStagingPreview({ title, url, subtitle })}
        />

        {/* 5. Cache Management Section */}
        {cache && (
          <section
            data-testid="admin-cache-section"
            className="party-card rounded-3xl p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold flex items-center gap-2">
                  <HardDrive className="w-5 h-5 text-brand-teal" />
                  Cache de Miniaturas & Downsample (WebP)
                </h2>
                <p className="text-xs text-cream/65 font-mono mt-0.5">{cache.cacheDir}</p>
              </div>
              <button
                type="button"
                disabled={rebuildingCache}
                data-testid="btn-rebuild-cache"
                onClick={() => void handleRebuildCache()}
                className="cursor-pointer rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 px-4 py-2 text-sm font-bold text-amber-100 flex items-center gap-2 disabled:opacity-50"
              >
                <RotateCcw className={`w-4 h-4 ${rebuildingCache ? 'animate-spin' : ''}`} />
                Reconstruir Cache
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="rounded-2xl bg-plum-950/60 border border-white/10 p-3.5">
                <div className="text-[11px] font-bold uppercase text-cream/60">Espaço em Disco</div>
                <div className="font-display text-2xl font-bold text-cream mt-0.5">
                  {formatBytes(cache.totalBytes)}
                </div>
              </div>
              <div className="rounded-2xl bg-plum-950/60 border border-white/10 p-3.5">
                <div className="text-[11px] font-bold uppercase text-cream/60">Variantes Geradas</div>
                <div className="font-display text-2xl font-bold text-cream mt-0.5">
                  {cache.totalFiles} arquivos
                </div>
              </div>
              <div className="rounded-2xl bg-plum-950/60 border border-white/10 p-3.5 col-span-2 sm:col-span-1">
                <div className="text-[11px] font-bold uppercase text-cream/60">Fila em Segundo Plano</div>
                <div className="font-display text-lg font-bold mt-1 flex items-center gap-1.5">
                  {cache.processing ? (
                    <>
                      <Loader2 className="w-4 h-4 text-brand-gold animate-spin shrink-0" />
                      <span className="text-brand-gold">
                        Processando ({cache.queueProcessed}/{cache.queueTotal})
                      </span>
                    </>
                  ) : (
                    <span className="text-emerald-300">Em dia</span>
                  )}
                </div>
              </div>
            </div>

            {cache.processing && cache.queueTotal > 0 && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs font-bold text-cream/75">
                  <span>Pré-gerando tiers (Thumb, 720p, 1080p, 4K)</span>
                  <span className="tabular-nums">{cachePct}%</span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-plum-950/90 overflow-hidden border border-white/10">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-brand-teal via-brand-gold to-brand-tangerine transition-all duration-300"
                    style={{ width: `${Math.max(4, cachePct)}%` }}
                  />
                </div>
              </div>
            )}
          </section>
        )}
      </div>

      {/* Lightbox Preview Modal */}
      {lightboxImage && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="admin-image-lightbox"
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="party-card rounded-3xl max-w-5xl w-full max-h-[92vh] overflow-hidden flex flex-col border-2 border-white/20"
          >
            <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 border-b border-white/10">
              <div className="min-w-0 flex-1">
                {editingImageName ? (
                  <form onSubmit={handleRenameImage} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={renamingLabel}
                      onChange={(e) => setRenamingLabel(e.target.value)}
                      autoFocus
                      className="rounded-lg bg-plum-950 border border-brand-gold px-3 py-1 text-sm text-cream"
                    />
                    <button
                      type="submit"
                      className="cursor-pointer rounded-lg bg-brand-gold text-plum-950 font-bold px-3 py-1 text-xs"
                    >
                      Salvar
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingImageName(false)}
                      className="cursor-pointer text-xs text-cream/70 hover:text-cream"
                    >
                      Cancelar
                    </button>
                  </form>
                ) : (
                  <h3 className="font-display text-xl font-bold text-cream truncate flex items-center gap-2">
                    {lightboxImage.label}
                    <button
                      type="button"
                      onClick={() => setEditingImageName(true)}
                      title="Renomear imagem"
                      className="cursor-pointer rounded-lg bg-white/10 hover:bg-white/20 p-1 text-cream/80"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </h3>
                )}
                <p className="text-xs text-cream/70 font-mono truncate">
                  {lightboxImage.collectionName} / {lightboxImage.filename}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleDeleteImage(lightboxImage)}
                  className="cursor-pointer rounded-xl bg-red-500/20 hover:bg-red-500/40 border border-red-400/40 px-3 py-1.5 text-xs font-bold text-red-100 inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Excluir
                </button>
                <a
                  href={buildImageVariantUrl(lightboxImage.url, 'original')}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-xl bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-bold text-cream inline-flex items-center gap-1.5"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Original
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  aria-label="Fechar preview"
                  data-testid="btn-close-lightbox"
                  className="cursor-pointer rounded-xl bg-white/10 hover:bg-red-500/40 p-2 text-cream"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 bg-plum-950/90 flex items-center justify-center p-4 overflow-hidden">
              <img
                src={buildImageVariantUrl(lightboxImage.url, 'hd')}
                alt={lightboxImage.label}
                className="max-w-full max-h-[68vh] object-contain rounded-xl"
              />
            </div>

            <div className="px-5 py-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs font-semibold text-cream/80">
              <div className="flex flex-wrap gap-4">
                <span>
                  Resolução:{' '}
                  <strong className="text-cream">
                    {lightboxImage.width && lightboxImage.height
                      ? `${lightboxImage.width} × ${lightboxImage.height} px`
                      : 'Indisponível'}
                  </strong>
                </span>
                <span>
                  Original: <strong className="text-cream">{formatBytes(lightboxImage.sizeBytes)}</strong>
                </span>
                <span>
                  Cache WebP:{' '}
                  <strong className="text-emerald-300">
                    {formatBytes(lightboxImage.cachedBytes)}
                  </strong>
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {lightboxImage.cachedVariants.map((v) => (
                  <span
                    key={v}
                    className="rounded-full bg-brand-teal/25 border border-brand-teal/50 px-2 py-0.5 text-[10px] font-bold uppercase text-cyan-100"
                  >
                    {v}
                  </span>
                ))}
              </div>
            </div>
            {lightboxMeta && (
              <div className="px-5 py-3 border-t border-white/10 bg-plum-950/60 text-xs space-y-1">
                <div className="font-bold text-brand-gold flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  Gerada pela Fábrica IA — Tema: "{lightboxMeta.theme}" ({lightboxMeta.imageModel})
                </div>
                <div className="text-cream/75">
                  {lightboxMeta.plan.thematicObjects.length + lightboxMeta.plan.surrealObjects.length}{' '}
                  objetos • {lightboxMeta.plan.lettersCovered.length} letras PT-BR:{' '}
                  <span className="font-mono text-emerald-300">
                    {lightboxMeta.plan.lettersCovered.join(' ')}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Staging High-Res Preview Modal */}
      {stagingPreview && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setStagingPreview(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="party-card rounded-3xl max-w-5xl w-full max-h-[92vh] overflow-hidden flex flex-col border-2 border-brand-gold/40"
          >
            <div className="px-5 py-3.5 flex items-center justify-between gap-3 border-b border-white/10">
              <div className="min-w-0">
                <h3 className="font-display text-xl font-bold text-cream truncate">
                  {stagingPreview.title}
                </h3>
                {stagingPreview.subtitle && (
                  <p className="text-xs text-cream/70 truncate">{stagingPreview.subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setStagingPreview(null)}
                className="cursor-pointer rounded-xl bg-white/10 hover:bg-red-500/40 p-2 text-cream"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 min-h-0 bg-plum-950/90 flex items-center justify-center p-4 overflow-hidden">
              <img
                src={stagingPreview.url}
                alt={stagingPreview.title}
                className="max-w-full max-h-[75vh] object-contain rounded-xl"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
