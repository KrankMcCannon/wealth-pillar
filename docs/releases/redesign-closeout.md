# Collaudo finale Wealth Pillar · R0–R7

## Pubblicazione e confini della verifica

- **Produzione:** Netlify ha pubblicato `2f729024` il 5 dicembre alle
  19:55 CET. La [ricevuta del sito pubblico](https://wealthpillar.netlify.app/wealth-pillar-release.json)
  coincideva con il commit esatto del deploy al momento del collaudo.
- Il [run di `master`](https://github.com/KrankMcCannon/wealth-pillar/actions/runs/47556379168)
  conferma **Quality** e **Chromium con PostgreSQL 17 isolato** sullo stesso
  commit. Non usiamo un Deploy Preview annullato come prova.
- In produzione, la verifica del journal in sola lettura ha restituito
  **7 migrazioni applicate, 0 in sospeso**.
- Sul sito pubblico, la pagina di accesso risponde e le cinque route
  principali rinviano una navigazione anonima al flusso di autenticazione.
  È un controllo al confine del sito, non una sessione autenticata su dati
  reali. Il collaudo funzionale usa il database sintetico del progetto.

## Risultati misurati

### Database

| Campione sintetico                              |    Prima |    Dopo |
| ----------------------------------------------- | -------: | ------: |
| Rapporti, mese e confronto: righe aggregate     |    5.252 |   1.048 |
| Rapporti, anno e confronto: righe aggregate     |   63.118 |   1.099 |
| Rapporti, anno e confronto: JSON del repository | 15,10 MB | 0,25 MB |
| Ricorrenti: date lette per 20 serie nella vista |    1.200 |      20 |

Rapporti: fixture da 1.000.000 di transazioni, 600.001 nel gruppo caldo.
Ricorrenti: campione separato da 300.000 movimenti. Sono proiezioni SQL
locali, non tempo di pagina né traffico misurato in produzione.
Vedi [R3](r3-reports.md) e [R7](r7-recurring-tablet.md).

### Browser

Mediana in millisecondi fino al primo contenuto utile. Stesso Mac,
Chromium 159, emulazione Pixel 5, rete locale non limitata, cinque campioni
per combinazione. Commit confrontati: R0 `69aecf8a` e R7 `2f729024`. Il
sito R7 usa lo stesso seed di base e include il conto riserva sintetico
aggiunto in R5. Il browser non misura una rete mobile né cache fredde
del server.

| Vista           | Apertura R0 → R7 | Ricarica R0 → R7 | Tap dalla Home R0 → R7 |
| --------------- | ---------------: | ---------------: | ---------------------: |
| Home            |        275 → 275 |        161 → 177 |                      — |
| Rapporti        |        275 → 274 |        178 → 178 |                95 → 96 |
| Movimenti       |        291 → 291 |        179 → 192 |               95 → 195 |
| Budget          |        290 → 267 |        192 → 160 |              395 → 128 |
| Dettaglio conto |        257 → 257 |        159 → 176 |                      — |

L'apertura diretta è simile nella maggior parte delle viste. Nel
campione, il passaggio Home → Movimenti è più lento e merita una
misura dedicata prima di profilare la causa. Il miglioramento di Budget
sul tap è anch'esso descrittivo: lo stesso R0 mostrava dispersione tra
run, quindi non va proiettato al traffico reale o trattato come SLA.
Nessuna affermazione di accelerazione generale dell'app.

Ripetizione: `pnpm baseline:browser` con il setup isolato in
[`tests/README.md`](../../tests/README.md). Il runner individua il link
dalla destinazione, non dalla sua traduzione, e aspetta il contenuto
effettivamente visibile sui frame del browser, senza il backoff delle
asserzioni usato in precedenza.

## Controlli ancora manuali

- iPhone e Android reali: login, dashboard, Registrati/Ricorrenti, ritorno
  da dettaglio conto e contributi, prova su rete mobile.
- iPad in verticale e orizzontale: leggibilità, colonne e filtri. Provare
  anche VoiceOver/TalkBack e testo ingrandito. I viewport Chromium non
  sostituiscono questi test.
- Non attivare nuovi processi che generano ricorrenze: non c'è una verifica
  di un job in produzione. R7 riguarda previsione e consultazione.

Non sono stati modificati database, impostazioni Netlify o identità Clerk.
