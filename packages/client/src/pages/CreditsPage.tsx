import React, { useEffect, useState } from 'react';
import { ArrowLeft, BookOpen, Code2, ExternalLink, FileText, Music, Sparkles, Type } from 'lucide-react';
import { Link } from 'react-router-dom';
import { BrandLogo } from '../components/common/BrandLogo.js';
import { CLIENT_VERSION } from '../lib/version.js';

interface AudioCreditsTrack {
  id: string;
  scene: 'lobby' | 'round';
  filename: string;
  title: string;
  url: string;
}

interface AudioCreditsResponse {
  creditsText: string | null;
  tracks: {
    lobby: AudioCreditsTrack[];
    round: AudioCreditsTrack[];
  };
}

interface OpenSourceCredit {
  name: string;
  role: string;
  license: string;
  url: string;
}

const OPEN_SOURCE_CREDITS: readonly OpenSourceCredit[] = [
  { name: 'React & React DOM', role: 'Interface reativa do cliente', license: 'MIT', url: 'https://react.dev' },
  { name: 'React Router', role: 'Roteamento SPA', license: 'MIT', url: 'https://reactrouter.com' },
  { name: 'Vite', role: 'Bundler e servidor de desenvolvimento', license: 'MIT', url: 'https://vite.dev' },
  { name: 'Tailwind CSS', role: 'Estilização utilitária', license: 'MIT', url: 'https://tailwindcss.com' },
  { name: 'Framer Motion', role: 'Animações fluidas da interface', license: 'MIT', url: 'https://motion.dev' },
  { name: 'Lucide Icons', role: 'Conjunto de ícones vetoriais', license: 'ISC', url: 'https://lucide.dev' },
  { name: 'qrcode.react', role: 'QR Code vetorial na TV moderna', license: 'ISC', url: 'https://github.com/zpao/qrcode.react' },
  { name: 'Fastify & plugins @fastify/*', role: 'Servidor HTTP, static, Helmet, CORS, cookies e rate-limit', license: 'MIT', url: 'https://fastify.dev' },
  { name: 'Socket.IO & Socket.IO Client', role: 'Sincronização em tempo real via WebSocket', license: 'MIT', url: 'https://socket.io' },
  { name: 'better-sqlite3', role: 'Persistência local em SQLite (WAL)', license: 'MIT', url: 'https://github.com/WiseLibs/better-sqlite3' },
  { name: 'Sharp & libvips', role: 'Miniaturas e downsample WebP/JPEG de cenas 4K', license: 'Apache-2.0 / LGPL-3.0', url: 'https://sharp.pixelplumbing.com' },
  { name: 'node-qrcode', role: 'Geração de QR Code SVG no servidor (/tv-ancient)', license: 'MIT', url: 'https://github.com/soldair/node-qrcode' },
  { name: 'Zod', role: 'Validação estrita de schemas e payloads', license: 'MIT', url: 'https://zod.dev' },
];

export const CreditsPage: React.FC = () => {
  const [audioCredits, setAudioCredits] = useState<AudioCreditsResponse | null>(null);
  const [showRawCredits, setShowRawCredits] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/audio/credits')
      .then((res) => (res.ok ? (res.json() as Promise<AudioCreditsResponse>) : null))
      .then((data) => {
        if (active && data) setAudioCredits(data);
      })
      .catch(() => {
        // Ignore network errors gracefully
      });
    return () => {
      active = false;
    };
  }, []);

  const lobbyTracks = audioCredits?.tracks.lobby ?? [];
  const roundTracks = audioCredits?.tracks.round ?? [];
  const totalDynamicTracks = lobbyTracks.length + roundTracks.length;

  return (
    <div
      data-testid="credits-page"
      className="min-h-screen stage-spotlight px-4 py-8 text-cream"
    >
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Link
            to="/"
            className="inline-flex items-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 px-4 py-2 text-sm font-bold text-cream transition"
          >
            <ArrowLeft className="w-4 h-4" />
            Voltar ao Início
          </Link>
          <BrandLogo size="sm" />
        </div>

        {/* Hero / Authorship */}
        <section className="party-card rounded-3xl p-6 sm:p-8 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-brand-gold/20 border border-brand-gold/50 px-3.5 py-1 text-xs font-bold text-brand-gold uppercase tracking-wider">
              <Sparkles className="w-3.5 h-3.5" />
              Créditos & Licenças
            </div>
            <span
              data-testid="credits-version-badge"
              className="rounded-full bg-white/10 border border-white/15 px-3 py-1 text-xs font-bold text-cream/80"
            >
              versão {CLIENT_VERSION}
            </span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-cream">
            Sobre o Vibe-Foco
          </h1>
          <div className="space-y-2.5 text-sm sm:text-base text-cream/85 leading-relaxed">
            <p>
              <strong>Idealização e direção do projeto:</strong>{' '}
              <span className="text-brand-gold font-bold">Augusto Massini Pinto</span>.
            </p>
            <p>
              <strong>Execução e desenvolvimento:</strong> projeto executado{' '}
              <strong>100% pelo Antigravity</strong> utilizando os modelos{' '}
              <strong>Gemini 4 do Google</strong> (arquitetura, backend, frontend moderno e clássico{' '}
              <code className="text-cyan-200">/tv-ancient</code>, testes automatizados, CI/CD e
              documentação).
            </p>
          </div>

          <div className="flex flex-wrap gap-3 pt-1">
            <a
              href="https://github.com/alghostzx/vibe-foco"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl bg-brand-teal hover:bg-cyan-500 px-4 py-2.5 text-sm font-bold text-white transition"
            >
              <Code2 className="w-4 h-4" />
              Código-fonte no GitHub
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <a
              href="https://github.com/alghostzx/vibe-foco/blob/main/LICENSE"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 px-4 py-2.5 text-sm font-bold text-cream transition"
            >
              Licença do Projeto: MIT
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </section>

        {/* Music & Audio Credits (CC BY 4.0) */}
        <section className="party-card rounded-3xl p-6 sm:p-8 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-brand-magenta/25 flex items-center justify-center text-pink-200">
              <Music className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold text-cream">
                Trilhas Sonoras & Efeitos Sonoros
              </h2>
              <p className="text-xs text-cream/65 font-semibold">
                Atribuição oficial Creative Commons Attribution 4.0 International (CC BY 4.0)
              </p>
            </div>
          </div>

          <div className="rounded-2xl bg-plum-950/75 border border-white/15 p-4 space-y-2 text-sm text-cream/90">
            <p>
              <strong>Trilhas instrumentais dinâmicas:</strong> Music by{' '}
              <a
                href="https://incompetech.com"
                target="_blank"
                rel="noreferrer"
                className="text-brand-gold underline underline-offset-2 font-bold"
              >
                Kevin MacLeod (incompetech.com)
              </a>{' '}
              —{' '}
              <a
                href="https://incompetech.com/music/royalty-free/music.html"
                target="_blank"
                rel="noreferrer"
                className="text-cyan-200 underline underline-offset-2"
              >
                Catálogo original
              </a>
              .
            </p>
            <p>
              <strong>Licença:</strong>{' '}
              <a
                href="https://creativecommons.org/licenses/by/4.0/"
                target="_blank"
                rel="noreferrer"
                className="text-cyan-200 underline underline-offset-2 font-bold"
              >
                Creative Commons: By Attribution 4.0 License (CC BY 4.0)
              </a>
              .
            </p>
            <p className="text-xs sm:text-sm text-cream/80">
              <strong>Indicação de modificações (CC BY 4.0, Seção 3(a)(1)(B)):</strong> os arquivos
              originais são processados com normalização de volume/loudness EBU R128 (
              <code>ffmpeg -af loudnorm=I=-16:TP=-1.5:LRA=11</code>) e recodificados para MP3 128
              kbps para uniformidade sonora durante o jogo, sem cortes nem alterações de composição,
              andamento ou arranjo.
            </p>
            <p className="text-xs text-cream/70 pt-1">
              <strong>Efeitos sonoros (SFX) e faixas de fallback embutidas:</strong> sintetizados
              originalmente para o Vibe-Foco sob licença <strong>CC0 / MIT</strong>.
            </p>
          </div>

          {totalDynamicTracks > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-plum-950/60 border border-white/10 p-4 space-y-2">
                <h3 className="font-display text-base font-bold text-brand-teal">
                  Lobby / Sala de Espera ({lobbyTracks.length} faixas)
                </h3>
                <ol className="list-decimal list-inside space-y-1 text-xs text-cream/80 max-h-56 overflow-y-auto pr-1">
                  {lobbyTracks.map((t) => (
                    <li key={t.id}>“{t.title}” — Kevin MacLeod</li>
                  ))}
                </ol>
              </div>
              <div className="rounded-2xl bg-plum-950/60 border border-white/10 p-4 space-y-2">
                <h3 className="font-display text-base font-bold text-brand-tangerine">
                  Rodada Ativa ({roundTracks.length} faixas)
                </h3>
                <ol className="list-decimal list-inside space-y-1 text-xs text-cream/80 max-h-56 overflow-y-auto pr-1">
                  {roundTracks.map((t) => (
                    <li key={t.id}>“{t.title}” — Kevin MacLeod</li>
                  ))}
                </ol>
              </div>
            </div>
          )}

          {audioCredits?.creditsText && (
            <div className="space-y-2">
              <button
                type="button"
                data-testid="btn-toggle-raw-credits"
                onClick={() => setShowRawCredits((v) => !v)}
                className="cursor-pointer inline-flex items-center gap-2 rounded-xl bg-white/10 hover:bg-white/20 px-3.5 py-2 text-xs font-bold text-cream transition"
              >
                <FileText className="w-4 h-4 text-brand-gold" />
                {showRawCredits
                  ? 'Ocultar arquivo CREDITS.txt do servidor'
                  : 'Ver arquivo CREDITS.txt completo do servidor'}
              </button>
              {showRawCredits && (
                <pre
                  data-testid="raw-audio-credits"
                  className="rounded-2xl bg-plum-950/90 border border-white/15 p-4 text-xs text-cream/80 overflow-x-auto whitespace-pre-wrap leading-relaxed"
                >
                  {audioCredits.creditsText}
                </pre>
              )}
            </div>
          )}
        </section>

        {/* Fonts, Dictionary & AI Tools */}
        <section className="party-card rounded-3xl p-6 sm:p-8 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-brand-teal/25 flex items-center justify-center text-cyan-200">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold text-cream">
                Fontes, Dicionário PT-BR & Ferramentas de Mídia
              </h2>
              <p className="text-xs text-cream/65 font-semibold">
                Tipografia livre, dicionário morfológico e recursos auxiliares
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
            <div className="rounded-2xl bg-plum-950/65 border border-white/10 p-4 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-cream inline-flex items-center gap-1.5">
                  <Type className="w-4 h-4 text-brand-gold" />
                  Fredoka & Nunito (Fontsource)
                </span>
                <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-bold text-cyan-200">
                  SIL OFL 1.1
                </span>
              </div>
              <p className="text-xs text-cream/75">
                Fontes tipográficas embutidas via{' '}
                <a
                  href="https://fontsource.org"
                  target="_blank"
                  rel="noreferrer"
                  className="underline text-cyan-200"
                >
                  Fontsource
                </a>{' '}
                (<code>@fontsource/fredoka</code> e <code>@fontsource/nunito</code>).
              </p>
            </div>

            <div className="rounded-2xl bg-plum-950/65 border border-white/10 p-4 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-cream">
                  Dicionário PT-BR (VERO / dictionary-pt)
                </span>
                <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-bold text-amber-200">
                  LGPL-3.0 / MPL-2.0
                </span>
              </div>
              <p className="text-xs text-cream/75">
                Base léxica da Triagem PT-BR por <strong>Raimundo Moura e equipe</strong> (LibreOffice
                VERO), empacotada por Titus Wormer em{' '}
                <a
                  href="https://github.com/wooorm/dictionaries"
                  target="_blank"
                  rel="noreferrer"
                  className="underline text-cyan-200"
                >
                  wooorm/dictionaries
                </a>
                .
              </p>
            </div>

            <div className="rounded-2xl bg-plum-950/65 border border-white/10 p-4 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-cream">Google Gemini API</span>
                <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-bold text-pink-200">
                  Opcional (/admin)
                </span>
              </div>
              <p className="text-xs text-cream/75">
                Utilizada na Fábrica de Imagens IA 4K para roteiro denso PT-BR e geração de cenas
                ilustradas quando configurada pelo administrador.
              </p>
            </div>

            <div className="rounded-2xl bg-plum-950/65 border border-white/10 p-4 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-cream">FFmpeg</span>
                <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-bold text-emerald-200">
                  LGPL / GPL
                </span>
              </div>
              <p className="text-xs text-cream/75">
                Utilizado opcionalmente no script <code>scripts/download-bgm.mjs</code> para
                normalização EBU R128 das trilhas musicais.
              </p>
            </div>
          </div>
        </section>

        {/* Open Source Libraries */}
        <section className="party-card rounded-3xl p-6 sm:p-8 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-brand-tangerine/25 flex items-center justify-center text-orange-200">
              <Code2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-2xl font-bold text-cream">
                Bibliotecas Open Source
              </h2>
              <p className="text-xs text-cream/65 font-semibold">
                Principais dependências de runtime usadas no servidor e no cliente
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {OPEN_SOURCE_CREDITS.map((lib) => (
              <a
                key={lib.name}
                href={lib.url}
                target="_blank"
                rel="noreferrer"
                className="rounded-2xl bg-plum-950/65 hover:bg-plum-950/90 border border-white/10 hover:border-white/25 px-4 py-3 flex items-start justify-between gap-2 transition"
              >
                <div className="min-w-0">
                  <div className="font-display font-bold text-sm text-cream truncate">
                    {lib.name}
                  </div>
                  <div className="text-xs text-cream/65 leading-snug">{lib.role}</div>
                </div>
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-bold text-cream/85 shrink-0">
                  {lib.license}
                </span>
              </a>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};
