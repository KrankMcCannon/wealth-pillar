# R3 · Rapporti operativi

R3 cambia i Rapporti, non il contratto contabile, lo storico dei budget o
la navigazione principale. Il mese in corso è la vista predefinita.
Settimana e Altro restano visibili su mobile; finestre annuali, periodi
completati e intervalli personalizzati sono nel selettore Altro.

## Cosa legge l’utente

- Il riepilogo mostra tutto l’intervallo scelto: entrate, uscite e saldo
  dei flussi. Il confronto dichiara sempre entrambe le finestre effettive.
  Mesi e anni di calendario già chiusi si confrontano interi (anche quando
  selezionati esattamente da Personalizzato): febbraio 1–28 contro gennaio
  1–31. La durata del calendario fa parte del consuntivo.
- Per mese, settimana e anno **in corso**, il confronto si ferma ai giorni
  in comune secondo il calendario di Roma. Se il mese precedente è più
  corto, il riepilogo conserva tutti i movimenti e il confronto dichiara
  esplicitamente quali giorni non hanno una corrispondenza. Le finestre
  mobili a dodici mesi conservano i propri limiti; un intervallo generico
  personalizzato si confronta con il blocco subito precedente della stessa
  durata, senza confonderlo con un consuntivo mensile.
- **Dove spendi di più** ordina le spese dell’intero intervallo. La pagina
  invia al massimo 12 categorie; le spese rimanenti sono mostrate come
  importo, senza attribuire una rettifica a una categoria inventata.
- **Cosa è cambiato** separa la differenza di spesa da quella del netto.
  Mostra le tre maggiori variazioni assolute per categoria, con segno e
  importi prima/ora, e l’eventuale differenza non spiegata dalle tre voci.
  Una base precedente pari a zero non genera una percentuale fittizia.
- Ogni importo di categoria apre i contributi paginati di R1 per quella
  finestra. Tornando indietro si ripristinano periodo e prospettiva.
  L’indice dei cicli budget si carica solo quando si apre l’approfondimento.

## Riferimenti per la scelta

[Power BI: mesi di calendario completi](https://learn.microsoft.com/en-us/power-bi/visuals/desktop-slicer-filter-date-range)
distingue mesi interi da finestre mobili; [NetSuite: periodi di confronto](https://docs.oracle.com/en/cloud/saas/netsuite/ns-online-help/section_0213040508.html)
offre mese chiuso contro il precedente; [Oracle Commerce: MTD su MTD](https://docs.oracle.com/cd/E23095_01/Platform.93/ATGCommerceReports/html/s0423reportoutput30.html)
documenta invece il confronto all’avanzamento. La scelta Wealth Pillar
combina i due comportamenti per le due domande, con precisione al giorno,
non al secondo.

## Letture e verifica

La pagina chiede una sola prospettiva autorizzata. Per un membro, PostgreSQL
considera sia l’attore sia i conti esclusivi di origine e destinazione dei
trasferimenti; il classificatore condiviso decide quali gambe contano. Il
gruppo non produce né serializza proiezioni per ogni persona.

Le finestre sono rami data/tenant distinti di **un’unica istruzione SQL**. Non
si legge il vuoto tra le finestre né si raggruppa per singolo giorno: il segno
rimane nella chiave per non compensare spese e rettifiche prima della
classificazione. Entrambi i lati del confronto finanziario vengono letti dallo
stesso snapshot dell’istruzione. Un errore di lettura non viene mostrato come
zero; i dettagli R1 mantengono le proprie garanzie di completezza.

Verifiche: finestre a fine mese, cambio giorno a Roma, personalizzato, YTD
ancorato e base zero; confronto con dettagli R1 per admin e membri, inclusa
una gamba attribuita da conto e la separazione fra outflow e ranking lordo;
oltre 6.000 movimenti nel test d’integrazione. La prova Chromium copre
predefinito mensile, drill-down, ritorno e finestra personalizzata del driver.

### Riproduzione delle misure SQL

```sh
pnpm baseline:sql --reports-only --rows 100000,1000000 --concurrency 1 --samples 20 --output /tmp/wp-r3-sql.json
```

Usa PostgreSQL 17 isolato e fixture sintetiche. Confronta le query repository
R1 e R3 con righe, byte JSON mappati, tempi e piani EXPLAIN. Non misura la
latenza della pagina in produzione. Nessuna migrazione o nuovo indice.

Con 1.000.000 di transazioni sintetiche (600.001 nel gruppo caldo), venti
campioni per forma di query:

| Proiezione gruppo | R1, righe / JSON mappato | R3, righe / JSON mappato |
| ----------------- | -----------------------: | -----------------------: |
| Mese e confronto  |          5.252 / 1,25 MB |          1.048 / 0,24 MB |
| Anno e confronto  |        63.118 / 15,10 MB |          1.099 / 0,25 MB |

Per il membro, R3 restituisce 282 righe per il mese e 285 per l’anno, senza
preparare le altre viste. Il piano annuale del gruppo continua a usare file
temporanei su questa fixture: la riduzione del risultato non equivale a
eliminare il costo di leggere la storia. Non sono stati aggiunti indici o viste
materializzate sulla sola base del benchmark.
