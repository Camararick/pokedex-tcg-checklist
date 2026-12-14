# Pokédex TCG Checklist (pt-BR)

Checklist completa da **Pokédex Nacional (1.025 Pokémon)** em português do Brasil (`pt-BR`) para colecionadores de **Pokémon TCG**, inspirada no [pokedexchecklist.com](https://www.pokedexchecklist.com/) — gratuita, sem limite de cartas, mobile-first, pronta para futuro empacotamento Android (APK via Capacitor) e com **sincronização automática no Google Drive** seguindo exatamente o mesmo padrão do **App Yawalapiti**.

## Recursos

- **Todos os 1.025 Pokémon** (Kanto a Paldea) com nomes oficiais em **pt-BR** do Pokémon TCG (incluindo *Tipo Nulo* e os 20 Pokémon Paradoxo como *Presa Grande*, *Lua Estrondo*, *Fogo Corrosão*, *Raio Fúria*, *Chifres Férreos*, etc.), além de busca por nome original em inglês e número.
- **Foto oficial ou Carta Real do TCG em pt-BR (TCGdex):** escolha a carta exata da sua coleção pela API gratuita TCGdex (preenchendo coleção e raridade automaticamente) e alterne entre *Arte Pokédex* e *Carta Real*, além de atalho direto para **LigaPokémon** e **Pokémon.com BR**.
- **Modo Pasta Física (3×3 e 4×3):** folheie sua coleção página por página exatamente como em pastas de 9 ou 12 bolsos (com suporte a 2 páginas lado a lado no desktop), indicador automático de `Pasta · Página · Slot` em cada Pokémon e botão para pular direto à 1ª carta faltante.
- **Quero Upgrade, Repetida para Troca e Lista para WhatsApp:** marque cartas que você já tem mas busca versão melhor (`★ Upgrade`) ou repetidas (`⇄ Troca`), filtre rapidamente e copie listas formatadas para grupos de WhatsApp.
- **Progresso geral e por geração** (Gen 1 a Gen 9), filtros por **10 tipos de Energia do Pokémon TCG** ou pelos **18 tipos dos jogos** (modos OU / E), ordenação e filtros por detalhes da carta.
- **Linha evolutiva sem poluir a tela:** veja toda a cadeia evolutiva clicável dentro dos detalhes de cada Pokémon (com status de posse e troca rápida entre evoluções) ou ative o chip `+ Ver linha evolutiva` direto na busca para agrupar evoluções de gerações diferentes.
- **Modo Offline Real (PWA + Service Worker):** funciona sem internet em lojas e eventos de TCG, cacheia automaticamente as artes carregadas e oferece pré-carregamento de imagens por geração.
- **Múltiplos fichários (Binders)** sincronizados em conjunto.
- **Sincronização Google Drive (padrão App Yawalapiti)**:
  - Google Apps Script (`docs/google-apps-script.gs`) gravando `pokedex-tcg-dados.json` no seu Drive.
  - Proteção anti-wipe no cliente e no servidor (`BLOCKED_EMPTY_OVERWRITE`), validação de primeiro acesso e proteção por timestamp (`REMOTE_NEWER`).
  - Backups automáticos na subpasta `pokedex-tcg-backups/` (até 30 versões) + até 5 snapshots locais no aparelho.
  - Suporte nativo a Web (`fetch`) e Android/Capacitor (`CapacitorHttp` com redirecionamento 302 manual).
- **Exportar/Importar CSV e JSON**, **Imprimir checklist / faltantes** e **Compartilhar imagem PNG do progresso**.

## Configurar a sincronização no Google Drive

1. Acesse [script.google.com](https://script.google.com) e clique em **Novo projeto**.
2. Cole todo o conteúdo de [`docs/google-apps-script.gs`](./docs/google-apps-script.gs).
3. Altere `SECRET_TOKEN` para a sua senha secreta (e opcionalmente informe o `FOLDER_ID` de uma pasta específica do Drive).
4. Clique em **Implantar → Nova implantação → App da Web**:
   - **Executar como:** `Eu`
   - **Quem pode acessar:** `Qualquer pessoa`
5. Copie a URL terminada em `/exec`, abra o botão **Google Drive** no topo do site, informe a URL e o Token secreto e clique em **Conectar e sincronizar**.

> Dica: você também pode salvar a URL do script como variável de repositório `VITE_DRIVE_SYNC_URL` no GitHub (Settings → Secrets and variables → Actions → Variables) ou passar via `?script=https://...` na primeira abertura.

## Desenvolvimento e Futuro APK Android

```bash
npm install
npm run dev      # Servidor local
npm test         # Testes unitários (sync-guard)
npm run build    # Build de produção em dist/
```

O projeto já inclui `capacitor.config.ts`, `@capacitor/core` e suporte a `CapacitorHttp` em `src/lib/drive-sync.ts`, pronto para gerar o APK Android (`npx cap add android && npm run cap:sync`) quando solicitado.
