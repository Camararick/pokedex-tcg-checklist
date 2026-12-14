# Pokédex TCG Checklist (pt-BR)

Checklist completa da **Pokédex Nacional (1.025 Pokémon)** em português do Brasil (`pt-BR`) para colecionadores de **Pokémon TCG**, inspirada no [pokedexchecklist.com](https://www.pokedexchecklist.com/) — gratuita, sem limite de cartas, mobile-first, pronta para futuro empacotamento Android (APK via Capacitor) e com **sincronização automática no Google Drive** seguindo exatamente o mesmo padrão do **App Yawalapiti**.

## Recursos

- **Todos os 1.025 Pokémon** (Kanto a Paldea) com nomes oficiais em **pt-BR** do Pokémon TCG (incluindo *Tipo Nulo* e os 20 Pokémon Paradoxo como *Presa Grande*, *Lua Estrondo*, *Fogo Corrosão*, *Raio Fúria*, *Chifres Férreos*, etc.), além de busca por nome original em inglês e número.
- **Arte oficial ao lado do nome** com carregamento sob demanda (`lazy`), fallback automático e dois modos de visualização (**Cartões com foto ao lado** e **Grade compacta**).
- **Progresso geral e por geração** (Gen 1 a Gen 9), filtros por status (*Todos / Tenho / Faltando*), 18 tipos em pt-BR (modos OU / E), ordenação e filtros por detalhes da carta.
- **Detalhes da carta TCG por Pokémon**: idioma, raridade, Reverse Holo, 1ª Edição, coleção/set e observações.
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
