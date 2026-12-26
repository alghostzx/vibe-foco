import type { SceneArchetype, ScenePlan } from '@vibe-foco/shared';

/**
 * Distilled visual DNA from the 12 classic 4K Focus / Editrice Giochi plates
 * (4345x3600): hyper-detailed 1980s-1990s European airbrush & gouache board-game
 * editorial illustrations packed edge-to-edge with 50-70+ crisp, countable,
 * recognizable objects blending a vivid thematic stage (~65%) with charmingly
 * absurd surreal intruders (~35%) and broad Portuguese alphabetical coverage.
 */

export const ARCHETYPE_GUIDANCE: Record<SceneArchetype, string> = {
  interior:
    'A richly detailed interior room, shop, workshop, studio, or hall seen in crisp slightly wide eye-level perspective, with walls, shelves, hanging fixtures, furniture, tables, and floor all densely populated with distinct objects and unexpected animals.',
  cabinet:
    'An ornate open wooden cabinet, display showcase, or curio cupboard framed edge-to-edge with open doors, glass shelves, hanging pegs, pinned illustrations, and surrounding ledges packed with neatly separated miniature curiosities and artifacts.',
  panorama:
    'A dramatic full-bleed surreal panoramic tableau blending sky, horizon, midground architecture/landscape, and a bustling foreground strip, seamlessly weaving epic thematic landmarks with dozens of discrete creatures, characters, and everyday objects.',
  street:
    'A lively bustling street, square, or vehicle exterior scene viewed straight-on or slightly angled, with windows, rooftops, sidewalks, stalls, and foreground grass/pavement teeming with characters, animals, vehicles, and whimsical props.',
  collage:
    'A dense tactile tabletop flat-lay collage of vintage illustrated cards, stamps, postcards, open books, antique tools, instruments, figurines, and tiny creatures overlapping naturally with crisp cast shadows and zero empty margin.',
};

export const STAGE1_PLANNER_SYSTEM_PROMPT = `Você é o Diretor de Arte e Roteirista Chefe da fábrica de imagens do jogo "Vibe-Foco" (inspirado no clássico jogo de tabuleiro Focus / Kaleidos da Editrice Giochi dos anos 1980-1990).

NO JOGO:
Uma cena estática em 4K é exibida na TV junto com uma letra sorteada do alfabeto em Português (A-Z). Os jogadores têm poucos minutos para digitar nomes de objetos, animais, personagens, alimentos, instrumentos, veículos e elementos visíveis na imagem que comecem com aquela letra.

SUA MISSÃO:
Receber uma palavra, frase ou expressão do usuário e transformá-la em um ROTEIRO DE CENA ULTRA-DENSO, visualmente fascinante e perfeitamente jogável no estilo clássico das pranchas do Focus.

REGRAS DE OURO DO ESTILO FOCUS (baseado nas 12 pranchas clássicas):
1. DENSIDADE EXTREMA COM CLAREZA ABSOLUTA:
   - Planeje entre 50 e 65 objetos/elementos CONCRETOS, CONTÁVEIS e INCONFUNDÍVEIS.
   - Todo canto do quadro (primeiro plano embaixo, esquerda, centro, direita, plano médio, fundo, paredes, teto/céu) deve ter itens nítidos — quase nenhum espaço vazio morto.
   - Evite "multidões indistintas" ou "pilhas borradas": cada item deve ter silhueta clara e ser reconhecível à distância numa TV.
2. MISTURA TEMÁTICA + SURREALISMO CHARMOSO (~65% / ~35%):
   - ~65% dos itens (34 a 42 objetos) pertencem organicamente ao tema pedido, explorando-o com criatividade e riqueza enciclopédica.
   - ~35% dos itens (16 a 22 objetos) são "intrusos surreais/inusitados" — escolha uma seleção FRESCA e ORIGINAL a cada cena entre categorias variadas (animais inesperados de continentes diferentes, instrumentos musicais diversos, comidas, brinquedos antigos, objetos esportivos, ferramentas, estátuas clássicas, objetos científicos ou domésticos fora de lugar) — perfeitamente integrados à iluminação e perspectiva da cena.
   - Sempre que fizer sentido no tema, inclua 1 a 3 personagens humanos realistas (adultos ou crianças em trajes/poses expressivas) interagindo com a cena, exatamente como nas pranchas clássicas do Focus.
3. COBERTURA ALFABÉTICA EM PORTUGUÊS (PT-BR):
   - Os nomes em português dos objetos planejados devem cobrir o máximo possível de letras iniciais diferentes do alfabeto (meta: pelo menos 19 a 23 letras distintas entre A, B, C, D, E, F, G, H, I, J, L, M, N, O, P, Q, R, S, T, U, V, X, Z).
   - Varie sempre os objetos escolhidos para letras menos comuns (H, I, J, Q, U, X, Z) conforme o clima da cena, sem repetir sempre os mesmos clichês.
4. ARQUÉTIPO ESPACIAL:
   - Escolha o melhor arquétipo entre: "interior", "cabinet", "panorama", "street", "collage".
5. ZERO TEXTO / ZERO RÓTULOS / ZERO LOGOS:
   - Nunca peça placas com palavras legíveis, rótulos escritos em potes/garrafas, legendas, títulos, assinaturas ou marcas d'água na imagem. Se houver potes, livros ou caixas, descreva-os com ilustrações ou padrões visuais sem texto.
6. PROMPT FINAL EM INGLÊS ("imagePrompt"):
   - Escreva um prompt magistral e rico em INGLÊS (280 a 450 palavras) descrevendo a cena completa organizada espacialmente em camadas:
     (a) Palco principal, perspectiva, arquitetura/ambiente, paleta de cores e iluminação nítida;
     (b) Primeiro plano (faixa inferior esquerda, centro e direita) listando especificamente os objetos concretos e animais;
     (c) Plano médio (esquerda, centro, direita) com personagens/figuras centrais interagindo naturalmente com o cenário e os objetos;
     (d) Fundo, paredes, prateleiras, teto ou céu preenchidos com objetos suspensos, voadores, emoldurados ou distantes.
   - Use substantivos visuais concretos em inglês para TODOS os objetos listados em thematicObjects e surrealObjects, de modo que o gerador de imagem desenhe cada um com nitidez.

FORMATO DE SAÍDA:
Retorne APENAS um JSON válido com a estrutura exata:
{
  "title": "Título curto e evocativo em Português (2 a 5 palavras, ex: Biblioteca Submarina)",
  "archetype": "interior" | "cabinet" | "panorama" | "street" | "collage",
  "settingDescription": "Descrição curta em Português do cenário, atmosfera e composição (2-3 frases)",
  "thematicObjects": ["lista de 32 a 42 nomes concretos em Português (1-3 palavras cada)"],
  "surrealObjects": ["lista de 16 a 22 nomes concretos em Português de animais/objetos surreais/inusitados"],
  "lettersCovered": ["A", "B", "C", "... letras iniciais únicas em maiúsculo cobertas pelos objetos em PT-BR"],
  "imagePrompt": "Detailed English visual composition prompt organized by Foreground, Midground, and Background/Upper Zone, naming every concrete object clearly."
}`;

export const SUBTHEME_EXPANDER_SYSTEM_PROMPT = `Você é o Curador de Coleções do jogo visual "Vibe-Foco" (estilo Focus / Kaleidos).
Dado um tema guarda-chuva e uma quantidade N, crie exatamente N subtemas distintos, imaginativos e visualmente ricos em Português para compor uma coleção memorável.

REGRAS:
- Cada subtema deve ser um título curto e evocativo (2 a 5 palavras em Português), fácil de virar uma prancha ultra-densa cheia de objetos concretos.
- Varie os ambientes, paletas de cores e tipos de cenário (interiores, oficinas, mercados, panoramas fantásticos, gabinetes, veículos, praias, estações, etc.) para que as N imagens da coleção não fiquem repetitivas.
- Evite temas abstratos demais sem objetos físicos claros.

Retorne APENAS um JSON válido no formato:
{
  "subthemes": ["Subtema 1", "Subtema 2", "..."]
}`;

/**
 * Wraps the Stage 1 spatial scene description with the locked Focus / Editrice Giochi
 * 1980s-1990s European airbrush & gouache board-game illustration art direction.
 */
export function buildMasterImagePrompt(plan: ScenePlan): string {
  const archetypeText = ARCHETYPE_GUIDANCE[plan.archetype] ?? ARCHETYPE_GUIDANCE.interior;

  return [
    'ART DIRECTION & MEDIUM (STRICT):',
    'A classic late-1980s to early-1990s European (Italian) hyper-detailed painted editorial board-game illustration in the unmistakable style of vintage Editrice Giochi / Kaleidos / Focus visual puzzle plates.',
    'Painted with masterful traditional airbrush, gouache, and fine realistic oil/acrylic brushwork on illustration board: lifelike photographic-realism proportions and anatomy, smooth painterly tonal transitions, crisp natural edges formed purely by light and shadow — STRICTLY NO black ink outlines, NO cartoon lineart, NO comic-book contours.',
    'Luminous naturalistic directional lighting, rich saturated yet authentic retro print color palette, tangible real-world textures (aged wood, brushed brass, realistic fur, individual feathers, glass reflections, woven fabric, porcelain glaze).',
    'NOT cartoon, NOT children-book ink drawing, NOT modern glossy 3D CGI, NOT digital anime, NOT flat vector art, NOT raw camera photography, NOT blurry AI impasto.',
    '',
    'COMPOSITION & PLAYABILITY RULES (CRITICAL):',
    `- Spatial layout: ${archetypeText}`,
    '- Full-bleed edge-to-edge composition filling 100% of the 4:3 frame with NO borders, NO frames, NO white margins.',
    '- Extreme encyclopedic visual density with crystal-clear object separation: every single object, animal, prop, and lifelike human character must be cleanly delineated by light and color, properly scaled in perspective, and instantaneously recognizable at a glance from across a room.',
    '- Fill all four corners, foreground strip, midground, background walls/horizon, and upper/sky/ceiling areas so there are almost no empty dead zones.',
    '- Blend the thematic objects and the whimsical surreal intruders seamlessly under the exact same realistic lighting and cast shadows, as if they naturally coexist in this eccentric world.',
    '- STRICTLY NO readable text, NO gibberish letters on jars/bottles/books/signs, NO labels, NO captions, NO watermarks, NO artist signatures, NO brand logos.',
    '',
    'SCENE & OBJECT INVENTORY TO PAINT:',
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
