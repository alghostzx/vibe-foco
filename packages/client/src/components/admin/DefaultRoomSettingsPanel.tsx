import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  SlidersHorizontal,
  Save,
  RotateCcw,
  Clock,
  Trophy,
  Tv,
  Check,
  Loader2,
  Vote,
} from 'lucide-react';
import {
  DEFAULT_WHERE_IS_THRESHOLD,
  FACTORY_DEFAULT_ROOM_SETTINGS,
  MATCH_SCORING_MODE_OPTIONS,
  MAX_HOUSE_RULES_LENGTH,
  MAX_ROUND_SECONDS,
  MAX_WHERE_IS_THRESHOLD,
  MIN_ROUND_SECONDS,
  MIN_WHERE_IS_THRESHOLD,
  parseHouseRulesLines,
  ROUND_DURATION_PRESETS,
  sanitizeAllowedLetters,
  WORD_SCORING_MODE_OPTIONS,
  type DefaultRoomSettings,
} from '@vibe-foco/shared';
import { LetterPoolPicker } from '../common/LetterPoolPicker.js';

interface DefaultRoomSettingsPanelProps {
  defaults: DefaultRoomSettings;
  factoryDefaults?: DefaultRoomSettings;
  onSaved: (next: DefaultRoomSettings) => void;
  onFeedback: (message: string) => void;
}

export const DefaultRoomSettingsPanel: React.FC<DefaultRoomSettingsPanelProps> = ({
  defaults,
  factoryDefaults = FACTORY_DEFAULT_ROOM_SETTINGS,
  onSaved,
  onFeedback,
}) => {
  const [draft, setDraft] = useState<DefaultRoomSettings>(defaults);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const serializedDefaults = JSON.stringify(defaults);
  const lastSyncedDefaultsRef = useRef<string>(serializedDefaults);

  useEffect(() => {
    if (serializedDefaults !== lastSyncedDefaultsRef.current) {
      lastSyncedDefaultsRef.current = serializedDefaults;
      setDraft(defaults);
    }
  }, [serializedDefaults, defaults]);

  const sameLetters = (a?: string[], b?: string[]) => {
    const normA = sanitizeAllowedLetters(a);
    const normB = sanitizeAllowedLetters(b);
    return normA.length === normB.length && normA.every((l, i) => l === normB[i]);
  };

  const isDirty = useMemo(
    () =>
      draft.houseRulesText !== defaults.houseRulesText ||
      draft.showRulesReminder !== defaults.showRulesReminder ||
      draft.roundDurationSeconds !== defaults.roundDurationSeconds ||
      draft.scoringMode !== defaults.scoringMode ||
      (draft.wordScoringMode ?? 'standard_1_0') !== (defaults.wordScoringMode ?? 'standard_1_0') ||
      draft.votingModeEnabled !== defaults.votingModeEnabled ||
      draft.whereIsThreshold !== defaults.whereIsThreshold ||
      draft.showTeamWordsInVotingMode !== defaults.showTeamWordsInVotingMode ||
      !sameLetters(draft.allowedLetters, defaults.allowedLetters),
    [draft, defaults],
  );

  const isFactoryDefault = useMemo(
    () =>
      draft.houseRulesText === factoryDefaults.houseRulesText &&
      draft.showRulesReminder === factoryDefaults.showRulesReminder &&
      draft.roundDurationSeconds === factoryDefaults.roundDurationSeconds &&
      draft.scoringMode === factoryDefaults.scoringMode &&
      (draft.wordScoringMode ?? 'standard_1_0') ===
        (factoryDefaults.wordScoringMode ?? 'standard_1_0') &&
      draft.votingModeEnabled === factoryDefaults.votingModeEnabled &&
      draft.whereIsThreshold === factoryDefaults.whereIsThreshold &&
      draft.showTeamWordsInVotingMode === factoryDefaults.showTeamWordsInVotingMode &&
      sameLetters(draft.allowedLetters, factoryDefaults.allowedLetters),
    [draft, factoryDefaults],
  );

  const previewLines = useMemo(
    () => parseHouseRulesLines(draft.houseRulesText),
    [draft.houseRulesText],
  );

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await fetch('/admin/api/defaults', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.defaults) {
        onSaved(data.defaults as DefaultRoomSettings);
        setJustSaved(true);
        window.setTimeout(() => setJustSaved(false), 2000);
        onFeedback(
          'Regras padrão salvas! Novas salas criadas daqui em diante usarão estas configurações.',
        );
      } else {
        onFeedback(data.message ?? 'Não foi possível salvar as regras padrão.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleResetFactory = async () => {
    setResetting(true);
    try {
      const res = await fetch('/admin/api/defaults/reset', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.defaults) {
        onSaved(data.defaults as DefaultRoomSettings);
        setJustSaved(false);
        onFeedback('Regras padrão restauradas para o padrão de fábrica do Vibe-Foco.');
      } else {
        onFeedback(data.message ?? 'Não foi possível restaurar o padrão de fábrica.');
      }
    } finally {
      setResetting(false);
    }
  };

  return (
    <section
      data-testid="admin-default-rules-section"
      className="party-card rounded-3xl p-6 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold flex items-center gap-2">
            <SlidersHorizontal className="w-5 h-5 text-brand-gold" />
            Regras Padrão
          </h2>
          <p className="text-xs text-cream/65 mt-0.5">
            Aplicadas automaticamente em todas as novas salas criadas após salvar (não altera salas
            já abertas).
          </p>
        </div>
        {isDirty && (
          <span className="rounded-full bg-amber-500/20 border border-amber-400/50 px-3 py-1 text-xs font-bold text-amber-200">
            Alterações não salvas
          </span>
        )}
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        {/* Left column: House rules text + live TV preview */}
        <div className="space-y-3 rounded-2xl bg-plum-950/60 border border-white/10 p-4">
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <span className="text-xs font-bold text-cream flex items-center gap-2">
              <Tv className="w-4 h-4 text-brand-teal shrink-0" />
              Exibir rodapé &ldquo;Combinado da Sala&rdquo; na TV por padrão
            </span>
            <input
              type="checkbox"
              data-testid="admin-default-show-rules"
              checked={draft.showRulesReminder}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, showRulesReminder: e.target.checked }))
              }
              className="w-5 h-5 accent-brand-gold shrink-0"
            />
          </label>

          <div className="space-y-1.5 pt-2 border-t border-white/10">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="admin-default-house-rules-textarea"
                className="text-xs font-bold text-cream/85"
              >
                Regras da casa padrão (1 regra por linha)
              </label>
              <span className="text-[11px] font-bold text-cream/55 tabular-nums">
                {draft.houseRulesText.length}/{MAX_HOUSE_RULES_LENGTH}
              </span>
            </div>
            <textarea
              id="admin-default-house-rules-textarea"
              data-testid="admin-default-house-rules"
              rows={4}
              maxLength={MAX_HOUSE_RULES_LENGTH}
              value={draft.houseRulesText}
              onChange={(e) =>
                setDraft((prev) => ({
                  ...prev,
                  houseRulesText: e.target.value.replace(/\r\n/g, '\n'),
                }))
              }
              placeholder="Escreva uma regra por linha..."
              className="w-full rounded-xl bg-plum-950/90 border border-white/15 px-3 py-2.5 text-sm font-semibold text-cream placeholder:text-cream/40 focus:outline-none focus:border-brand-gold resize-y"
            />
          </div>

          <div
            data-testid="admin-default-rules-preview"
            className={`rounded-xl border px-3.5 py-2.5 space-y-1.5 transition ${
              draft.showRulesReminder
                ? 'bg-plum-900/60 border-white/15'
                : 'bg-plum-950/40 border-white/10 opacity-55'
            }`}
          >
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-brand-gold">
              Pré-visualização na TV {!draft.showRulesReminder && '(oculto por padrão)'}
            </div>
            {previewLines.length > 0 ? (
              <ul className="space-y-1 text-xs font-semibold text-cream/85">
                {previewLines.map((line, idx) => (
                  <li key={`${idx}-${line.slice(0, 16)}`} className="flex items-start gap-2">
                    <span className="text-brand-gold leading-5">•</span>
                    <span className="break-words">{line}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-cream/55 italic">
                Nenhuma regra digitada — o rodapé ficará oculto até alguém adicionar texto.
              </p>
            )}
          </div>

          <div className="pt-3 border-t border-white/10">
            <LetterPoolPicker
              value={draft.allowedLetters}
              onChange={(allowedLetters) =>
                setDraft((prev) => ({ ...prev, allowedLetters }))
              }
              testIdPrefix="admin-default"
            />
          </div>
        </div>

        {/* Right column: Round duration + scoring mode */}
        <div className="space-y-4 rounded-2xl bg-plum-950/60 border border-white/10 p-4 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-cream">
                <span className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-brand-teal" />
                  Duração padrão da rodada
                </span>
                <span className="font-display text-base text-brand-gold tabular-nums">
                  {draft.roundDurationSeconds}s
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {ROUND_DURATION_PRESETS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    data-testid={`admin-default-duration-${sec}`}
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, roundDurationSeconds: sec }))
                    }
                    className={`cursor-pointer rounded-xl py-2 font-display font-bold text-sm transition ${
                      draft.roundDurationSeconds === sec
                        ? 'bg-brand-teal text-white'
                        : 'bg-plum-950/80 text-cream/75 border border-white/10 hover:border-white/25'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
              <input
                type="range"
                data-testid="admin-default-duration-slider"
                min={MIN_ROUND_SECONDS}
                max={MAX_ROUND_SECONDS}
                step={5}
                value={draft.roundDurationSeconds}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    roundDurationSeconds: Number(e.target.value),
                  }))
                }
                className="w-full accent-brand-teal"
              />
            </div>

            <div className="space-y-2 pt-3 border-t border-white/10">
              <div className="flex items-center gap-2 text-xs font-bold text-cream">
                <Trophy className="w-4 h-4 text-brand-gold" />
                Placar entre rodadas padrão
              </div>
              <div className="grid grid-cols-2 gap-2">
                {MATCH_SCORING_MODE_OPTIONS.map((opt) => {
                  const active = draft.scoringMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`admin-default-scoring-${opt.id}`}
                      onClick={() => setDraft((prev) => ({ ...prev, scoringMode: opt.id }))}
                      className={`cursor-pointer rounded-xl py-2.5 px-3 font-display font-bold text-xs transition ${
                        active
                          ? 'bg-brand-gold text-plum-950'
                          : 'bg-plum-950/80 text-cream/75 border border-white/10 hover:border-white/25'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] font-semibold text-cream/65">
                {MATCH_SCORING_MODE_OPTIONS.find((o) => o.id === draft.scoringMode)?.hint}
              </p>
            </div>

            <div className="space-y-2 pt-3 border-t border-white/10">
              <div className="flex items-center gap-2 text-xs font-bold text-cream">
                <Trophy className="w-4 h-4 text-brand-teal" />
                Pontuação por palavra padrão
              </div>
              <div className="grid grid-cols-2 gap-2">
                {WORD_SCORING_MODE_OPTIONS.map((opt) => {
                  const active = (draft.wordScoringMode ?? 'standard_1_0') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`admin-default-word-scoring-${opt.id}`}
                      onClick={() => setDraft((prev) => ({ ...prev, wordScoringMode: opt.id }))}
                      className={`cursor-pointer rounded-xl py-2.5 px-3 font-display font-bold text-xs transition ${
                        active
                          ? 'bg-brand-teal text-white'
                          : 'bg-plum-950/80 text-cream/75 border border-white/10 hover:border-white/25'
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
                    (o) => o.id === (draft.wordScoringMode ?? 'standard_1_0'),
                  )?.hint
                }
              </p>
            </div>

            {/* Collective Voting Mode defaults */}
            <div className="space-y-2.5 pt-3 border-t border-white/10">
              <label className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-xs font-bold text-cream flex items-center gap-2">
                  <Vote className="w-4 h-4 text-brand-gold shrink-0" />
                  Modo Votação Coletiva ativado por padrão
                </span>
                <input
                  type="checkbox"
                  data-testid="admin-default-voting-mode"
                  checked={Boolean(draft.votingModeEnabled)}
                  onChange={(e) =>
                    setDraft((prev) => ({ ...prev, votingModeEnabled: e.target.checked }))
                  }
                  className="w-5 h-5 accent-brand-gold shrink-0"
                />
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-cream/80">
                  <span>Votos em “Onde está?” para apontar na imagem</span>
                  <span className="text-brand-gold tabular-nums">
                    {draft.whereIsThreshold ?? DEFAULT_WHERE_IS_THRESHOLD}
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
                      data-testid={`admin-default-where-is-${n}`}
                      onClick={() => setDraft((prev) => ({ ...prev, whereIsThreshold: n }))}
                      className={`cursor-pointer rounded-lg py-1.5 font-display font-bold text-xs transition ${
                        (draft.whereIsThreshold ?? DEFAULT_WHERE_IS_THRESHOLD) === n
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
                <span className="text-[11px] font-bold text-cream/80">
                  Mostrar palavras da própria equipe durante a rodada no Modo Votação
                </span>
                <input
                  type="checkbox"
                  data-testid="admin-default-show-team-words"
                  checked={Boolean(draft.showTeamWordsInVotingMode)}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      showTeamWordsInVotingMode: e.target.checked,
                    }))
                  }
                  className="w-4 h-4 accent-brand-gold shrink-0"
                />
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10">
            <button
              type="button"
              data-testid="btn-admin-reset-defaults"
              disabled={resetting || saving || isFactoryDefault}
              onClick={() => void handleResetFactory()}
              className="cursor-pointer rounded-xl bg-white/10 hover:bg-white/20 px-3.5 py-2 text-xs font-bold text-cream/85 inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {resetting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RotateCcw className="w-3.5 h-3.5" />
              )}
              Restaurar padrão de fábrica
            </button>

            <button
              type="button"
              data-testid="btn-admin-save-defaults"
              disabled={saving || resetting || !isDirty}
              onClick={() => void handleSave()}
              className="cursor-pointer rounded-xl bg-brand-gold hover:bg-yellow-300 text-plum-950 font-display font-bold px-4 py-2 text-sm inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {saving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : justSaved && !isDirty ? (
                <Check className="w-4 h-4" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              {justSaved && !isDirty ? 'Salvo!' : 'Salvar padrões'}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
