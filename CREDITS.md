# Créditos e Licenças de Mídia — Vibe-Foco

## Trilhas Sonoras Instrumentais (Playlist Dinâmica `/data/audio`)

O script [`scripts/download-bgm.mjs`](scripts/download-bgm.mjs) baixa e normaliza 40 faixas instrumentais (20 para o Lobby/Espera e 20 para as Rodadas) do catálogo oficial de **Kevin MacLeod (incompetech.com)**.

Todas as 40 faixas abaixo são licenciadas sob **Creative Commons: By Attribution 4.0 License (CC BY 4.0)**:
> Music by **Kevin MacLeod** (<https://incompetech.com>)  
> Licensed under Creative Commons: By Attribution 4.0 License  
> <https://creativecommons.org/licenses/by/4.0/>

### Lobby / Sala de Espera (Jazz, Lounge & Bossa Nova — 20 faixas)
1. *"Lobby Time"* — Kevin MacLeod (incompetech.com)
2. *"Airport Lounge"* — Kevin MacLeod (incompetech.com)
3. *"Backbay Lounge"* — Kevin MacLeod (incompetech.com)
4. *"Bossa Antigua"* — Kevin MacLeod (incompetech.com)
5. *"Jazz Brunch"* — Kevin MacLeod (incompetech.com)
6. *"Apero Hour"* — Kevin MacLeod (incompetech.com)
7. *"Leopard Print Elevator"* — Kevin MacLeod (incompetech.com)
8. *"Local Forecast - Elevator"* — Kevin MacLeod (incompetech.com)
9. *"Ultralounge"* — Kevin MacLeod (incompetech.com)
10. *"Pleasant Porridge"* — Kevin MacLeod (incompetech.com)
11. *"Vibing Over Venus"* — Kevin MacLeod (incompetech.com)
12. *"On Hold for You"* — Kevin MacLeod (incompetech.com)
13. *"George Street Shuffle"* — Kevin MacLeod (incompetech.com)
14. *"Night in Venice"* — Kevin MacLeod (incompetech.com)
15. *"Cool Vibes"* — Kevin MacLeod (incompetech.com)
16. *"Backed Vibes (clean)"* — Kevin MacLeod (incompetech.com)
17. *"Deuces"* — Kevin MacLeod (incompetech.com)
18. *"BossaBossa"* — Kevin MacLeod (incompetech.com)
19. *"Casa Bossa Nova"* — Kevin MacLeod (incompetech.com)
20. *"Sidewalk Shade"* — Kevin MacLeod (incompetech.com)

### Rodada Ativa (Tensão, Mistério & Foco — 20 faixas)
1. *"Morgana Rides"* — Kevin MacLeod (incompetech.com)
2. *"Covert Affair"* — Kevin MacLeod (incompetech.com)
3. *"Spy Glass"* — Kevin MacLeod (incompetech.com)
4. *"Deadly Roulette"* — Kevin MacLeod (incompetech.com)
5. *"Hard Boiled"* — Kevin MacLeod (incompetech.com)
6. *"Half Mystery"* — Kevin MacLeod (incompetech.com)
7. *"Rising Tide (faster)"* — Kevin MacLeod (incompetech.com)
8. *"Stay the Course"* — Kevin MacLeod (incompetech.com)
9. *"Twisting"* — Kevin MacLeod (incompetech.com)
10. *"Ethernight Club"* — Kevin MacLeod (incompetech.com)
11. *"Constance"* — Kevin MacLeod (incompetech.com)
12. *"Machinations"* — Kevin MacLeod (incompetech.com)
13. *"Hidden Agenda"* — Kevin MacLeod (incompetech.com)
14. *"Volatile Reaction"* — Kevin MacLeod (incompetech.com)
15. *"Movement Proposition"* — Kevin MacLeod (incompetech.com)
16. *"Brain Dance"* — Kevin MacLeod (incompetech.com)
17. *"Envision"* — Kevin MacLeod (incompetech.com)
18. *"Investigations"* — Kevin MacLeod (incompetech.com)
19. *"Cipher"* — Kevin MacLeod (incompetech.com)
20. *"Laserpack"* — Kevin MacLeod (incompetech.com)

### Como baixar/atualizar as trilhas no seu servidor
```bash
node scripts/download-bgm.mjs --out ./data/audio
```
Você também pode adicionar ou remover qualquer arquivo `.mp3`, `.ogg`, `.m4a`, `.webm` ou `.wav` diretamente nas pastas `data/audio/lobby/` e `data/audio/round/` — a TV detecta e embaralha automaticamente sem precisar reiniciar o servidor.
