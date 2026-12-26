# Plano do Jogo Vibe-Foco (Auto-hospedado)

## 1. Arquitetura Geral

* **Stack Técnico:** Monolito TypeScript (`shared/`, `client/`, `server/`) empacotado em **1 único container Docker** (`non-root`):
  * **Frontend:** React + TypeScript + Vite + Tailwind CSS + Framer Motion (100% `pt-BR`).
  * **Backend:** Node.js + Fastify + Socket.IO (fonte da verdade no servidor, servindo também o build estático do frontend).
  * **Persistência:** SQLite em volume Docker (`/data`) persistindo o estado das salas ativas (sobrevive a restart do container), com descarte automático ao encerrar a sala ou atingir o TTL de inatividade (**4 horas** por padrão, configurável via variável de ambiente).
* **Hospedagem e Segurança (Subdomínio público via Nginx + Certbot HTTPS):**
  * `trust proxy` habilitado para respeitar o IP real via Nginx do Debian.
  * Criação de sala aberta com **código alfanumérico de 6 caracteres** (alfabeto sem caracteres ambíguos como `0/O/1/I/L`), *rate-limit* por IP, teto global de salas simultâneas e expiração automática (TTL).
  * Tokens criptográficos aleatórios por TV e por aparelho; toda ação de anfitrião é validada no servidor.
  * Headers de segurança (`Helmet`/CSP), CORS restrito ao domínio configurado, sanitização anti-XSS e *rate-limit* para entrada, envio de palavras e emotes.
* **Tela Principal (TV):** Display 100% passivo após selecionar o modo televisão (apenas um botão discreto de **tela cheia** no canto, com redimensionamento inteligente para espelhamento de tela em diferentes proporções) e **zero controles de volume no app** (volume 100% controlado pelo controle remoto da própria TV).
  * **Reconexão da TV:** Identificador local (cookie/`localStorage`) para reconexão automática caso recarregue ou perca a rede, além de um botão de **reconectar / recuperar sessão** usando o próprio código alfanumérico de **6 caracteres** como fallback.
* **Clientes (Celulares):** Acessam o mesmo endereço web para criar/configurar a sala (se anfitrião) e enviar respostas, com botão de **tela cheia** e redimensionamento inteligente via `visualViewport` acompanhando o aparecimento/desaparecimento do teclado virtual.
* **Painel Admin (`/admin`):** Bloco separado concentrado estritamente sob `/admin` e `/admin/api/*` (protegido por **Authelia no Nginx**, com suporte opcional a senha interna via variável de ambiente `ADMIN_PASSWORD` caso hospedado sem Authelia). Permite listar salas ativas/ociosas, encerrar sessões zumbis e recarregar a pasta de imagens sem reiniciar o container.

## 2. Entrada, Sala e Sessões

* **Código e QR Code:** Ao entrar no modo televisão, a TV exibe um código **alfanumérico de 6 caracteres** (ex.: `A7K9M2`) e um **QR Code** com a URL direta da sessão.
* **Entrada manual:** Jogadores podem abrir o site, escolher o modo jogador e digitar o código de 6 caracteres.
* **Sem lista pública:** O servidor não exibe lista de salas ativas.
* **Anfitrião:** O primeiro cliente a se conectar ao código de 6 caracteres torna-se o dono da sessão. Ele **é um jogador normal** dentro de uma equipe; a diferença é uma simbologia que remete a **juiz/autoridade** (como estrela de xerife, quepe de policial ou similar — **sem coroa**) para acessar os controles de gerenciamento e conduzir os momentos entre rodadas.
* **Fluxo de entrada do celular:**
  1. Escolher **1 ícone** (vinculado ao aparelho).
  2. Informar a **quantidade** e os **nomes dos jogadores** que respondem por aquele aparelho.
  3. Escolher em qual das duas equipes disponíveis entrar (como a composição das equipes já é pública na TV, não é necessário mostrar mais detalhes nessa etapa).
* **Entrada tardia (*Late Join*):** **Bloqueada totalmente** para novos aparelhos após o início da partida (apenas reconexão automática ou adoção de aparelho existente até o reinício da sala).
* **Persistência, Reconexão e Adoção de Sessão Órfã (*Dangling Session*):**
  * Sessões salvas no servidor e persistidas em SQLite (não são destruídas ao minimizar navegador, atender chamada, perder rede ou reiniciar o container).
  * Reconexão automática para o mesmo aparelho.
  * Ao entrar com o código sem sessão ativa no aparelho, é exibida a lista de **aparelhos desconectados** para assumir imediatamente, além de uma opção **"Forçar retomada"** para aparelhos ainda marcados como online (caso o aparelho antigo tenha travado — derrubando a conexão antiga).
  * **Sem *guard rails* para desconexão do anfitrião:** Caso ele desconecte ou fique sem bateria, basta reconectar no mesmo aparelho ou adotar a sessão em outro (sem mecanismo automático de sucessão).
* **Saída no meio da partida:** Permitida como opção, mas a equipe fica desfalcada (sem redistribuição automática), para desencorajar abandonos.

## 3. Equipes e Jogadores

* **Equipes:** Estritamente **duas equipes** de tamanho aproximadamente igual, balanceadas pela contagem de **pessoas** (não de aparelhos).
* **Mínimo para iniciar:** Pelo menos **1 jogador em cada uma das 2 equipes** e pelo menos **1 imagem** selecionada no pool.
* **Exibição:** Sempre que houver listagem de jogadores, os nomes aparecem **individualmente**, mas o ícone exibido é sempre o do **aparelho** onde aquele jogador está cadastrado.
* **Pontos de entrada (Digitadores):** Um único celular pode representar 1 ou mais jogadores físicos (ex.: 1 digitador para uma equipe de 4, ou 4 digitadores dedicados).
  * **Sem identificação individual por palavra:** O campo de texto é único e não pergunta quem digitou, para não atrasar aparelhos compartilhados.
  * **Estatísticas por aparelho:** Pares, trios, quartetos ou qualquer quantidade de pessoas em um mesmo aparelho contam sempre como **uma única entidade** para fins de estatísticas e MVPs.
* **Alteração de equipes:** Cabe **exclusivamente ao anfitrião** mudar jogadores de equipe — e **mudanças durante o jogo em andamento não são permitidas**.

## 4. Atribuições do Anfitrião

* Definir **nome** e **cor temática** de cada equipe (azul, vermelho, verde, rosa, roxo, laranja etc., sem duplicidade entre as equipes).
* Definir o **tempo de duração** das rodadas: presets rápidos (`60s`, `90s`, `120s`, `180s`) + valor livre entre `30s` e `300s` (padrão `120s`).
* Escolher quais imagens (a partir da pasta montada via volume Docker, inicialmente com **12 imagens** / placeholders ricos em dev) entram no pool da partida. **O jogo não pode ter mais rodadas do que imagens disponíveis** *(futuramente poderá ter um módulo de geração de imagens por IA para remover esse limite)*.
* Arrastar/mover jogadores (e pontos de entrada) entre equipes (apenas fora do jogo em andamento / pré-partida).
* Decidir quando encerrar a espera e **iniciar a partida**.
* **Pausar/retomar** o timer (exclusivo do anfitrião). **Não existe botão de encerrar a rodada antecipadamente** (para evitar cliques acidentais difíceis de desfazer).
* **Letra e imagem da rodada:**
  * **Letra:** Padrão por sorteio excluindo `K`, `W`, `Y` e letras já usadas, com opções de **resortear** e **escolha manual** de qualquer letra `A–Z`.
  * **Imagem:** Sorteada aleatoriamente sem repetir a partir do pool selecionado, com opção de o anfitrião **trocar/escolher manualmente** outra imagem disponível no entre-rodadas.
* **Conduzir a apuração:** Controlar o ritmo e decidir o status de cada palavra (aprovar, eliminar ou corrigir) na etapa pós-rodada, além de fazer os ajustes finais (*final touches*) antes da contagem.
* **Encerrar o jogo** entre rodadas para exibir a tela de placar final / premiação na TV.
* **Reiniciar a sala** após o fim do jogo, mantendo todos os jogadores logados de volta na tela de configuração, ou **desmantelar a sala** (encerrando a sessão e desconectando TV e celulares).
* **Transferir o papel de anfitrião** para outro cliente conectado.

## 5. Interface no Pré-partida (Lobby na TV)

* **Equipes:** Quantas pessoas e quem está em cada equipe.
* **Identidade visual:** Logotipo criativo do Vibe-Foco, cores temáticas, ícones (do aparelho) e nomes das equipes.
* **Configurações atuais:** Exibição em tempo real das configurações selecionadas pelo anfitrião (tempo de rodada, imagens selecionadas etc.).
* **Regras combinadas (cola opcional):** Lembrete visual sobre plural, diminutivo/aumentativo e acentuação — policiado pelos próprios jogadores, sem bloqueio automático pelo jogo.
* **Entrada:** Código alfanumérico de 6 caracteres e QR Code para quem ainda estiver entrando.

## 6. Início e Interface Durante a Rodada

### Início da Primeira Rodada (e seguintes)

* Ao iniciar a partida, a **primeira rodada** segue exatamente o mesmo fluxo do entre rodadas: exibe o placar (zerado na primeira), realiza o sorteio/seleção da imagem e o sorteio/seleção da letra da rodada.
* Em seguida, **contagem regressiva (`3, 2, 1...`)** na TV antes da imagem aparecer, com a letra em efeito em destaque para preparar os jogadores.

### Tela Principal (TV)

* **Esquerda:** Imagem da rodada em quadro de proporção **4:3** (maior destaque), renderizada com `object-contain` e moldura/fundo temático elegante para nunca cortar detalhes importantes caso a imagem original não seja estritamente 4:3.
* **Direita (painel lateral):**
  * Placar das duas equipes.
  * Quantidade de palavras submetidas por cada equipe na rodada.
  * Letra em efeito.
  * **Timer numérico** com mudança de cor por faixa de tempo (ex.: amarelo nos últimos ~30s, vermelho nos últimos ~10s).
  * Indicador da **rodada atual** (sem número final fixo, limitado à quantidade de imagens disponíveis).
  * **Lista dos jogadores** em cada equipe (nomes individuais informados na entrada, com o ícone do respectivo aparelho).

### Clientes (Celulares)

* **Tema claro** com a cor temática da própria equipe.
* Apenas a **lista de palavras já enviadas** pela equipe na rodada e o **campo de texto** em aberto.
* **Pós-processamento, normalização e limites de entrada:**
  * *Trim* (remoção de espaços extras nas pontas) e conversão automática para **minúsculas**.
  * **Palavras compostas** são permitidas.
  * **Limite máximo de caracteres** para evitar textos excessivamente longos (25 caracteres).
  * **Normalização para validação e comparação:** Ignora acentos (NFD sem diacríticos) e normaliza espaços/hífens (`guarda-chuva` = `guarda chuva`; `árvore` vale para letra `A`; `agua` equivale a `água`), preservando o texto original digitado para exibição.
* **Validação de letra inicial:** Bloqueia palavras que não comecem com a letra em efeito (já considerando normalização de acentos) na digitação/envio. O jogador **precisa digitar a palavra completa** (incluindo a letra inicial, ex.: `banana` na letra `B`, e não `anana`).
* **Deduplicação automática:** Palavras equivalentes (após normalização) enviadas na mesma equipe são barradas automaticamente, avisando o segundo a digitar que a palavra já foi enviada (mesmo se quase simultâneo).

### Estado de Pausa

* Quando o anfitrião pausa o jogo:
  * A **imagem da TV é escondida**.
  * Toda a interface de palavras de **todos os celulares é oculta — inclusive a do anfitrião** (que vê apenas o botão de **Retomar** e controles básicos da sala), impedindo qualquer leitura ou digitação durante a pausa.

## 7. Pós-rodada e Apuração

* **Fim do timer:**
  * Dispara um **sinal sonoro alto** na TV.
  * A **imagem desaparece** imediatamente.
  * **Bloqueio de input e *grace time* (5 segundos):** Se o campo de texto estiver **vazio** quando o timer zerar, bloqueia na hora. Se já houver texto em andamento, permite apenas **terminar de digitar e enviar aquela única palavra** em até 5 segundos (bloqueando imediatamente após enviar ou caso apague o texto).
* **Início da conferência:**
  * As **listas das duas equipes ficam 100% públicas** na tela (já que não é mais possível enviar palavras).
  * A **imagem volta a aparecer estática** na TV para servir de consulta/prova caso haja contestação (sem zoom ou recursos extras).
  * **Celulares não-anfitrião e emotes:** Durante a conferência, os celulares que **não são o anfitrião** exibem a palavra atualmente em destaque na apuração + botões de **emotes/reações** que disparam animações flutuantes na TV para dar um clima leve e festivo (*whimsical*).
* **Auto-confirmação de palavras idênticas:** Palavras equivalentes (após normalização) submetidas pelas **duas equipes** já chegam **automaticamente confirmadas** (`Auto-confirmada`) e são puladas na conferência palavra a palavra (indo direto para *Final Touches* se todas forem idênticas, onde ainda podem ser contestadas/alteradas pelo anfitrião).
* **Exibição e auto-scroll na TV:** As palavras na tela de conferência/resultados aparecem **por inteiro** (com quebra de linha natural, e efeito de deslizar de um lado para o outro em palavras únicas compridas demais que não cabem nem com quebra de linha), e a lista rola automaticamente acompanhando a palavra atualmente em conferência pelo anfitrião.
* **Ordem de conferência:** Passagem **palavra a palavra** pelas palavras pendentes, alternando a cada rodada qual equipe é conferida primeiro. (Se não houver nenhuma palavra enviada na rodada, pula direto para o resumo entre rodadas).
* **Controle da apuração:** O ritmo e as decisões ficam integralmente a cargo do **anfitrião** (para ambas as equipes), que visualiza também a **lista completa das palavras de ambas as equipes** no próprio celular durante toda a conferência para facilitar a checagem de repetições, plurais e variações.
* **Ações e selos visuais por palavra:**
  * **Aprovar** → recebe selo **Aprovada**.
  * **Eliminar** → recebe selo **Bloqueada** (descarta palavra contestada ou inválida).
  * **Corrigir** → edita erro de digitação (ex.: `esfer` → `esfera`), **exigindo que a palavra corrigida continue começando com a letra da rodada**, e recebe selo **Corrigida e Aprovada**.
    * *Duplicata pós-correção:* Se após a correção a palavra ficar equivalente (após normalização) a outra já existente na **mesma equipe**, ela é **apagada** com uma mensagem de aviso de *palavra duplicada*.
* **Ajustes finais (*Final Touches*):** Ao terminar de passar por todas as palavras, há uma etapa rápida onde o anfitrião visualiza as listas completas e pode voltar a qualquer palavra anterior para bloquear, aprovar ou corrigir novamente antes de acionar a contagem.
* **Contagem de placar animada (pós-conferência):**
  * Acontece **somente depois** da conferência e dos ajustes finais.
  * **Aniquilação de antimatéria:** Palavras equivalentes (após normalização) enviadas pelas duas equipes se encontram e se autodestroem em uma animação de aniquilação (0 ponto).
  * Sobram apenas as palavras únicas e válidas de cada lado, somando **1 ponto** cada de forma animada.
* **Feedback audiovisual:** Efeitos visuais e sonoros claros na TV ao aprovar, eliminar ou anular palavras repetidas.
* **Regra de pontuação:**
  * Questões de idioma (plural, diminutivo, palavras compostas etc.) ficam sob **policiamento manual dos jogadores**, sem monitoramento automático.

## 8. Entre Rodadas e Fim de Jogo

* **Resumo entre rodadas (TV):**
  * Pontos ganhos na rodada atual + placar acumulado lado a lado.
  * Opcional: destaque de MVP de cada equipe na rodada.
  * Exibição da próxima letra selecionada ou **sorteio animado estilo roleta** (e seleção/sorteio da próxima imagem do pool).
* **Fim de jogo (TV):**
  * Tela de premiação / placar final acionada pelo anfitrião entre rodadas.
  * **Empates são aceitáveis** (exibidos normalmente na tela final).
  * **Painel geral de estatísticas e MVPs da partida:**
    * Maior quantidade de palavras digitadas.
    * Maior quantidade de palavras pontuadas.
    * **Digitador mais rápido:** maior média de **caracteres por segundo (CPS)** medidos entre a 1ª tecla digitada no campo e o envio de cada palavra (exigindo mínimo de **3 palavras** enviadas na partida).
    * **Digitador mais lento:** menor média de **CPS** sob a mesma regra (mínimo de **3 palavras** enviadas na partida).
    * *Regra de exibição:* Pares, trios, quartetos ou mais pessoas em um mesmo aparelho contam sempre como **uma única entidade** nas estatísticas (exibindo o grupo/ícone daquele aparelho).
* **Reinício de partida:** Opção para o anfitrião voltar todos os jogadores já logados para a **tela de configuração de partida** (pré-partida), permitindo rebalancear equipes e mudar regras sem que ninguém precise se reconectar.

## 9. Identidade Visual, Logotipo, Áudio e Vibe (Jackbox-like)

* **Logotipo e direção estética:** Logotipo criativo proprietário do Vibe-Foco integrado a uma interface bem vívida, animada e festiva, com energia de *party game* estilo **Jackbox**.
* **Animações:** Transições e animações expressivas em todo o fluxo (entrada de jogadores, roleta, contagem regressiva, aniquilação de palavras repetidas, pontuação, emotes na conferência, revelação de MVPs etc.).
* **Trilha sonora dinâmica e SFX:**
  * **Entre rodadas / Lobby:** Músicas festivas.
  * **Durante as rodadas:** Músicas tensas de timer acompanhando a contagem regressiva.
  * **Efeitos sonoros:** Sinais claros para fim de timer, aprovações, eliminações, anulações na apuração e emotes.
  * **Origem:** Áudios de bibliotecas de domínio público / CC0 (com fallback para geração por IA/API ou síntese caso necessário).

## 10. Engenharia, Qualidade, CI/CD e Documentação

* **Testes Automatizados Abrangentes:**
  * Testes unitários (regras de normalização, motor de estado/FSM, cálculo de CPS/MVPs, aniquilação de antimatéria, deduplicação, rate-limit, gerador de códigos).
  * Testes de integração (API REST, rotas `/admin/api/*`, persistência e recuperação SQLite, eventos Socket.IO multi-cliente simulando TV + anfitrião + jogadores + pausa + *grace time* + adoção de sessão órfã + reconexão).
  * Testes End-to-End (Playwright) exercitando fluxos completos com navegador real (TV + múltiplos celulares + apuração + contagem + reinício + admin).
* **Publicação de Imagem Docker (GHCR):**
  * `Dockerfile` multi-stage otimizado (`non-root`, healthcheck, volumes `/data` e `/data/images`) + `docker-compose.yml` de produção e desenvolvimento.
  * Workflow GitHub Actions (`.github/workflows/ci-publish.yml`) rodando lint, typecheck, testes automatizados e publicando imagem multi-arch (`linux/amd64`, `linux/arm64`) no **GitHub Container Registry (`ghcr.io/alghostzx/vibe-foco`)** via `GITHUB_TOKEN`.
* **Documentação Rica:**
  * `README.md` completo (apresentação visual com logotipo, início rápido local e Docker, variáveis de ambiente, guia de imagens/áudios, guia de deploy com **Nginx + Certbot + Authelia** para `/admin`, troubleshooting).
  * Documentação técnica em `docs/` (arquitetura e diagrama de estados, protocolo WebSocket, guia de segurança, guia de contribuição e testes).
