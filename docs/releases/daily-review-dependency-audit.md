# Daily Review · verifica dipendenze

## Versioni risolte

Il lockfile risolve Next.js 16.4.6, Postgres.js 4.2.0, Vitest 5.1.2 e
jest-dom 8.0.0. Il manifest fissa pnpm 12.28.0. L'azione di installazione CI
usa `--frozen-lockfile`; Quality comprende audit, controlli statici, test,
build e preview isolata.

## Decisioni

- [PR 159](https://github.com/KrankMcCannon/wealth-pillar/pull/159) è
  sostituita dall'aggiornamento coordinato di jest-dom, Vitest e
  coverage-v8. [jest-dom 8](https://github.com/testing-library/jest-dom/releases/tag/v8.0.0)
  richiede Vitest 5. Il lockfile è stato rigenerato con pnpm 12.28.0 e
  verificato con installazione congelata.
- [PR 162](https://github.com/KrankMcCannon/wealth-pillar/pull/162) modifica
  manifest e lockfile delle dipendenze di sviluppo. La CI osservata sul commit
  f3b1bfe1cf13a40df828fe37c201649947c25bf9 ha superato controlli statici,
  unit test, integrazione PostgreSQL e build. La preview Chromium è fallita
  per un selettore conto con due elementi corrispondenti. Quality è fallito.
  Questa release riprende le versioni proposte sulla base aggiornata,
  con Vitest 5 e jest-dom 8 coordinati. La smoke suite usa il selettore
  dell'area conti quotidiani per evitare ambiguità.
- Per Next.js e Postgres.js sono stati confrontati i tag risolti con le
  [release Next.js](https://github.com/vercel/next.js/releases/tag/v16.4.6) e
  [Postgres.js](https://github.com/porsager/postgres/releases/tag/v4.2.0).
  La ricerca GitHub Advisory Database per le due versioni non ha restituito
  corrispondenze al momento della verifica. L'audit CI resta necessario
  perché gli advisory possono cambiare.
- La compatibilità operativa di Postgres.js 4 è verificata dal job dedicato
  ai flussi finanziari su PostgreSQL 17. Le versioni di Postgres.js e
  Next.js restano invariate in questo aggiornamento.

## Verifica finale di sicurezza

L'audit del lockfile ha rilevato un advisory moderato su `semver` 6.3.1,
transitivo di `eslint-plugin-import`. L'override limita l'aggiornamento alla
linea 6 e risolve 6.3.2, versione corretta secondo
[GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6).
L'installazione congelata e `pnpm audit` sono stati ripetuti sul lockfile
aggiornato, senza advisory segnalati al momento della verifica.
