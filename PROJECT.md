# Plano do Jogo Vibe-Foco (Auto-hospedado)

## 1. Arquitetura Geral

* **Tela Principal (TV):** Display 100% passivo após selecionar o modo televisão. Zero interação com cursor/mouse durante o jogo (volume controlado normalmente pelo controle remoto da própria TV).

  * **Reconexão da TV:** Identificador local (cookie/localStorage) para reconexão automática caso recarregue ou perca a rede, além de um botão de **reconectar / recuperar sessão** usando o próprio código de **6 dígitos** como fallback.

* **Clientes (Celulares):** Acessam o mesmo endereço web para criar/configurar a sala (se anfitrião) e enviar respostas.

* **Painel Admin (Host do Servidor):** Bloco separado, acessível apenas por quem hospeda o site, para gerenciar e encerrar sessões zumbis.

## 2. Entrada, Sala e Sessões

* **Código e QR Code:** Ao entrar no modo televisão, a TV exibe um código de **6 dígitos** e um **QR Code** com a URL da sessão.

* **Entrada manual:** Jogadores podem abrir o site, escolher o modo jogador e digitar o código de 6 dígitos.

* **Sem lista pública:** O servidor não exibe lista de salas ativas.

* **Anfitrião:** O primeiro cliente a se conectar ao código de 6 dígitos torna-se o dono da sessão. Ele **é um jogador normal** dentro de uma equipe; a diferença é uma simbologia que remete a **juiz/autoridade** (como estrela de xerife, quepe de policial ou similar — **sem coroa**) para acessar os controles de gerenciamento e conduzir os momentos entre rodadas.

* **Fluxo de entrada do celular:**

  1. Escolher **1 ícone** (vinculado ao aparelho).

  2. Informar a **quantidade** e os **nomes dos jogadores** que respondem por aquele aparelho.

  3. Escolher em qual das duas equipes disponíveis entrar (como a composição das equipes já é pública na TV, não é necessário mostrar mais detalhes nessa etapa).

* **Persistência e Reconexão:**

  * Sessões salvas no servidor (não são destruídas ao minimizar navegador, atender chamada ou perder rede).

  * Reconexão automática para o mesmo aparelho.

  * Possibilidade de **adotar uma sessão órfã (*dangling session*)** caso o identificador local se perca ou troque de aparelho.

  * **Sem *guard rails* para desconexão do anfitrião:** Caso ele desconecte ou fique sem bateria, basta reconectar no mesmo aparelho ou adotar a sessão em outro (sem mecanismo automático de sucessão).

* **Saída no meio da partida:** Permitida como opção, mas a equipe fica desfalcada (sem redistribuição automática), para desencorajar abandonos.

## 3. Equipes e Jogadores

* **Equipes:** Estritamente **duas equipes** de tamanho aproximadamente igual, balanceadas pela contagem de **pessoas** (não de aparelhos).

* **Exibição:** Sempre que houver listagem de jogadores, os nomes aparecem **individualmente**, mas o ícone exibido é sempre o do **aparelho** onde aquele jogador está cadastrado.

* **Pontos de entrada (Digitadores):** Um único celular pode representar 1 ou mais jogadores físicos (ex.: 1 digitador para uma equipe de 4, ou 4 digitadores dedicados).

  * **Sem identificação individual por palavra:** O campo de texto é único e não pergunta quem digitou, para não atrasar aparelhos compartilhados.

  * **Estatísticas por aparelho:** Pares, trios, quartetos ou qualquer quantidade de pessoas em um mesmo aparelho contam sempre como **uma única entidade** para fins de estatísticas e MVPs.

* **Alteração de equipes:** Cabe **exclusivamente ao anfitrião** mudar jogadores de equipe — e **mudanças durante o jogo em andamento não são permitidas**.

## 4. Atribuições do Anfitrião

* Definir **nome** e **cor temática** de cada equipe (azul, vermelho, verde, rosa etc.).

* Definir o **tempo de duração** das rodadas.

* Escolher quais imagens (do conjunto inicial de **12 imagens**) entram na partida. **O jogo não pode ter mais rodadas do que imagens disponíveis** *(futuramente poderá ter um módulo de geração de imagens por IA para remover esse limite)*.

* Arrastar/mover jogadores (e pontos de entrada) entre equipes (apenas fora do jogo em andamento / pré-partida).

* Decidir quando encerrar a espera e **iniciar a partida**.

* **Pausar/retomar** o timer (exclusivo do anfitrião). **Não existe botão de encerrar a rodada antecipadamente** (para evitar cliques acidentais difíceis de desfazer).

* **Letra da rodada:** Padrão por sorteio excluindo letras já usadas, com opções de **resortear** (ex.: fugir de Q ou X) e escolha manual.

* **Conduzir a apuração:** Controlar o ritmo e decidir o status de cada palavra (aprovar, eliminar ou corrigir) na etapa pós-rodada, além de fazer os ajustes finais (*final touches*) antes da contagem.

* **Encerrar o jogo** entre rodadas para exibir a tela de placar final / premiação na TV.

* **Reiniciar a sala** após o fim do jogo, mantendo todos os jogadores logados de volta na tela de configuração.

* **Transferir o papel de anfitrião** para outro cliente conectado.

## 5. Interface no Pré-partida (Lobby na TV)

* **Equipes:** Quantas pessoas e quem está em cada equipe.

* **Identidade visual:** Cores temáticas, ícones (do aparelho) e nomes das equipes.

* **Configurações atuais:** Exibição em tempo real das configurações selecionadas pelo anfitrião (tempo de rodada, imagens selecionadas etc.).

* **Regras combinadas (cola opcional):** Lembrete visual sobre plural, diminutivo/aumentativo e acentuação — policiado pelos próprios jogadores, sem bloqueio automático pelo jogo.

* **Entrada:** Código de 6 dígitos e QR Code para quem ainda estiver entrando.

## 6. Início e Interface Durante a Rodada

### Início da Primeira Rodada (e seguintes)

* Ao iniciar a partida, a **primeira rodada** segue exatamente o mesmo fluxo do entre rodadas: exibe o placar (zerado na primeira), realiza o sorteio/seleção ou exibição da imagem e o sorteio/seleção da letra da rodada.

* Em seguida, **contagem regressiva (`3, 2, 1...`)** na TV antes da imagem aparecer, com a letra em efeito em destaque para preparar os jogadores.

### Tela Principal (TV)

* **Esquerda:** Imagem da rodada em proporção **4:3** (maior destaque).

* **Direita (painel lateral):**

  * Placar das duas equipes.

  * Quantidade de palavras submetidas por cada equipe na rodada.

  * Letra em efeito.

  * **Timer numérico** com mudança de cor por faixa de tempo (ex.: vermelho nos últimos \~10s).

  * Indicador da **rodada atual** (sem número final fixo, limitado à quantidade de imagens disponíveis).

  * **Lista dos jogadores** em cada equipe (nomes individuais informados na entrada, com o ícone do respectivo aparelho).

### Clientes (Celulares)

* **Tema claro** com a cor temática da própria equipe.

* Apenas a **lista de palavras já enviadas** pela equipe na rodada e o **campo de texto** em aberto.

* **Pós-processamento e limites de entrada:**

  * *Trim* (remoção de espaços extras nas pontas) e conversão automática para **minúsculas**.

  * **Palavras compostas** são permitidas.

  * **Limite máximo de caracteres** para evitar textos excessivamente longos (ex.: \~25 caracteres).

* **Validação de letra inicial:** Bloqueia palavras que não comecem com a letra em efeito já na digitação/envio. O jogador **precisa digitar a palavra completa** (incluindo a letra inicial, ex.: `banana` na letra `B`, e não `anana`).

* **Deduplicação automática:** Palavras idênticas (*case-insensitive*) enviadas na mesma equipe são barradas automaticamente, avisando o segundo a digitar que a palavra já foi enviada (mesmo se quase simultâneo).

### Estado de Pausa

* Quando o anfitrião pausa o jogo:

  * A **imagem da TV é escondida**.

  * Toda a interface dos **demais celulares é oculta** (incluindo o campo de texto e a **lista de palavras já enviadas**), impedindo qualquer leitura ou digitação durante a pausa.

## 7. Pós-rodada e Apuração

* **Fim do timer:**

  * Dispara um **sinal sonoro alto** na TV.

  * A **imagem desaparece** imediatamente.

  * **Bloqueio de input e *grace time* (5 segundos):** Se o campo de texto estiver **vazio** quando o timer zerar, bloqueia na hora. Se já houver texto em andamento, permite apenas **terminar de digitar e enviar** em até 5 segundos.

* **Início da conferência:**

  * As **listas das duas equipes ficam 100% públicas** na tela (já que não é mais possível enviar palavras).

  * A **imagem volta a aparecer estática** na TV para servir de consulta/prova caso haja contestação (sem zoom ou recursos extras).

  * **Emotes/reações dos jogadores:** Durante a conferência, todos os clientes que **não são o anfitrião** podem disparar emotes e animações na tela para dar um clima mais leve e festivo (*whimsical*).

* **Ordem de conferência:** Passagem **palavra a palavra**, alternando a cada rodada qual equipe é conferida primeiro.

* **Controle da apuração:** O ritmo e as decisões ficam integralmente a cargo do **anfitrião** (para ambas as equipes).

* **Ações e selos visuais por palavra:**

  * **Aprovar** → recebe selo **Aprovada**.

  * **Eliminar** → recebe selo **Bloqueada** (descarta palavra contestada ou inválida).

  * **Corrigir** → edita erro de digitação (ex.: `esfer` → `esfera`) e recebe selo **Corrigida e Aprovada**.

    * *Duplicata pós-correção:* Se após a correção a palavra ficar igual a outra já existente na **mesma equipe**, ela é **apagada** com uma mensagem de aviso de *palavra duplicada*.

* **Ajustes finais (*Final Touches*):** Ao terminar de passar por todas as palavras, há uma etapa rápida onde o anfitrião pode voltar a qualquer palavra anterior para bloquear, aprovar ou corrigir novamente antes de fechar a contagem.

* **Contagem de placar animada (pós-conferência):**

  * Acontece **somente depois** da conferência e dos ajustes finais.

  * **Aniquilação de antimatéria:** Palavras iguais enviadas pelas duas equipes se encontram e se autodestroem em uma animação de aniquilação (0 ponto).

  * Sobram apenas as palavras únicas e válidas de cada lado, somando **1 ponto** cada de forma animada.

* **Feedback audiovisual:** Efeitos visuais e sonoros claros na TV ao aprovar, eliminar ou anular palavras repetidas.

* **Regra de pontuação:**

  * Questões de idioma (plural, diminutivo, acentos, palavras compostas etc.) ficam sob **policiamento manual dos jogadores**, sem monitoramento automático.

## 8. Entre Rodadas e Fim de Jogo

* **Resumo entre rodadas (TV):**

  * Pontos ganhos na rodada atual + placar acumulado lado a lado.

  * Opcional: destaque de MVP de cada equipe.

  * Exibição da próxima letra selecionada ou **sorteio animado estilo roleta** (e da imagem também, caso configurado para ser aleatório).

* **Fim de jogo (TV):**

  * Tela de premiação / placar final acionada pelo anfitrião entre rodadas.

  * **Empates são aceitáveis** (exibidos normalmente na tela final).

  * **Painel geral de estatísticas e MVPs da partida:**

    * Maior quantidade de palavras digitadas.

    * Maior quantidade de palavras pontuadas.

    * Digitador mais rápido (velocidade de digitação, distinto da quantidade de palavras).

    * Digitador mais lento (velocidade de digitação).

    * *Regra de exibição:* Pares, trios, quartetos ou mais pessoas em um mesmo aparelho contam sempre como **uma única entidade** nas estatísticas (exibindo o grupo/ícone daquele aparelho).

* **Reinício de partida:** Opção para o anfitrião voltar todos os jogadores já logados para a **tela de configuração de partida** (pré-partida), permitindo rebalancear equipes e mudar regras sem que ninguém precise se reconectar.

## 9. Identidade Visual, Áudio e Vibe (Jackbox-like)

* **Direção estética:** Interface bem vívida, animada e festiva, com energia de *party game* estilo **Jackbox**.

* **Animações:** Tudo deve ter transições e animações expressivas (entrada de jogadores, roleta, contagem regressiva, aniquilação de palavras repetidas, pontuação, emotes na conferência, revelação de MVPs etc.).

* **Trilha sonora dinâmica:**

  * **Entre rodadas / Lobby:** Músicas festivas.

  * **Durante as rodadas:** Músicas tensas de timer acompanhando a contagem regressiva.

* **Efeitos sonoros:** Sinais claros para fim de timer, aprovações, eliminações e anulações na apuração.