import type { SceneArchetype, ScenePlan } from '@vibe-foco/shared';

/**
 * Distilled visual DNA from the 12 classic 4K Focus / Editrice Giochi plates
 * (4345x3600): hyper-detailed 1980s-1990s European lineless oil-on-canvas &
 * airbrush trompe-l'oeil fine-art paintings packed edge-to-edge with 50-65 crisp,
 * countable, lifelike objects blending a vivid thematic stage (~65%) with
 * non-repetitive surreal intruders (~35%) and broad PT-BR alphabetical coverage.
 */

export const ARCHETYPE_GUIDANCE: Record<SceneArchetype, string> = {
  interior:
    'A richly painted interior room, shop, workshop, studio, or hall seen in crisp slightly wide eye-level perspective, with walls, shelves, hanging fixtures, furniture, tables, and floor all densely populated with lifelike objects and unexpected animals.',
  cabinet:
    'An ornate open wooden cabinet, display showcase, or curio cupboard framed edge-to-edge with open doors, glass shelves, hanging pegs, pinned realistic paintings, and surrounding ledges packed with neatly separated miniature curiosities and artifacts.',
  panorama:
    'A dramatic full-bleed surreal panoramic oil-and-airbrush tableau blending sky, horizon, midground architecture/landscape, and a bustling foreground strip, seamlessly weaving epic thematic landmarks with dozens of discrete creatures, characters, and everyday objects.',
  street:
    'A lively bustling street, square, or vehicle exterior scene viewed straight-on or slightly angled, with windows, rooftops, sidewalks, stalls, and foreground pavement teeming with lifelike characters, animals, vehicles, and whimsical props.',
  collage:
    'A dense tactile tabletop trompe-l-oeil flat-lay painting of vintage illustrated cards, stamps, postcards, open books, antique tools, instruments, figurines, and tiny creatures overlapping naturally with crisp painted cast shadows and zero empty margin.',
};

/**
 * Curated rotating lexicon for rare Portuguese starting letters so batch and
 * single generations never recycle the same clichés (zebra/xilofone/iguana/hidrante).
 */
const RARE_LETTER_POOLS: Record<string, readonly string[]> = {
  H: [
    'harpa dourada',
    'helicóptero em miniatura',
    'hipopótamo',
    'haltere antigo',
    'hambúrguer',
    'hélice de bronze',
    'hiena',
    'hortênsia em vaso',
    'hamster',
    'hidroavião',
    'hidrante vermelho',
  ],
  I: [
    'iate em miniatura',
    'igreja em globo de neve',
    'ímã de ferradura',
    'ioiô de madeira',
    'isqueiro de latão',
    'incensário oriental',
    'íbis sagrado',
    'iglu em miniatura',
    'íris roxa',
    'impressora antiga',
    'iceberg esculpido',
    'iguana',
  ],
  J: [
    'jacaré',
    'jarra de cerâmica',
    'joaninha',
    'jipe antigo',
    'jaula ornamentada',
    'jukebox retrô',
    'jabuti',
    'jangada em miniatura',
    'joia lapidada',
    'jumento',
    'jarro de vidro',
  ],
  Q: [
    'quadro a óleo',
    'quebra-nozes de madeira',
    'quimono dobrado',
    'quati',
    'cristal de quartzo',
    'quepe militar',
    'quadrante náutico',
    'queijo redondo',
    'quiosque em miniatura',
  ],
  U: [
    'urso polar',
    'cacho de uvas',
    'unicórnio de porcelana',
    'urna grega',
    'ukulele',
    'urubu',
    'urso-panda',
    'unha-de-gato em vaso',
  ],
  X: [
    'xícara de porcelana',
    'tabuleiro de xadrez',
    'xale bordado',
    'estrela de xerife',
    'xilogravura emoldurada',
    'xilofone',
  ],
  Z: [
    'zepelim prateado',
    'zíper gigante de latão',
    'zangão pousado',
    'zarabatana indígena',
    'zebu em miniatura',
    'ramo de zimbro',
    'zebra',
  ],
};

const OVERUSED_SURREAL_CLICHES = [
  'zebra',
  'xilofone',
  'iguana',
  'pinguim',
  'flamingo',
  'hidrante',
];

function sampleRandom<T>(items: readonly T[], count: number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j]!, copy[i]!];
  }
  return copy.slice(0, count);
}

/**
 * Produces per-generation vocabulary variety hints and explicit anti-repetition
 * constraints so consecutive scenes never reuse the same surreal intruders.
 */
export function buildDiversityGuidance(avoidObjects: readonly string[] = []): string {
  const normalizedAvoid = new Set(
    avoidObjects
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length >= 2),
  );

  // Rotate 3-4 rare letters per scene instead of forcing all 7 rare letters every time
  const rareKeys = sampleRandom(Object.keys(RARE_LETTER_POOLS), 4);
  const freshSuggestions: string[] = [];

  for (const letter of rareKeys) {
    const pool = RARE_LETTER_POOLS[letter] ?? [];
    const eligible = pool.filter(
      (candidate) =>
        !normalizedAvoid.has(candidate.toLowerCase()) &&
        !OVERUSED_SURREAL_CLICHES.some((c) => candidate.toLowerCase().includes(c)),
    );
    const chosen = sampleRandom(eligible.length >= 2 ? eligible : pool, 2);
    freshSuggestions.push(`  - Letra ${letter}: ${chosen.join(' ou ')}`);
  }

  const banList = Array.from(
    new Set([
      ...OVERUSED_SURREAL_CLICHES,
      ...avoidObjects.map((s) => s.trim()).filter(Boolean).slice(0, 80),
    ]),
  );

  return [
    'DIVERSIDADE OBRIGATÓRIA DESTA CENA (ANTI-CLICHÊ):',
    `- EVITE usar estes objetos batidos/recentes (a menos que sejam literalmente o tema pedido): ${banList.join(', ')}.`,
    '- NÃO tente forçar todas as 23 letras com objetos repetitivos. Prefira 18 a 21 letras distintas bem escolhidas e surpreendentes.',
    '- Inspirações frescas opcionais para algumas letras raras (use só as que combinarem bem visualmente):',
    ...freshSuggestions,
  ].join('\n');
}

export const STAGE1_PLANNER_SYSTEM_PROMPT = `Você é o Diretor de Arte e Roteirista Chefe da fábrica de imagens do jogo "Vibe-Foco" (inspirado nas pinturas clássicas do jogo Focus / Kaleidos da Editrice Giochi dos anos 1980-1990).

NO JOGO:
Uma pintura estática em 4K é exibida na TV junto com uma letra sorteada do alfabeto em Português (A-Z). Os jogadores têm poucos minutos para digitar nomes de objetos, animais, personagens, alimentos, instrumentos, veículos e elementos visíveis na imagem que comecem com aquela letra.

SUA MISSÃO:
Receber uma palavra, frase ou expressão do usuário e transformá-la em um ROTEIRO DE PINTURA ULTRA-DENSO, visualmente fascinante e perfeitamente jogável no estilo clássico das pranchas do Focus.

REGRAS DE OURO DO ESTILO FOCUS (baseado nas 12 pranchas clássicas):
1. DENSIDADE EXTREMA COM CLAREZA ABSOLUTA:
   - Planeje entre 50 e 62 objetos/elementos CONCRETOS, CONTÁVEIS e INCONFUNDÍVEIS.
   - Todo canto do quadro (primeiro plano embaixo, esquerda, centro, direita, plano médio, fundo, paredes, teto/céu) deve ter itens nítidos — quase nenhum espaço vazio morto.
   - Evite "multidões indistintas" ou "pilhas borradas": cada item deve ter silhueta clara formada por luz e sombra e ser reconhecível à distância numa TV.
2. MISTURA TEMÁTICA + SURREALISMO ORIGINAL (~65% / ~35%):
   - ~65% dos itens (32 a 40 objetos) pertencem organicamente ao tema pedido, explorando-o com riqueza enciclopédica.
   - ~35% dos itens (16 a 22 objetos) são "intrusos surreais/inusitados" — seja GENUINAMENTE ORIGINAL e imprevisível! Varie muito entre fauna incomum (tucano, camaleão, lontra, cisne, tamanduá, pavão, ouriço, raposa, coruja, cavalo-marinho, caranguejo, borboleta, escaravelho, cervo, lince, arara, polvo), relíquias, instrumentos musicais raros (alaúde, acordeão, tuba, bandolim, harpa, gramofone), objetos esportivos (taco de hóquei, patins, luva de boxe, boia), estátuas clássicas, alimentos realistas e curiosidades científicas.
   - NUNCA caia em clichês repetitivos (como repetir sempre zebra, xilofone, iguana, pinguim, flamingo ou hidrante).
   - Sempre que fizer sentido no tema, inclua 1 a 3 personagens humanos com anatomia e rostos realistas pintados a óleo/airbrush interagindo com a cena.
3. COBERTURA ALFABÉTICA ORGÂNICA EM PORTUGUÊS (PT-BR):
   - Busque cobrir entre 18 e 22 letras iniciais distintas em PT-BR de forma natural e variada, SEM sacrificar a originalidade para forçar letras raras.
4. ARQUÉTIPO ESPACIAL:
   - Escolha o melhor arquétipo entre: "interior", "cabinet", "panorama", "street", "collage".
5. ZERO TEXTO / ZERO RÓTULOS / ZERO LOGOS:
   - Nunca peça placas com palavras legíveis, letras em bússolas/cata-ventos, rótulos escritos em potes/garrafas, legendas, títulos, assinaturas ou marcas d'água na imagem.
6. PROMPT FINAL EM INGLÊS ("imagePrompt"):
   - Escreva um prompt magistral em INGLÊS (280 a 450 palavras) descrevendo a cena como uma **pintura realista a óleo e airbrush totalmente sem contornos** ("lineless hyper-realistic oil and airbrush painting"), NUNCA usando palavras como "cartoon", "drawn", "sketch", "inked", "storybook" ou "comic".
   - Organize espacialmente em camadas:
     (a) Palco principal, perspectiva, iluminação direcional realista e textura atmosférica;
     (b) Primeiro plano (esquerda, centro, direita) listando especificamente os objetos concretos e animais com seus materiais reais (madeira polida, latão reflexivo, vidro translúcido, pelos individuais, cerâmica esmaltada);
     (c) Plano médio (esquerda, centro, direita) com personagens realistas interagindo com o cenário e os objetos;
     (d) Fundo, paredes, prateleiras, teto ou céu preenchidos com objetos suspensos, voadores, emoldurados ou distantes.
   - Use substantivos visuais concretos em inglês para TODOS os objetos listados em thematicObjects e surrealObjects.

FORMATO DE SAÍDA:
Retorne APENAS um JSON válido com a estrutura exata:
{
  "title": "Título curto e evocativo em Português (2 a 5 palavras, ex: Biblioteca Submarina)",
  "archetype": "interior" | "cabinet" | "panorama" | "street" | "collage",
  "settingDescription": "Descrição curta em Português do cenário, atmosfera e composição (2-3 frases)",
  "thematicObjects": ["lista de 32 a 40 nomes concretos em Português (1-3 palavras cada)"],
  "surrealObjects": ["lista de 16 a 22 nomes concretos em Português de animais/objetos surreais originais"],
  "lettersCovered": ["A", "B", "C", "... letras iniciais únicas em maiúsculo cobertas pelos objetos em PT-BR"],
  "imagePrompt": "Detailed English lineless oil-and-airbrush painting description organized by Foreground, Midground, and Background/Upper Zone, naming every concrete object and its realistic light/material texture clearly."
}`;

export const SUBTHEME_EXPANDER_SYSTEM_PROMPT = `Você é o Curador de Coleções do jogo visual "Vibe-Foco" (estilo Focus / Kaleidos).
Dado um tema guarda-chuva e uma quantidade N, crie exatamente N subtemas distintos, imaginativos e visualmente ricos em Português para compor uma coleção memorável.

REGRAS:
- Cada subtema deve ser um título curto e evocativo (2 a 5 palavras em Português), fácil de virar uma pintura ultra-densa cheia de objetos concretos.
- Varie os ambientes, paletas de cores e tipos de cenário (interiores, oficinas, mercados, panoramas fantásticos, gabinetes, veículos, praias, estações, etc.) para que as N imagens da coleção não fiquem repetitivas.
- Evite temas abstratos demais sem objetos físicos claros.

Retorne APENAS um JSON válido no formato:
{
  "subthemes": ["Subtema 1", "Subtema 2", "..."]
}`;

/**
 * Wraps the Stage 1 spatial scene description with the locked Focus / Editrice Giochi
 * 1980s-1990s European lineless hyper-realistic oil-and-airbrush art direction.
 */
export function buildMasterImagePrompt(plan: ScenePlan): string {
  const archetypeText = ARCHETYPE_GUIDANCE[plan.archetype] ?? ARCHETYPE_GUIDANCE.interior;

  return [
    'ART DIRECTION & PAINTING MEDIUM (STRICT — LINELESS FINE-ART REALISM):',
    'A museum-grade late-1980s to early-1990s European (Italian) hyper-realistic oil-on-canvas and smooth commercial airbrush painting in the unmistakable trompe-l-oeil fine-art tradition of classic Editrice Giochi / Kaleidos / Focus painted tableaux and vintage realist fantasy book-cover art.',
    'COMPLETELY LINELESS RENDERING: every single object, human face, hand, cloth fold, wooden shelf, brass instrument, glass refraction, fruit skin, feather, and animal fur is sculpted purely through volumetric light, smooth airbrushed tonal gradients, specular highlights, reflected color, and soft-to-crisp painted shadow transitions.',
    'STRICTLY NO black ink outlines, NO dark contour lines, NO thin brown/black edge strokes around objects, NO pen-and-ink linework, NO ligne claire, NO comic-book inking, NO children-book storybook lineart, NO cel shading, NO cartoon styling, NO flat vector art, NO glossy 3D CGI plastic look.',
    'Rich authentic 1980s airbrush-and-oil color harmony, crisp directional gallery lighting with realistic cast shadows and ambient occlusion, photographic-realism proportions and anatomy with subtle painterly brush-and-airbrush grain.',
    '',
    'COMPOSITION & PLAYABILITY RULES (CRITICAL):',
    `- Spatial layout: ${archetypeText}`,
    '- Full-bleed edge-to-edge painting filling 100% of the 4:3 canvas with NO borders, NO frames, NO white margins.',
    '- Extreme encyclopedic visual density with crystal-clear object separation: every object, animal, prop, and realistic human figure must stand out clearly through lighting and color contrast (never outlines), properly scaled in perspective, and instantaneously recognizable across a living room.',
    '- Fill all four corners, foreground strip, midground, background walls/horizon, and upper/sky/ceiling areas so there are almost no empty dead zones.',
    '- Blend the thematic objects and surreal intruders seamlessly under the exact same naturalistic lighting and cast shadows, as if they physically coexist in the scene.',
    '- STRICTLY NO readable text, NO letters or compass cardinal letters (no N/S/E/W), NO numbers on signs, NO gibberish labels on jars/bottles/books, NO captions, NO watermarks, NO artist signatures, NO brand logos.',
    '',
    'SCENE & OBJECT INVENTORY TO PAINT (LINELESS OIL & AIRBRUSH):',
    plan.imagePrompt.trim(),
  ].join('\n');
}

export function computeCoveredLettersPtBr(objects: string[]): string[] {
  const letters = new Set<string>();
  for (const raw of objects) {
    const cleaned = raw
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase();
    const match = cleaned.match(/[A-Z]/);
    if (match) {
      letters.add(match[0]);
    }
  }
  return Array.from(letters).sort();
}
