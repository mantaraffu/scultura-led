# Kit per creare scene e prime scene — design

Data: 2026-10-25. Estende la spec generale `2026-10-22-scultura-led-design.md` (§6 "API delle scene", pagina `/dev`, guida delle scene) e la sostituisce dove sono in conflitto. Si realizza nel piano 6.

## 1. Obiettivo e destinatari

- Le scene le scrivono l'autore e **studenti dell'Accademia con poca esperienza di codice**, in p5.js.
- Gli studenti lavorano sul proprio portatile **senza installare niente**: un sito statico pubblico.
- Le scene arrivano all'opera **per invio all'autore**, che le controlla e le copia in `scenes/` sul Mac mini (ricarica a caldo del piano 4). Nessun caricamento dal pannello.
- Il piano include anche il materiale didattico e 3–4 scene vere per l'inaugurazione.

## 2. Il kit online

### 2.1 Pubblicazione

- Sito statico in un **repository pubblico separato** (`scultura-led-kit`) con GitHub Pages; il repository principale resta privato.
- `npm run kit:build` assembla il sito in `kit/dist/`: il motore di disegno del renderer (**gli stessi file** di `renderer/`, non una copia riscritta), p5.js, three.js, l'editor, la guida, il modello, gli esempi e le scene dell'opera che l'autore sceglie di pubblicare. `npm run kit:publish` aggiorna il repository pubblico (push su un clone locale configurato in `config/kit.json`, chiesto conferma prima del push).
- Il kit **sostituisce la pagina `/dev`** della spec generale. Con `npm run dev` lo stesso kit è servito anche dal server su `/kit/`, con i dati del simulatore del server al posto di quelli simulati nel browser.
- Il kit non contiene configurazioni, credenziali, dati reali né indirizzi dell'installazione. Nessuna dipendenza da CDN: tutto dentro il sito.

### 2.2 Pagina

Disposizione su PC: editor a sinistra, a destra vista 3D e tela piatta, sotto la sezione Dati e i parametri. Su schermi stretti: schede (Codice, Vista, Dati). Stile scuro come il pannello.

- **Vista 3D** (three.js): basamento Ø 3000 × 750 mm, 4 bracci a X con facce larghe 500 mm, alte 3500 mm e inclinate; la striscia 512×896 applicata come texture sulle facce. Rotazione con mouse/dito; viste rapide "tra due bracci", "lungo una diagonale", "dall'alto".
- **Tela piatta**: lo spazio di disegno ingrandito (`strip` 512×896 con le 4 colonne; `panorama` con le 4 finestre evidenziate).
- **Editor**: numeri di riga e colori della sintassi (CodeMirror 5, file singolo, senza compilazione). Apri un `.js` dal computer o parti dal modello/da un esempio; **Salva** scarica il file; il lavoro in corso resta nel browser (`localStorage`, con gestione degli errori di accesso). La scena si riesegue a ogni modifica dopo una breve pausa.
- **Parametri**: cursori, colori, interruttori, elenchi generati dalla dichiarazione `params` (formato esteso della spec del pannello §3.1).
- **Tempo**: pausa, velocità ×1/×10/×60 per vedere un giorno di dati in pochi minuti.
- **Errori in italiano** con la riga: errori di sintassi e d'esecuzione mostrati sopra l'editor e evidenziati sulla riga; suggerimenti per i nomi p5 sbagliati più comuni ("`fil` non esiste: forse volevi `fill`?"). Avvisi di formato: manca `name`/`draw`, `space` non valido, parametro senza `default`, grandezza in `metrics` sconosciuta.
- **Controlla la scena**: esegue la scena per 30 s (tempo accelerato) e dice "Pronta da inviare" oppure l'elenco di cosa correggere (errori, fps medi sotto 30, formato). Spiega come inviare il file all'autore.

### 2.3 Dati e relazione con le variabili di p5

Sezione **Dati** sempre visibile. Per ogni grandezza di `config/metrics.json` (copiato nel kit senza dati reali):

- chiave da usare nel codice (`pm10`), nome leggibile, unità, intervallo `min`–`max`;
- valore attuale e **`norm`** (0–1) con una barra; `stale`, `ageMinutes`, `trend`; piccolo grafico dello storico;
- cursore **"imposta a mano"** (sostituisce il valore simulato finché è attivo) e interruttore "dato vecchio" / "dato mancante" per provare quei casi;
- pulsante **"copia nel codice"** che inserisce `const pm10 = data.get('pm10');` nell'editor.

Dati simulati con lo stesso ciclo giorno/notte del simulatore del server (`server/sources/simulator.js`, riusato nel browser) e lo stesso calcolo di `norm`, `stale`, `trend`, `history` del renderer.

**Relazione dati → variabili → forma:**

- Il kit registra le chiamate a `data.get(...)` durante `draw` ed evidenzia nella sezione Dati le grandezze usate dalla scena, con la riga del codice dove sono lette.
- Funzione `osserva(nome, valore)` disponibile nelle scene: nel kit mostra il valore della variabile, aggiornato dal vivo, accanto al dato letto nella stessa scena, come catena: **PM10 42 µg/m³ → norm 0,42 → riga 18 → `diametro` = 126**. Sull'opera `osserva()` non fa nulla (nessun costo).
- Muovendo il cursore di un dato si vedono cambiare insieme valore, variabile osservata e forma (tela e 3D).

## 3. Materiale didattico

- **Modello** `scenes/_modello.js`: scena minima funzionante, commentata riga per riga in italiano (struttura, `setup`, `draw`, `ctx.column`, un dato, un parametro). Il prefisso `_` lo esclude dall'opera (regola già in vigore).
- **Otto esempi graduali** in `kit/esempi/`, uno per concetto: (1) colore che respira nel tempo (`ctx.time`); (2) una forma per faccia (`ctx.column`); (3) movimento; (4) passaggio da una faccia all'altra (`panorama`, `ctx.wrap`); (5) un dato guida la forma (`norm`, `map()`); (6) dati vecchi e mancanti; (7) parametri regolabili; (8) storico e andamento (`history`, `trend`). Ogni esempio usa `osserva()` per le variabili chiave.
- **Guida delle scene** `docs/scene-guide.md` (anche nel kit come pagina): cos'è una scena; spazi `strip` e `panorama`; dati (`value`, `norm`, `stale`, `trend`, `history`) e **relazioni tipiche** dato → dimensione, colore (`lerpColor`), velocità, trasparenza; variazioni lente senza scatti; cosa fare con dati vecchi o mancanti; consigli per i LED (fondo nero, colori saturi, spessori minimi 3–4 px, al massimo 2 facce visibili insieme, WEBGL con origine al centro, non modificare gli oggetti restituiti da `data.get()`); `ctx.time` invece di `frameCount`; come inviare la scena all'autore.

## 4. Prime scene dell'opera

3–4 scene in `scenes/`, proposte e poi riviste con l'autore, sui dati reali di `config/metrics.json`. Proposte iniziali: "Respiro" (PM10 e qualità dell'aria), "Pulsazione" (rumore), "Vento" (forme che girano attorno alla scultura secondo direzione e velocità del vento, `panorama`), "Affollamento" (persone). Ognuna con parametri dichiarati (`label`, `type`) e comportamento definito per dati vecchi o mancanti. Formano la playlist predefinita (`config/playlist.json`).

## 5. Documenti

- `docs/collaudo.md` come previsto dalle note dei piani 2, 3 e 4 (ordine delle colonne, pannello 500×500 e altezza con il pattern Grid, uniformità 4000/3000 nit, blackout e riaccensione, riavvio a freddo, prove del VX400 e dell'ingresso HDMI).

## 6. Prove

- Test automatici: build del kit (file attesi presenti, nessun file di `config/` sensibile, nessun riferimento a CDN), registrazione delle letture di `data.get`, `osserva()`, validazione del formato della scena e messaggi d'errore, simulatore nel browser (stessa uscita del server a parità di orario e generatore casuale), ogni esempio e ogni scena dell'opera eseguiti per N fotogrammi con il finto p5 esteso (`test/helpers/fake-p5.js`) senza errori.
- Prova manuale: il kit aperto da file statico in un browser, con un esempio modificato, errore voluto, "Controlla la scena", "Salva"; le scene dell'opera viste sulla scultura (o in `npm run dev`) e riviste con l'autore.

## 7. Fuori da questo lavoro

- Caricamento delle scene dal pannello o area "bozze".
- Editor visuale senza codice.
- Dati reali nel kit.
