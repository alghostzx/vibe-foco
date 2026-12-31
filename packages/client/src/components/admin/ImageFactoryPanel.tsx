import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Sparkles,
  Layers,
  Loader2,
  Check,
  Trash2,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  XCircle,
  AlertTriangle,
  Wand2,
  Maximize2,
  FolderPlus,
} from 'lucide-react';
import type {
  FactoryBatchJob,
  FactoryStagingItem,
  FactoryStatusResponse,
  SceneArchetype,
} from '@vibe-foco/shared';

interface CollectionFolderOption {
  folderName: string;
  displayName: string;
}

interface ExtendedFactoryStatus extends FactoryStatusResponse {
  collectionFolders?: CollectionFolderOption[];
}

interface ImageFactoryPanelProps {
  onPublished: () => Promise<void>;
  onFeedback: (msg: string) => void;
  onOpenPreview: (title: string, imageUrl: string, subtitle?: string) => void;
}

function formatBytes(bytes: number | undefined): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const STATUS_LABELS: Record<FactoryStagingItem['status'], { label: string; cls: string }> = {
  queued: { label: 'Na fila', cls: 'bg-white/15 text-cream/85' },
  planning: { label: 'Planejando roteiro...', cls: 'bg-brand-teal/25 text-cyan-200' },
  generating: { label: 'Gerando 4K...', cls: 'bg-brand-gold/25 text-yellow-200' },
  ready: { label: 'Pronta p/ revisão', cls: 'bg-emerald-500/25 text-emerald-200' },
  error: { label: 'Erro', cls: 'bg-red-500/25 text-red-200' },
  published: { label: 'Publicada', cls: 'bg-purple-500/25 text-purple-200' },
};

interface EditablePlanDraft {
  title: string;
  archetype: SceneArchetype;
  settingDescription: string;
  thematicObjectsText: string;
  surrealObjectsText: string;
  imagePrompt: string;
}

export const ImageFactoryPanel: React.FC<ImageFactoryPanelProps> = ({
  onPublished,
  onFeedback,
  onOpenPreview,
}) => {
  const [factory, setFactory] = useState<ExtendedFactoryStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<'single' | 'batch'>('single');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Single mode state
  const [singleTheme, setSingleTheme] = useState('');
  const [singleCollection, setSingleCollection] = useState('');
  const [submittingSingle, setSubmittingSingle] = useState(false);

  // Batch mode state
  const [batchCollection, setBatchCollection] = useState('');
  const [umbrellaTheme, setUmbrellaTheme] = useState('');
  const [suggestCount, setSuggestCount] = useState(6);
  const [suggesting, setSuggesting] = useState(false);
  const [batchThemesText, setBatchThemesText] = useState('');
  const [submittingBatch, setSubmittingBatch] = useState(false);

  // Staging interactions
  const [expandedPlanIds, setExpandedPlanIds] = useState<Record<string, boolean>>({});
  const [planDrafts, setPlanDrafts] = useState<Record<string, EditablePlanDraft>>({});
  const [publishTargets, setPublishTargets] = useState<Record<string, { collection: string; title: string }>>({});
  const [busyItemIds, setBusyItemIds] = useState<Record<string, boolean>>({});

  const loadFactory = useCallback(async () => {
    try {
      const res = await fetch('/admin/api/factory/status');
      if (!res.ok) return;
      const data = (await res.json()) as ExtendedFactoryStatus;
      setFactory(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFactory();
  }, [loadFactory]);

  const hasActiveWork = useMemo(() => {
    if (!factory) return false;
    const activeItem = (factory.stagingItems ?? []).some(
      (i) => i.status === 'queued' || i.status === 'planning' || i.status === 'generating',
    );
    const activeBatch = (factory.batches ?? []).some((b) => b.status === 'running');
    return activeItem || activeBatch;
  }, [factory]);

  useEffect(() => {
    if (!hasActiveWork) return;
    const id = window.setInterval(() => {
      void loadFactory();
    }, 2500);
    return () => window.clearInterval(id);
  }, [hasActiveWork, loadFactory]);

  const folderOptions = factory?.collectionFolders ?? [];
  const visibleBatches = useMemo(
    () => (factory?.batches ?? []).filter((b) => b.total > 0),
    [factory?.batches],
  );

  const handleGenerateSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!singleTheme.trim()) return;
    setErrorMsg(null);
    setSubmittingSingle(true);
    try {
      const res = await fetch('/admin/api/factory/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          theme: singleTheme.trim(),
          targetCollection: singleCollection.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.message ?? 'Falha ao iniciar geração.');
        return;
      }
      setSingleTheme('');
      onFeedback(`Geração 4K iniciada para "${data.item?.theme ?? singleTheme}".`);
      await loadFactory();
    } finally {
      setSubmittingSingle(false);
    }
  };

  const handleSuggestSubthemes = async () => {
    if (!umbrellaTheme.trim()) return;
    setErrorMsg(null);
    setSuggesting(true);
    try {
      const res = await fetch('/admin/api/factory/suggest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme: umbrellaTheme.trim(), count: suggestCount }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.message ?? 'Falha ao sugerir subtemas.');
        return;
      }
      const list = Array.isArray(data.subthemes) ? (data.subthemes as string[]) : [];
      setBatchThemesText(list.join('\n'));
      if (!batchCollection.trim()) {
        setBatchCollection(umbrellaTheme.trim());
      }
    } finally {
      setSuggesting(false);
    }
  };

  const parsedBatchThemes = useMemo(
    () =>
      batchThemesText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
    [batchThemesText],
  );

  const handleStartBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedBatchThemes.length === 0) return;
    const colName = batchCollection.trim() || umbrellaTheme.trim() || 'Nova-Colecao-IA';
    setErrorMsg(null);
    setSubmittingBatch(true);
    try {
      const res = await fetch('/admin/api/factory/batches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: colName,
          targetCollection: colName,
          themes: parsedBatchThemes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.message ?? 'Falha ao iniciar lote.');
        return;
      }
      setBatchThemesText('');
      onFeedback(`Lote "${colName}" iniciado com ${parsedBatchThemes.length} imagens em 4K.`);
      await loadFactory();
    } finally {
      setSubmittingBatch(false);
    }
  };

  const handleCancelBatch = async (batchId: string) => {
    const res = await fetch(`/admin/api/factory/batches/${encodeURIComponent(batchId)}/cancel`, {
      method: 'POST',
    });
    if (res.ok) {
      onFeedback('Lote cancelado.');
      await loadFactory();
    }
  };

  const toggleExpandPlan = (item: FactoryStagingItem) => {
    const next = !expandedPlanIds[item.id];
    setExpandedPlanIds((prev) => ({ ...prev, [item.id]: next }));
    if (next && item.plan && !planDrafts[item.id]) {
      setPlanDrafts((prev) => ({
        ...prev,
        [item.id]: {
          title: item.plan!.title,
          archetype: item.plan!.archetype,
          settingDescription: item.plan!.settingDescription,
          thematicObjectsText: item.plan!.thematicObjects.join(', '),
          surrealObjectsText: item.plan!.surrealObjects.join(', '),
          imagePrompt: item.plan!.imagePrompt,
        },
      }));
    }
  };

  const handleRegenerate = async (item: FactoryStagingItem, regeneratePlan: boolean) => {
    setBusyItemIds((prev) => ({ ...prev, [item.id]: true }));
    setErrorMsg(null);
    try {
      const draft = planDrafts[item.id];
      const payload = regeneratePlan
        ? { regeneratePlan: true }
        : {
            regeneratePlan: false,
            ...(draft
              ? {
                  plan: {
                    title: draft.title.trim() || item.title,
                    archetype: draft.archetype,
                    settingDescription: draft.settingDescription.trim(),
                    thematicObjects: draft.thematicObjectsText
                      .split(/[,\n]/)
                      .map((s) => s.trim())
                      .filter(Boolean),
                    surrealObjects: draft.surrealObjectsText
                      .split(/[,\n]/)
                      .map((s) => s.trim())
                      .filter(Boolean),
                    imagePrompt: draft.imagePrompt.trim(),
                  },
                }
              : {}),
          };

      const res = await fetch(
        `/admin/api/factory/staging/${encodeURIComponent(item.id)}/regenerate`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.message ?? 'Erro ao regerar imagem.');
        return;
      }
      if (regeneratePlan) {
        setPlanDrafts((prev) => {
          const next = { ...prev };
          delete next[item.id];
          return next;
        });
        setPublishTargets((prev) => {
          const cur = prev[item.id];
          if (!cur) return prev;
          return { ...prev, [item.id]: { ...cur, title: '' } };
        });
      }
      onFeedback(`Regeração 4K iniciada para "${item.title}".`);
      await loadFactory();
    } finally {
      setBusyItemIds((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  const handlePublish = async (item: FactoryStagingItem) => {
    const target = publishTargets[item.id];
    const collectionFolder =
      target?.collection?.trim() ||
      item.targetCollection?.trim() ||
      folderOptions[0]?.folderName ||
      'Colecao-IA';
    const title = target?.title?.trim() || item.title;

    setBusyItemIds((prev) => ({ ...prev, [item.id]: true }));
    setErrorMsg(null);
    try {
      const res = await fetch(
        `/admin/api/factory/staging/${encodeURIComponent(item.id)}/publish`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ collectionFolder, title }),
        },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.message ?? 'Erro ao publicar imagem.');
        return;
      }
      onFeedback(`Imagem "${title}" publicada na coleção "${collectionFolder}"!`);
      await Promise.all([loadFactory(), onPublished()]);
    } finally {
      setBusyItemIds((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  const handleDiscard = async (item: FactoryStagingItem) => {
    setBusyItemIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      const res = await fetch(`/admin/api/factory/staging/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        await loadFactory();
      }
    } finally {
      setBusyItemIds((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  const renderBatchCard = (batch: FactoryBatchJob) => {
    const done = batch.completed + batch.failed;
    const pct = batch.total > 0 ? Math.min(100, Math.round((done / batch.total) * 100)) : 0;
    return (
      <div
        key={batch.id}
        className="rounded-2xl bg-plum-950/70 border border-white/15 p-4 space-y-2.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="font-display font-bold text-base text-brand-gold">{batch.name}</span>
            <span className="ml-2 text-xs text-cream/70">
              Coleção: <strong className="text-cream">{batch.targetCollection}</strong>
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-cream/85 tabular-nums">
              {batch.completed}/{batch.total} prontas
              {batch.failed > 0 ? ` • ${batch.failed} erro(s)` : ''}
            </span>
            {batch.status === 'running' && (
              <button
                type="button"
                onClick={() => void handleCancelBatch(batch.id)}
                className="cursor-pointer rounded-lg bg-red-500/20 hover:bg-red-500/35 border border-red-400/40 px-2.5 py-1 text-xs font-bold text-red-100 inline-flex items-center gap-1"
              >
                <XCircle className="w-3.5 h-3.5" />
                Cancelar
              </button>
            )}
          </div>
        </div>
        <div className="w-full h-2 rounded-full bg-plum-950 overflow-hidden border border-white/10">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              batch.status === 'cancelled'
                ? 'bg-amber-400'
                : batch.status === 'failed'
                  ? 'bg-red-400'
                  : 'bg-gradient-to-r from-brand-teal via-brand-gold to-emerald-400'
            }`}
            style={{ width: `${Math.max(4, pct)}%` }}
          />
        </div>
      </div>
    );
  };

  return (
    <section
      data-testid="admin-factory-section"
      className="party-card rounded-3xl p-6 space-y-6 border border-brand-gold/25"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-brand-gold" />
            Fábrica de Imagens IA — Estilo Focus 4K
          </h2>
          <p className="text-xs text-cream/70 mt-0.5">
            Pipeline em 2 etapas (Roteirista denso PT-BR → Ilustração retrô 4K) com revisão em staging antes de publicar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {factory && (
            <span
              className={`rounded-full px-3 py-1 text-[11px] font-bold border ${
                factory.configured
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : 'bg-amber-500/20 border-amber-400/50 text-amber-100'
              }`}
            >
              {factory.configured
                ? `Gemini ativo (${factory.textModel} + ${factory.imageModel})`
                : 'GEMINI_API_KEY não configurada'}
            </span>
          )}
          <button
            type="button"
            onClick={() => void loadFactory()}
            className="cursor-pointer rounded-xl bg-white/10 hover:bg-white/20 p-2 text-cream"
            title="Atualizar fila da fábrica"
          >
            <RefreshCw className={`w-4 h-4 ${hasActiveWork ? 'animate-spin text-brand-gold' : ''}`} />
          </button>
        </div>
      </div>

      {!loading && factory && !factory.configured && (
        <div className="rounded-2xl bg-amber-500/15 border border-amber-400/40 p-4 text-sm text-amber-100 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div>
            <strong>Chave Gemini ausente:</strong> configure a variável de ambiente{' '}
            <code className="font-mono bg-black/30 px-1.5 py-0.5 rounded">GEMINI_API_KEY</code> ou
            adicione o arquivo <code className="font-mono bg-black/30 px-1.5 py-0.5 rounded">GEMINI_API_KEY</code>{' '}
            na raiz do servidor e reinicie.
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-2xl bg-red-500/20 border border-red-400/50 px-4 py-3 text-sm font-bold text-red-100">
          {errorMsg}
        </div>
      )}

      {/* Mode Tabs */}
      <div className="flex items-center gap-2 border-b border-white/10 pb-3">
        <button
          type="button"
          data-testid="factory-tab-single"
          onClick={() => setMode('single')}
          className={`cursor-pointer rounded-xl px-4 py-2 text-sm font-bold inline-flex items-center gap-2 transition ${
            mode === 'single'
              ? 'bg-brand-gold text-plum-950'
              : 'bg-white/10 text-cream hover:bg-white/20'
          }`}
        >
          <Wand2 className="w-4 h-4" />
          Individual (1 Clique)
        </button>
        <button
          type="button"
          data-testid="factory-tab-batch"
          onClick={() => setMode('batch')}
          className={`cursor-pointer rounded-xl px-4 py-2 text-sm font-bold inline-flex items-center gap-2 transition ${
            mode === 'batch'
              ? 'bg-brand-gold text-plum-950'
              : 'bg-white/10 text-cream hover:bg-white/20'
          }`}
        >
          <Layers className="w-4 h-4" />
          Coleção em Lote
        </button>
      </div>

      {/* Single Generation Form */}
      {mode === 'single' && (
        <form onSubmit={handleGenerateSingle} className="grid sm:grid-cols-12 gap-3 items-end">
          <div className="sm:col-span-6 space-y-1">
            <label className="text-xs font-bold uppercase text-cream/70">
              Palavra, frase ou expressão
            </label>
            <input
              type="text"
              data-testid="factory-single-theme"
              value={singleTheme}
              onChange={(e) => setSingleTheme(e.target.value)}
              placeholder="Ex: Biblioteca Submarina, Estação de Trem na Selva..."
              disabled={!factory?.configured || submittingSingle}
              className="w-full rounded-xl bg-plum-950/80 border border-white/20 px-4 py-2.5 text-sm text-cream focus:outline-none focus:border-brand-gold"
            />
          </div>
          <div className="sm:col-span-3 space-y-1">
            <label className="text-xs font-bold uppercase text-cream/70">
              Coleção destino (opcional)
            </label>
            <input
              type="text"
              list="factory-collection-folders"
              value={singleCollection}
              onChange={(e) => setSingleCollection(e.target.value)}
              placeholder="Escolher ou digitar nova"
              disabled={!factory?.configured || submittingSingle}
              className="w-full rounded-xl bg-plum-950/80 border border-white/20 px-3 py-2.5 text-sm text-cream focus:outline-none focus:border-brand-gold"
            />
          </div>
          <div className="sm:col-span-3">
            <button
              type="submit"
              data-testid="factory-single-submit"
              disabled={!factory?.configured || submittingSingle || !singleTheme.trim()}
              className="w-full cursor-pointer rounded-xl bg-brand-gold hover:bg-yellow-300 text-plum-950 font-display font-bold py-2.5 px-4 text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {submittingSingle ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4" />
              )}
              Gerar 4K
            </button>
          </div>
        </form>
      )}

      {/* Batch Generation Form */}
      {mode === 'batch' && (
        <form onSubmit={handleStartBatch} className="space-y-4">
          <div className="grid sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-6 space-y-1">
              <label className="text-xs font-bold uppercase text-cream/70">
                Expandir tema guarda-chuva via IA (opcional)
              </label>
              <input
                type="text"
                value={umbrellaTheme}
                onChange={(e) => setUmbrellaTheme(e.target.value)}
                placeholder="Ex: Viagem no Tempo, Voltas ao Mundo, Contos Absurdos..."
                disabled={!factory?.configured || suggesting}
                className="w-full rounded-xl bg-plum-950/80 border border-white/20 px-4 py-2.5 text-sm text-cream focus:outline-none focus:border-brand-gold"
              />
            </div>
            <div className="sm:col-span-2 space-y-1">
              <label className="text-xs font-bold uppercase text-cream/70">Qtd.</label>
              <input
                type="number"
                min={1}
                max={24}
                value={suggestCount}
                onChange={(e) => setSuggestCount(Math.max(1, Math.min(24, Number(e.target.value) || 6)))}
                className="w-full rounded-xl bg-plum-950/80 border border-white/20 px-3 py-2.5 text-sm text-cream focus:outline-none focus:border-brand-gold"
              />
            </div>
            <div className="sm:col-span-4">
              <button
                type="button"
                onClick={() => void handleSuggestSubthemes()}
                disabled={!factory?.configured || suggesting || !umbrellaTheme.trim()}
                className="w-full cursor-pointer rounded-xl bg-brand-teal hover:bg-cyan-500 text-white font-bold py-2.5 px-4 text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {suggesting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
                Sugerir {suggestCount} Subtemas
              </button>
            </div>
          </div>

          <div className="grid sm:grid-cols-12 gap-3 items-start">
            <div className="sm:col-span-8 space-y-1">
              <label className="text-xs font-bold uppercase text-cream/70">
                Lista de temas/frases (1 por linha — editável antes de iniciar)
              </label>
              <textarea
                rows={5}
                data-testid="factory-batch-themes"
                value={batchThemesText}
                onChange={(e) => setBatchThemesText(e.target.value)}
                placeholder={'Mercado Flutuante de Veneza\nOficina de Relógios Gigantes\nCirco na Estação Polar'}
                className="w-full rounded-xl bg-plum-950/80 border border-white/20 px-4 py-2.5 text-sm text-cream focus:outline-none focus:border-brand-gold font-mono"
              />
            </div>
            <div className="sm:col-span-4 space-y-3">
              <div className="space-y-1">
                <label className="text-xs font-bold uppercase text-cream/70">
                  Nome da Coleção Destino
                </label>
                <input
                  type="text"
                  list="factory-collection-folders"
                  value={batchCollection}
                  onChange={(e) => setBatchCollection(e.target.value)}
                  placeholder="Ex: Coleção-Viagem-no-Tempo"
                  className="w-full rounded-xl bg-plum-950/80 border border-white/20 px-3 py-2.5 text-sm text-cream focus:outline-none focus:border-brand-gold"
                />
              </div>
              <button
                type="submit"
                data-testid="factory-batch-submit"
                disabled={!factory?.configured || submittingBatch || parsedBatchThemes.length === 0}
                className="w-full cursor-pointer rounded-xl bg-brand-gold hover:bg-yellow-300 text-plum-950 font-display font-bold py-2.5 px-4 text-sm inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {submittingBatch ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Layers className="w-4 h-4" />
                )}
                Iniciar Lote 4K ({parsedBatchThemes.length})
              </button>
            </div>
          </div>
        </form>
      )}

      <datalist id="factory-collection-folders">
        {folderOptions.map((f) => (
          <option key={f.folderName} value={f.folderName}>
            {f.displayName}
          </option>
        ))}
      </datalist>

      {/* Active / Recent Batches */}
      {factory && visibleBatches.length > 0 && (
        <div className="space-y-2.5 pt-2 border-t border-white/10">
          <h3 className="text-xs font-bold uppercase tracking-wider text-cream/70">
            Lotes Recentes ({visibleBatches.length})
          </h3>
          <div className="space-y-2">
            {visibleBatches.slice(0, 5).map(renderBatchCard)}
          </div>
        </div>
      )}

      {/* Staging Review Area */}
      {factory && (factory.stagingItems?.length ?? 0) > 0 && (
        <div className="space-y-3 pt-2 border-t border-white/10">
          <h3 className="font-display text-lg font-bold text-cream flex items-center gap-2">
            Área de Revisão / Staging ({factory.stagingItems.length})
          </h3>

          <div className="grid md:grid-cols-2 gap-4">
            {factory.stagingItems.map((item) => {
              const badge = STATUS_LABELS[item.status];
              const isBusy = Boolean(busyItemIds[item.id]);
              const isExpanded = Boolean(expandedPlanIds[item.id]);
              const draft = planDrafts[item.id];
              const pubTarget = publishTargets[item.id] ?? {
                collection: item.targetCollection || folderOptions[0]?.folderName || 'Colecao-IA',
                title: item.title,
              };

              return (
                <div
                  key={item.id}
                  data-testid={`factory-staging-${item.id}`}
                  className="rounded-2xl bg-plum-950/75 border border-white/15 overflow-hidden flex flex-col"
                >
                  {/* Preview Header */}
                  <div className="relative aspect-[4/3] w-full bg-plum-950 flex items-center justify-center overflow-hidden">
                    {item.thumbUrl ? (
                      <>
                        <img
                          src={item.thumbUrl}
                          alt={item.title}
                          className="w-full h-full object-cover"
                        />
                        {item.previewUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenPreview(
                                item.title,
                                item.previewUrl!,
                                `${item.width ?? '?'}×${item.height ?? '?'} • ${formatBytes(item.sizeBytes)} • Tema: ${item.theme}`,
                              )
                            }
                            className="cursor-pointer absolute top-2.5 right-2.5 rounded-xl bg-black/70 hover:bg-black/90 p-2 text-white"
                            title="Abrir preview em alta resolução"
                          >
                            <Maximize2 className="w-4 h-4" />
                          </button>
                        )}
                      </>
                    ) : (
                      <div className="text-center p-6 space-y-2">
                        {item.status === 'error' ? (
                          <AlertTriangle className="w-8 h-8 text-red-400 mx-auto" />
                        ) : (
                          <Loader2 className="w-8 h-8 text-brand-gold animate-spin mx-auto" />
                        )}
                        <div className="text-xs font-bold text-cream/80">{badge.label}</div>
                      </div>
                    )}

                    <span
                      className={`absolute top-2.5 left-2.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold backdrop-blur-sm ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  </div>

                  {/* Body */}
                  <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                    <div className="space-y-1.5">
                      <div className="font-display font-bold text-base text-cream leading-tight">
                        {item.title}
                      </div>
                      <div className="text-xs text-cream/65">
                        Tema: <span className="text-cream/90">{item.theme}</span>
                      </div>
                      <div className="flex flex-wrap gap-2 text-[11px] text-cream/70">
                        {item.width && item.height && (
                          <span>
                            {item.width}×{item.height} ({formatBytes(item.sizeBytes)})
                          </span>
                        )}
                        {item.plan && (
                          <span className="text-emerald-300 font-bold">
                            {item.plan.thematicObjects.length + item.plan.surrealObjects.length} objetos •{' '}
                            {item.plan.lettersCovered.length} letras PT-BR
                          </span>
                        )}
                      </div>
                      {item.error && (
                        <div className="rounded-xl bg-red-500/15 border border-red-400/40 p-2.5 text-xs text-red-200">
                          {item.error}
                        </div>
                      )}
                    </div>

                    {/* Expandable Scene Plan Editor */}
                    {item.plan && (
                      <div className="border-t border-white/10 pt-2">
                        <button
                          type="button"
                          onClick={() => toggleExpandPlan(item)}
                          className="w-full cursor-pointer flex items-center justify-between text-xs font-bold text-brand-gold hover:text-yellow-200 py-1"
                        >
                          <span>Ver / Editar Roteiro de Objetos</span>
                          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>

                        {isExpanded && draft && (
                          <div className="mt-2 space-y-2.5 text-xs">
                            <div>
                              <span className="font-bold text-cream/70">Letras PT-BR cobertas:</span>{' '}
                              <span className="font-mono text-emerald-300">
                                {item.plan.lettersCovered.join(' ')}
                              </span>
                            </div>
                            <div className="space-y-1">
                              <label className="font-bold text-cream/70">Objetos Temáticos</label>
                              <textarea
                                rows={2}
                                value={draft.thematicObjectsText}
                                onChange={(e) =>
                                  setPlanDrafts((prev) => ({
                                    ...prev,
                                    [item.id]: { ...draft, thematicObjectsText: e.target.value },
                                  }))
                                }
                                className="w-full rounded-lg bg-black/35 border border-white/15 p-2 text-cream"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="font-bold text-cream/70">Intrusos Surreais</label>
                              <textarea
                                rows={2}
                                value={draft.surrealObjectsText}
                                onChange={(e) =>
                                  setPlanDrafts((prev) => ({
                                    ...prev,
                                    [item.id]: { ...draft, surrealObjectsText: e.target.value },
                                  }))
                                }
                                className="w-full rounded-lg bg-black/35 border border-white/15 p-2 text-cream"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="font-bold text-cream/70">Prompt Visual (EN)</label>
                              <textarea
                                rows={4}
                                value={draft.imagePrompt}
                                onChange={(e) =>
                                  setPlanDrafts((prev) => ({
                                    ...prev,
                                    [item.id]: { ...draft, imagePrompt: e.target.value },
                                  }))
                                }
                                className="w-full rounded-lg bg-black/35 border border-white/15 p-2 text-cream font-mono text-[11px]"
                              />
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleRegenerate(item, false)}
                                className="cursor-pointer rounded-lg bg-brand-teal hover:bg-cyan-500 px-3 py-1.5 font-bold text-white inline-flex items-center gap-1.5"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                Regerar 4K com este Roteiro
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleRegenerate(item, true)}
                                className="cursor-pointer rounded-lg bg-white/10 hover:bg-white/20 px-3 py-1.5 font-bold text-cream inline-flex items-center gap-1.5"
                              >
                                <Sparkles className="w-3.5 h-3.5" />
                                Novo Roteiro + 4K
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Publish / Actions Footer */}
                    {item.status === 'ready' && (
                      <div className="space-y-2 pt-2 border-t border-white/10">
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={pubTarget.title}
                            onChange={(e) =>
                              setPublishTargets((prev) => ({
                                ...prev,
                                [item.id]: { ...pubTarget, title: e.target.value },
                              }))
                            }
                            placeholder="Nome da imagem"
                            className="rounded-lg bg-black/35 border border-white/15 px-2.5 py-1.5 text-xs text-cream"
                          />
                          <input
                            type="text"
                            list="factory-collection-folders"
                            value={pubTarget.collection}
                            onChange={(e) =>
                              setPublishTargets((prev) => ({
                                ...prev,
                                [item.id]: { ...pubTarget, collection: e.target.value },
                              }))
                            }
                            placeholder="Coleção destino"
                            className="rounded-lg bg-black/35 border border-white/15 px-2.5 py-1.5 text-xs text-cream"
                          />
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            data-testid={`factory-publish-${item.id}`}
                            onClick={() => void handlePublish(item)}
                            className="flex-1 cursor-pointer rounded-xl bg-emerald-500 hover:bg-emerald-400 text-plum-950 font-bold py-2 px-3 text-xs inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                          >
                            <Check className="w-4 h-4" />
                            Aprovar e Publicar
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRegenerate(item, true)}
                            title="Gerar outra versão"
                            className="cursor-pointer rounded-xl bg-white/10 hover:bg-white/20 p-2 text-cream"
                          >
                            <RefreshCw className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDiscard(item)}
                            title="Descartar"
                            className="cursor-pointer rounded-xl bg-red-500/20 hover:bg-red-500/35 p-2 text-red-200"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    )}

                    {item.status === 'error' && (
                      <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRegenerate(item, !item.plan)}
                          className="flex-1 cursor-pointer rounded-xl bg-brand-teal hover:bg-cyan-500 text-white font-bold py-2 px-3 text-xs inline-flex items-center justify-center gap-1.5"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Tentar Novamente
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDiscard(item)}
                          className="cursor-pointer rounded-xl bg-red-500/20 hover:bg-red-500/35 p-2 text-red-200"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}

                    {item.status === 'published' && (
                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10 text-xs">
                        <span className="text-emerald-300 font-semibold truncate inline-flex items-center gap-1">
                          <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                          {item.publishedCollection}/{item.publishedFilename}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleDiscard(item)}
                          className="cursor-pointer text-cream/60 hover:text-cream underline shrink-0"
                        >
                          Limpar
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
