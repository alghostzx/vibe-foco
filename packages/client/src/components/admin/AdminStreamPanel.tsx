import React, { useState } from 'react';
import { Tv, Cpu, Power, StopCircle, CheckCircle2, AlertCircle } from 'lucide-react';
import {
  TV_STREAM_RESOLUTION_OPTIONS,
  type AdminStreamStatus,
  type TvStreamResolution,
} from '@vibe-foco/shared';

interface AdminStreamPanelProps {
  stream: AdminStreamStatus;
  onUpdated: () => Promise<void>;
  onFeedback: (msg: string) => void;
}

export const AdminStreamPanel: React.FC<AdminStreamPanelProps> = ({
  stream,
  onUpdated,
  onFeedback,
}) => {
  const [saving, setSaving] = useState(false);

  const patchConfig = async (patch: {
    enabled?: boolean;
    maxConcurrent?: number;
    defaultResolution?: TvStreamResolution;
  }) => {
    setSaving(true);
    try {
      const res = await fetch('/admin/api/stream/config', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
      if (res.ok) {
        onFeedback('Configuração de Stream GPU atualizada.');
        await onUpdated();
      }
    } finally {
      setSaving(false);
    }
  };

  const stopSession = async (code: string) => {
    setSaving(true);
    try {
      const res = await fetch(`/admin/api/stream/sessions/${encodeURIComponent(code)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        onFeedback(`Stream da sala ${code} encerrado (TV revertida para Nativo).`);
        await onUpdated();
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      data-testid="admin-stream-section"
      className="party-card rounded-3xl p-6 space-y-4 border border-brand-teal/25"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold flex items-center gap-2">
            <Tv className="w-5 h-5 text-brand-teal" />
            Stream Remoto de TV (GPU / MSE H.264)
          </h2>
          <p className="text-xs text-cream/70 mt-0.5">
            Renderiza a tela da TV no servidor com aceleração NVIDIA NVENC e transmite vídeo 720p/1080p/4K30 para Smart TVs fracas.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`rounded-full px-3 py-1 text-[11px] font-bold border inline-flex items-center gap-1.5 ${
              !stream.configured
                ? 'bg-white/10 border-white/15 text-cream/70'
                : stream.online
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : 'bg-amber-500/20 border-amber-400/50 text-amber-100'
            }`}
          >
            {!stream.configured ? (
              'STREAMER_URL não configurada'
            ) : stream.online ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5" />
                Sidecar Online ({stream.encoder})
              </>
            ) : (
              <>
                <AlertCircle className="w-3.5 h-3.5" />
                Sidecar Offline
              </>
            )}
          </span>

          {stream.configured && (
            <button
              type="button"
              disabled={saving}
              data-testid="btn-admin-toggle-stream"
              onClick={() => void patchConfig({ enabled: !stream.enabled })}
              className={`cursor-pointer rounded-xl px-4 py-2 text-xs font-bold inline-flex items-center gap-1.5 transition disabled:opacity-50 ${
                stream.enabled
                  ? 'bg-emerald-500 text-plum-950 hover:bg-emerald-400'
                  : 'bg-white/10 text-cream hover:bg-white/20 border border-white/15'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              {stream.enabled ? 'Ativado' : 'Desativado'}
            </button>
          )}
        </div>
      </div>

      {!stream.configured ? (
        <div className="rounded-2xl bg-plum-950/60 border border-white/10 p-4 text-xs text-cream/75">
          Para ativar o modo Stream GPU, suba o serviço opcional{' '}
          <code className="font-mono text-brand-gold">vibe-foco-streamer</code> (perfil Docker{' '}
          <code className="font-mono text-brand-gold">--profile stream</code>) e configure{' '}
          <code className="font-mono text-brand-gold">STREAMER_URL</code> no ambiente.
        </div>
      ) : (
        <>
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="rounded-2xl bg-plum-950/60 border border-white/10 p-3.5 space-y-2">
              <div className="text-[11px] font-bold uppercase text-cream/60 flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-brand-gold" />
                Vagas Simultâneas ({stream.activeCount}/{stream.maxConcurrent})
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {[1, 2].map((cap) => (
                  <button
                    key={cap}
                    type="button"
                    disabled={saving}
                    onClick={() => void patchConfig({ maxConcurrent: cap })}
                    className={`cursor-pointer rounded-lg py-1.5 font-display text-xs font-bold ${
                      stream.maxConcurrent === cap
                        ? 'bg-brand-gold text-plum-950'
                        : 'bg-white/10 text-cream/80 hover:bg-white/20'
                    }`}
                  >
                    {cap} {cap === 1 ? 'cadeira' : 'cadeiras'}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-2xl bg-plum-950/60 border border-white/10 p-3.5 space-y-2 sm:col-span-2">
              <div className="text-[11px] font-bold uppercase text-cream/60">
                Resolução Padrão ao Ativar Stream
              </div>
              <div className="grid grid-cols-3 gap-2">
                {TV_STREAM_RESOLUTION_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={saving}
                    onClick={() => void patchConfig({ defaultResolution: opt.id })}
                    className={`cursor-pointer rounded-lg py-1.5 font-display text-xs font-bold ${
                      stream.defaultResolution === opt.id
                        ? 'bg-brand-teal text-white'
                        : 'bg-white/10 text-cream/80 hover:bg-white/20'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {stream.sessions.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold uppercase text-cream/65">
                Streams Ativos ({stream.sessions.length})
              </div>
              {stream.sessions.map((s) => (
                <div
                  key={s.code}
                  className="rounded-2xl bg-plum-950/75 border border-white/15 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="font-display font-bold text-base text-brand-gold">
                      Sala {s.code} • {s.resolution.toUpperCase()}30
                    </div>
                    <div className="text-xs text-cream/75">
                      {s.stageLabel} • {s.fps} fps • {(s.kbps / 1000).toFixed(1)} Mbps •{' '}
                      {s.viewers} espectador(es)
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void stopSession(s.code)}
                    className="cursor-pointer rounded-xl bg-red-500/20 hover:bg-red-500/35 border border-red-400/40 px-3 py-1.5 text-xs font-bold text-red-100 inline-flex items-center gap-1.5"
                  >
                    <StopCircle className="w-4 h-4" />
                    Encerrar Stream
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
};
