# Kit delle scene per gli studenti — istruzioni di realizzazione

Questo documento descrive **come costruire** il kit online con cui gli studenti scrivono le scene della scultura. Il **cosa** è nella spec `docs/superpowers/specs/2026-10-25-kit-scene-design.md`: in caso di conflitto vale la spec. Chi realizza il kit carica anche la skill `.claude/skills/kit-studenti/SKILL.md`, che riassume regole e controlli.

Il lavoro è diviso in due parti, ognuna con un proprio piano:

- **6a — kit funzionante**: editor, tela piatta, dati con `osserva()`, parametri, tempo, errori in italiano, "Controlla la scena", costruzione del sito, `/kit/` sul server di sviluppo. Alla fine gli studenti possono già scrivere e provare scene.
- **6b — completamento**: vista 3D, modello commentato, 8 esempi, guida delle scene, collaudo, pubblicazione su GitHub Pages.

---

## 1. Idea in breve

Lo studente apre una pagina web. A sinistra scrive la scena (un file `.js` come quelli in `scenes/`), a destra la vede girare sulla tela piatta 512×896 (e, in 6b, sulla scultura in 3D). Sotto c'è la sezione **Dati**: per ogni sensore il valore simulato, `norm`, un cursore per cambiarlo a mano e, accanto, le variabili che la scena "osserva" con `osserva()`. Così vede la catena **dato → norm → variabile → forma**. Quando la scena è pronta preme **Controlla la scena**, poi **Salva** e manda il file all'autore, che lo copia in `scenes/` sul Mac mini.

Il kit è un **sito statico**: nessun server, nessuna installazione, nessun dato reale. Usa **gli stessi file** del renderer dell'opera per il contesto `ctx`, i parametri, la geometria e il calcolo dei dati, così una scena che funziona nel kit funziona sulla scultura.

## 2. Principi da non tradire

1. **Stesso motore dell'opera.** Il kit importa `renderer/context.js`, `renderer/data.js`, `shared/layout.js`, `shared/params.js`, `shared/aggregate.js` e `server/sources/simulator.js` così come sono. Se serve cambiarli, si cambiano per tutti (con i test dell'opera verdi), mai copiati e modificati.
2. **Nessuna dipendenza da CDN.** p5, three.js, CodeMirror, acorn, Preact+htm sono copiati nel sito costruito. Versioni esatte in `package.json`, senza `^`.
3. **Nessun segreto nel kit.** Il sito costruito non contiene `config/` (salvo i dati pubblici di `metrics.json`: chiave, nome, unità, min, max), `data/`, `logs/`, credenziali, indirizzi IP dell'installazione.
4. **Scritto per chi programma poco.** Tutti i testi in italiano semplice; errori che dicono cosa fare; nessun gergo non spiegato.
5. **Il kit non può bloccarsi.** Un ciclo infinito o un errore nella scena dello studente non deve congelare la pagina né perdere il codice scritto.
6. **Sull'opera, `osserva()` non costa nulla.** È una funzione vuota.

## 3. Struttura dei file

```
kit/
  index.html          pagina del kit (import map, stile, montaggio di Preact)
  style.css           stile scuro: stessi colori del pannello (panel/style.css, :root)
  main.js             avvio: monta App
  app.js              disposizione: Codice | Vista | Dati (schede sotto 900 px)
  editor.js           CodeMirror 5: apri, modello/esempi, salvataggio locale, Salva
  stage.js            esecuzione della scena: p5 in modalità istanza, ciclo, errori
  compile.js          acorn: errori di sintassi, guardia dei cicli, modulo da Blob
  errors.js           traduzione degli errori in italiano + suggerimenti per nomi sbagliati
  check.js            controlli di formato e "Controlla la scena"
  sim.js              dati simulati nel browser: orologio virtuale, ritocchi a mano
  probe.js            registrazione di data.get() e osserva(): cosa legge la scena e dove
  preview.js          striscia 512x896 composta con sourceCopies + orologio a 30 fps
  panels/
    data.js           sezione Dati
    params.js         cursori dei parametri (dalla dichiarazione params)
    time.js           pausa, ×1 ×10 ×60
    flat.js           tela piatta ingrandita (strip con le colonne, panorama con le finestre) e i 4 ritagli
    view3d.js         vista 3D: geometria della scultura, three.js, viste rapide
  esempi/             (6b) 01-respiro.js … 08-storico.js
  guida.html          (6b) la guida delle scene come pagina
server/tools/kit-build.js     npm run kit:build  → kit/dist/
server/tools/kit-publish.js   npm run kit:publish (6b)
config/kit.json               scene da pubblicare, percorso del clone del repo pubblico (6b)
scenes/_modello.js            (6b) modello commentato riga per riga
docs/scene-guide.md           (6b) guida delle scene
docs/collaudo.md              (6b) prove sulla scultura
test/kit/…                    test del kit
```

Il sito costruito (`kit/dist/`) ha questa forma, con percorsi relativi (funziona da GitHub Pages, da `/kit/` sul server e da un'apertura locale servita):

```
kit/dist/
  index.html, style.css, *.js, panels/, esempi/, guida.html
  lib/renderer/context.js, lib/renderer/data.js
  lib/shared/layout.js, params.js, aggregate.js
  lib/sim/simulator.js
  lib/metrics.json             solo { chiave: { label, unit, min, max } }
  scene/                       scene dell'opera scelte in config/kit.json
  vendor/p5/, vendor/three/, vendor/codemirror/, vendor/acorn/, vendor/htm/
```

I moduli condivisi importano `../shared/…`: la build mantiene le stesse posizioni relative (`lib/renderer` accanto a `lib/shared`) così non serve riscriverli.

## 4. Dipendenze nuove

| Pacchetto | Uso | Note |
|---|---|---|
| `codemirror@5.65.x` | editor con numeri di riga e colori | versione 5: file singolo, niente compilazione; serve `lib/codemirror.js`, `mode/javascript`, `addon/edit/matchbrackets` e `closebrackets`, un tema scuro |
| `acorn@8.x` | analisi del codice dello studente | errori di sintassi con riga e colonna, guardia dei cicli |
| `three@0.186.1` | vista 3D | modulo ES; la build copia `three.module.js`, `three.core.js` (importato dal primo) e `examples/jsm/controls/OrbitControls.js`. Nell'import map serve anche `"three"` nudo: OrbitControls importa per nome |

Fissare la versione esatta disponibile al momento e annotarla nelle note di esecuzione del piano. p5 resta `1.11.13`, htm/Preact come nel pannello.

## 5. Parte 6a — passi

Ogni passo è un'unità con i suoi test. Ordine consigliato.

### 5.1 `osserva()` sull'opera (piccolo, va per primo)

- In `renderer/main.js`, prima di caricare le scene: `globalThis.osserva ??= () => {};`
- In `test/scenes.test.js` (e in ogni test che esegue scene): definire `globalThis.osserva = () => {}` nel setup.
- Test: una scena che chiama `osserva('x', 1)` gira con il finto p5 senza errori.

### 5.2 Dati simulati nel browser (`kit/sim.js`)

- Orologio virtuale: `clock = { now(), speed, paused }`. Parte dall'ora reale; `speed` ∈ {1, 10, 60}; in pausa si ferma. **Accelera solo i dati**, non `ctx.time` (le animazioni restano alla loro velocità).
- Ogni 10 s *virtuali* chiama `createSimulator({ metrics, sensors: ['SIM1','SIM2'], now: clock.now }).poll()` e passa le letture a `createData({ now: clock.now }).add(...)`. All'avvio riempie le ultime 24 ore virtuali (una lettura ogni 10 min) così `history` e `trend` hanno senso subito.
- Ritocchi a mano per grandezza: `override[metric] = { value?: number, stale?: boolean, missing?: boolean }`. Il `data` passato alla scena è un involucro:
  - `missing` → `get()` restituisce `null`;
  - `value` → copia dell'aggregato con `value` e `norm` ricalcolato (`normalize` di `shared/aggregate.js`);
  - `stale` → copia con `stale: true`, `ageMinutes: 45`.
  Restituire sempre **copie**: la scena non deve poter alterare lo stato del simulatore.
- Test: stessi valori del simulatore del server a parità di ora e di `random`; ritocchi applicati; `norm` ricalcolato; velocità ×60 fa avanzare i dati di un'ora in un minuto.

### 5.3 Compilazione della scena (`kit/compile.js`)

- `acorn.parse(src, { ecmaVersion: 'latest', sourceType: 'module', locations: true })`.
  Errore → `{ ok: false, error: { line, column, message } }` (poi tradotto da `errors.js`).
- **Guardia dei cicli**: per ogni `for`, `while`, `do…while` inserire all'inizio del corpo `if (__guard()) break;` (se il corpo non è un blocco, avvolgerlo in `{ }`). Inserimenti **senza andare a capo**, così i numeri di riga restano quelli dello studente. `__guard` conta le iterazioni dall'inizio del fotogramma e lancia `Error('ciclo infinito')` oltre 1 000 000 o oltre 500 ms.
- Rifiutare `import` (le scene sono un file solo: messaggio "le scene non possono importare altri file") ed `eval`/`Function`.
- Modulo: `URL.createObjectURL(new Blob([codice], { type: 'text/javascript' }))` → `import(url)` → `URL.revokeObjectURL`. Prima del codice si aggiunge, sulla **stessa riga 1**, il prologo `const __guard = globalThis.__kitGuard;` (niente a capo).
- Riga degli errori d'esecuzione: dallo `stack` cercare l'URL `blob:` e leggere `:riga:colonna`. Test con stack di Chrome, Firefox e Safari (formati diversi).

### 5.4 Esecuzione (`kit/stage.js`)

> **Guardia dei cicli, come è fatta davvero.** `compile.js` mette `__guard();` come prima
> istruzione dentro ogni `for`/`while`/`do`, senza andare a capo (i numeri di riga restano
> quelli dello studente). La guardia conta il **tempo**, non i giri: `createGuard()` in
> `stage.js` guarda l'orologio ogni 4096 giri e lancia se il fotogramma dura più di 2 s
> (`TURN_LIMIT_MS`). Contare i giri non va bene: una scena che tocca ogni pixel ne fa
> 458 752 ed è lecita, solo fitta.

- Una istanza p5 (`new p5(sketch, contenitore)`), tela 512×896 (o 2304×896 in panorama, mostrata con le finestre), `pixelDensity(1)`, `frameRate(60)`.
- Come il motore dell'opera: `ctx = makeContext({ p, layout: resolveLayout({}), space, params: resolveParams(scene.params, valori) })`; `ctx.time` in secondi dall'avvio della scena; `scene.setup?.(p, ctx)`; a ogni fotogramma `scene.draw(p, ctx, data)`.
- Ogni chiamata della scena in `try/catch`: all'errore si **ferma** la scena (non si passa ad altro come sull'opera), si mostra l'errore e la riga, la tela resta sull'ultimo fotogramma. Nuova modifica → si riparte.
- Rieseguire dopo **600 ms** senza digitazione. Se il nuovo codice non compila, resta in esecuzione l'ultima versione buona con l'errore in evidenza.
- Un solo p5 alla volta: alla ripartenza `remove()` dell'istanza precedente.
- Test con jsdom e finto p5: errore in `setup` e in `draw` → fermo con riga; ripartenza; parametri cambiati senza ripartire.

### 5.5 Registrazione di dati e variabili (`kit/probe.js`)

- `data` per la scena = involucro di 5.2 che, durante `draw`, registra ogni `get(metric)` con la riga di chiamata (dallo stack, come in 5.3). Risultato per fotogramma: `{ metric → { line, value, norm } }`.
- `globalThis.osserva = (nome, valore) => …`: registra `{ nome, valore, line }`. Valori ammessi: numeri, stringhe, booleani, colori p5 (mostrati come campione); altro → `String(valore)` accorciato.
- Aggiornamento della sezione Dati al massimo 10 volte al secondo (non a ogni fotogramma).
- **Catena**: per ogni variabile osservata, la grandezza letta più vicina **sopra** nella stessa funzione (riga minore più alta) è proposta come sorgente: `PM10 42 µg/m³ → norm 0,42 → riga 18 → diametro = 126`. È un'indicazione, non un'analisi del flusso: dirlo nella guida.
- Test: letture e righe registrate; `osserva` con tipi diversi; catena costruita.

### 5.6 Errori in italiano (`kit/errors.js`)

Tabella di traduzione per i messaggi più comuni (Chrome, Firefox, Safari), per esempio:

| Messaggio originale (forme diverse) | In italiano |
|---|---|
| `X is not defined` / `X is not defined` / `Can't find variable: X` | "`X` non esiste." + suggerimento |
| `p.X is not a function` | "p5 non ha una funzione `X`." + suggerimento |
| `Cannot read properties of null (reading 'norm')` | "Il dato non c'è (è `null`): controlla con `if (dato)` prima di usarlo." |
| `Unexpected token` / `missing ) after argument list` | "Qui c'è un simbolo che non torna: controlla parentesi e virgole." |
| `Unexpected end of input` | "Manca una parentesi `}` o `)` di chiusura." |
| `Assignment to constant variable` | "Hai cambiato una `const`: usa `let` se deve cambiare." |
| `ciclo infinito` (guardia) | "Un ciclo non finisce mai: controlla la condizione di `for`/`while`." |

- **Suggerimenti**: distanza di Levenshtein ≤ 2 tra il nome sbagliato e i nomi noti: funzioni dell'istanza p5 (dalle chiavi di `p5.prototype`), `ctx.*`, `data.get`, le chiavi delle grandezze. "`fil` non esiste: forse volevi `fill`?". Nomi delle grandezze sbagliati in `data.get('pm25')` → "La grandezza `pm25` non esiste: forse `pm2_5`?" (questo non è un errore JS: `get` restituisce `null`; lo segnala `check.js`).
- Messaggio sconosciuto → testo originale con "Errore:" davanti e la riga.

### 5.7 Controlli di formato e "Controlla la scena" (`kit/check.js`)

Controlli statici sul modulo caricato (avvisi gialli, non bloccano l'esecuzione):

- manca `name` (stringa) o `draw` (funzione);
- `space` diverso da `strip`, `panorama` o assente;
- parametro senza `default`, o non accettato da `normalizeParams` di `shared/params.js` (riusare la stessa funzione: niente regole duplicate);
- grandezza in `metrics` o in `data.get()` che non è in `metrics.json`;
- uso di `frameCount` o `millis()` per il tempo → "usa `ctx.time`";
- `createCanvas` nella scena → "la tela la crea l'opera: non serve `createCanvas`".

**Controlla la scena** (pulsante):

1. 30 s di dati simulati a velocità ×60 con la scena in esecuzione reale (5 s reali), misurando i fotogrammi al secondo;
2. ritocchi automatici: ogni grandezza usata provata con dato mancante e con dato vecchio (1 s ciascuno);
3. esito: **"Pronta da inviare"** oppure l'elenco delle cose da correggere (errori, fps medi sotto 30, avvisi di formato). Con l'esito, le istruzioni per inviare il file all'autore: testo fisso nella pagina, senza indirizzi e-mail (il canale lo comunica l'autore in aula).

**Le rotture viste mentre girava contano.** `verdict()` prende anche `runtime`: ogni volta che
la scena si ferma durante una prova, si annota *in quale prova* ("senza il dato PM10") con la
riga, si fa ripartire la scena e si continua. Senza questo, una scena che si rompe appena un
sensore sparisce — il caso più probabile sull'opera — riceveva "Pronta da inviare".

### 5.8 Interfaccia (`kit/app.js`, `editor.js`, `panels/*`)

- Preact+htm come il pannello (`#preact` nell'import map). Stessi colori e controlli di `panel/style.css` (variabili `:root` copiate in `kit/style.css`, non importate dal pannello: il kit è un sito separato).
- **PC (≥ 900 px)**: editor a sinistra (metà larghezza); a destra in alto la vista (piatta, e in 6b la 3D con un selettore), sotto parametri, tempo e Dati.
- **Telefono/tablet stretto**: schede in basso **Codice · Vista · Dati**, tutte montate e nascoste con `hidden` (lezione del pannello: non smontarle).
- **Editor**: Apri (input file `.js`), Nuova dal modello, menu Esempi, Salva (scarica `<nome-scena>.js`, nome dal campo `name` ripulito), salvataggio automatico in `localStorage` ogni 2 s con `try/catch` (navigazione privata), "ripristina il lavoro precedente?" all'apertura.
- **Sezione Dati**: una riga per grandezza (chiave, nome, unità, min–max, valore, barra di `norm`, `stale`/`ageMinutes`/`trend`, grafico delle ultime 24 h), cursore "imposta a mano", interruttori "dato vecchio" e "dato mancante", pulsante "copia nel codice" (inserisce `const pm10 = data.get('pm10');` alla posizione del cursore). Le grandezze usate dalla scena in alto ed evidenziate, con "riga 18"; sotto, le variabili osservate.
- **Parametri**: generati dalla dichiarazione `params` (tipi `number`, `color`, `boolean`, `choice`, `text`), stessi componenti del pannello.
- **Tela piatta**: in `strip` le 4 colonne con il numero della faccia; in `panorama` tutto lo spazio rimpicciolito con le 4 finestre evidenziate e, sotto, le 4 facce come le vede l'opera. Ingrandimento a misura dello spazio disponibile.

### 5.9 Build e `/kit/` sul server

- `server/tools/kit-build.js` (`npm run kit:build`): svuota e ricrea `kit/dist/` secondo la struttura del §3; da `config/metrics.json` scrive `lib/metrics.json` con i soli campi pubblici; copia le scene elencate in `config/kit.json` → `scenes` (se il file manca: nessuna). Riscrive l'import map di `index.html` sui percorsi di `vendor/`.
- Server di sviluppo: `/kit/` serve `kit/dist/` (se manca: messaggio "lancia npm run kit:build"). Con `?server` il kit prende i dati dal server (`/ws` senza ruolo, snapshot + `reading`) al posto del simulatore nel browser. Solo con `npm run dev`: in produzione la rotta non esiste.
- Test della build: file attesi presenti; nessun file di `config/` tranne `lib/metrics.json` ridotto; nessuna stringa `http://`/`https://` verso CDN in `.html`/`.js`; nessuna occorrenza di `widata`, `admin`, indirizzi `192.168.`; i moduli condivisi sono **identici** byte per byte agli originali.

### 5.10 Prove a mano di fine 6a

- `npm run kit:build`, poi servire `kit/dist/` con un server statico qualsiasi e aprire nel browser (Chrome, Safari, Firefox; e un telefono).
- Partire dal modello, cambiare un colore, legare la dimensione a `pm10`, osservare la variabile, muovere il cursore del dato: tela e variabile cambiano insieme.
- Errore voluto (`fil(255)`), ciclo infinito voluto (`while(true){}`): la pagina resta viva, l'errore è in italiano con la riga.
- Scena fitta ma lecita (due cicli annidati su 512×896 = 458 752 giri): **non** deve essere scambiata per un ciclo infinito.
- Vista 3D: la scena si vede sulle quattro facce, le viste rapide cambiano punto di vista, dall'alto si vede la X delle tavole; in `panorama` i quattro ritagli mostrano quello che finisce su ogni faccia.
- Scena che legge un dato senza riparo (`data.get('pm10').norm`): "Controlla la scena" **non** deve dire "Pronta da inviare".
- Controlla la scena, Salva, riaprire il file salvato.
- Copiare il file in `scenes/` con `npm run dev` acceso: la scena compare nel pannello e gira come nel kit.

## 6. Parte 6b — passi

### 6.1 Vista 3D (`kit/panels/view3d.js`) — **fatta nel 6a** (28 ottobre 2026)

> Com'è venuta: `facePlacement()`, `facePanels()` e `quickViews()` sono funzioni pure
> (test in `test/kit/view3d.test.js`); three.js si carica solo quando serve, con `import()`.
> Ogni faccia è fatta dei **quattro pannelli veri** presi da `panels()` di `shared/layout.js`,
> quindi segue `smallPanel` e mostra le giunzioni. La texture è la striscia composta da
> `kit/preview.js`, la stessa che alimenta i quattro ritagli della tela piatta: una
> composizione sola per fotogramma, al massimo 30 al secondo, ferma quando la scheda Vista
> non si vede. Nella scheda Vista c'è l'interruttore **Sulla scultura · Tela piatta**.

- three.js, scena con sfondo scuro, una luce ambiente e una direzionale debole; le facce LED **non** sono illuminate: `MeshBasicMaterial` (emettono luce).
- Geometria (mm → unità three 1:1000), dalla documentazione tecnica Artifact SRL (rev. 09, 15/06/2026, tavole 2, 5, 6, 7, 9; vedi il riquadro sotto):
  - basamento cilindrico Ø 3000 × 750, rivestimento nero;
  - 4 colonne a X, una faccia LED all'estremità di ogni braccio, rivolta verso l'esterno lungo la diagonale (angoli `layout.faceAngles`: 45, 135, 225, 315);
  - faccia LED 500 × 3500 (dal basso o dall'alto: tre pannelli 1000×500 e uno 500×500), che parte dal piano del basamento (750 da terra) e arriva a 4250;
  - **inclinazione**: la faccia si apre verso l'alto (in cima è più lontana dal centro che alla base), così guarda leggermente in basso, verso chi passa. Dalle sezioni circa **4° (tra 3° e 5°)**;
  - **distanza dal centro** del centro della faccia, alla base: circa **750 mm**; in cima circa 250 mm in più per effetto dell'inclinazione;
  - il corpo delle colonne (rivestimento composito bianco con forme organiche) va reso come volume semplice chiaro dietro le facce: serve a capire cosa si vede da dove, non a riprodurre la forma.

  Tenere i valori in costanti in cima al file (`FACE_TILT_DEG = 4`, `FACE_BASE_DIST_MM = 750`, `BASE_D_MM = 3000`, `BASE_H_MM = 750`, `FACE_W_MM = 500`, `FACE_H_MM = 3500`) con il commento "misure ricavate dalle tavole, da verificare in sito".

  > **Misure dalle tavole Artifact (non riportare la documentazione nel kit pubblico: è coperta da copyright).**
  > - 16 pannelli INFiLED P3,91: 12 × 1000×500 (128×256 px, 4000 nit) e 4 × 500×500 (128×128 px, 3000 nit). Per colonna 3 + 1 = 128 × 896 px; totale 458 752 px: coincide con la striscia 512×896.
  > - Controller NovaStar VX400, una linea dati per colonna (ETH 1–4).
  > - Numerazione delle colonne in pianta (tavole 3–4): 01 in basso a sinistra, 02 in basso a destra, 03 in alto a destra, 04 in alto a sinistra. Le tavole non indicano il nord.
  > - **Incongruenza da chiarire in sito**: nelle tavole 5, 6 e 7 il pannello 500×500 è **in cima** alla colonna; nello schema dei collegamenti (tavola 9) è disegnato **in basso** e il flusso dati è "superiore → centrale → inferiore → 500×500". Il software lo gestisce già con `smallPanel` in `config/layout.json` (`"top"` per ora); la vista 3D deve leggere lo stesso valore. Va verificato col pattern `grid` (vedi collaudo).
- Texture: `CanvasTexture` dalla striscia 512×896 della scena (per `panorama`, la striscia composta con `sourceCopies` di `shared/layout.js`, come fa l'opera). Faccia *i* → coordinate UV della colonna *i* (`u ∈ [i/4, (i+1)/4]`). `texture.needsUpdate = true` a ogni fotogramma; `colorSpace = SRGBColorSpace`.
- `OrbitControls` (mouse e dito), limiti di zoom e di inclinazione per non andare sotto il pavimento. Viste rapide: "tra due bracci", "lungo una diagonale", "dall'alto".
- Rinuncia graziosa: senza WebGL, messaggio e solo tela piatta.
- Prestazioni: la vista 3D si disegna al massimo a 30 fps e si ferma quando la scheda non è visibile.

### 6.2 Materiale didattico

- `scenes/_modello.js`: scena minima commentata **riga per riga** (struttura, `setup`, `draw`, `ctx.column`, un dato con `norm`, un parametro, `osserva()`, cosa fare se il dato manca). Il prefisso `_` la tiene fuori dall'opera.
- `kit/esempi/`: otto esempi graduali, ognuno con un solo concetto nuovo, commenti in italiano e `osserva()` sulle variabili chiave:
  1. `01-respiro.js` — colore che respira con `ctx.time`;
  2. `02-quattro-facce.js` — una forma per faccia con `ctx.column(i)`;
  3. `03-movimento.js` — qualcosa che si muove (posizione dal tempo);
  4. `04-giro.js` — `panorama`, `ctx.wrapX`, `ctx.wrap`: una forma che passa da una faccia all'altra;
  5. `05-un-dato.js` — un dato guida la forma (`norm`, `map()`, `lerpColor`);
  6. `06-dato-mancante.js` — dati vecchi e mancanti;
  7. `07-parametri.js` — parametri regolabili dal pannello;
  8. `08-storico.js` — `history` e `trend`.
- Tutti gli esempi e il modello passano dai test generici delle scene (`test/scenes.test.js` va esteso a `kit/esempi/` e a `scenes/_modello.js`).

### 6.3 Guida delle scene (`docs/scene-guide.md`, anche `kit/guida.html`)

Indice: cos'è una scena; i due spazi `strip` e `panorama` (con disegni); i dati (`value`, `norm`, `stale`, `ageMinutes`, `trend`, `history`) e le **relazioni tipiche** dato → dimensione, colore (`lerpColor`), velocità, trasparenza, quantità; cambiamenti lenti senza scatti (inseguire il valore con `lerp`); dati vecchi e mancanti; consigli per i LED (fondo nero, colori saturi, spessori minimi 3–4 px, al massimo 2 facce visibili insieme, in WEBGL l'origine è al centro, non modificare gli oggetti restituiti da `data.get()`); `ctx.time` invece di `frameCount`; `osserva()` e cosa vuol dire la catena nella sezione Dati; come inviare la scena all'autore. Le quattro scene dell'opera (Gravità, Sedimenti, Cosa sentiamo, Correnti) citate come esempi avanzati, con le righe chiave spiegate.

`kit/guida.html` è generata dalla build dal markdown (convertitore minimo scritto a mano per titoli, paragrafi, elenchi, codice, link: niente dipendenze).

### 6.4 Collaudo (`docs/collaudo.md`)

Lista di prove sulla scultura con esito da spuntare: ordine delle colonne (pattern `columns`) confrontato con la numerazione 01–04 delle tavole Artifact, pannello piccolo in cima o in fondo (pattern `grid`: le tavole si contraddicono, vedi §6.1) e altezza, inclinazione reale delle facce e distanza dal centro (per correggere la vista 3D del kit), uniformità tra pannelli da 4000 e 3000 nit, luminosità e blackout dal VX400, ingresso HDMI, riaccensione dopo blackout, riavvio a freddo togliendo la corrente, fluidità di ogni scena sul Mac mini (fps nel pannello), dati WiData sensati rispetto a `min`/`max` di `metrics.json`.

### 6.5 Pubblicazione (`npm run kit:publish`) — **fatta** (28 ottobre 2026)

> Sito pubblico: **https://mantaraffu.github.io/scultura-led-kit/**
> (repository `mantaraffu/scultura-led-kit`, GitHub Pages dal ramo `main`, cartella radice).
> Il clone locale sta accanto al progetto: `../scultura-led-kit`.
> `--conferma` salta la domanda, e si usa **solo** quando l'autore ha già detto sì.
> Lo script scrive anche `.nojekyll`: senza, Pages passa il sito a Jekyll.
> `config/kit.json` → `scenes`: le sei scene dell'opera (Gravità, Sedimenti, Cosa
> sentiamo, Correnti, Barre dei sensori, Orbita). La build ne copia il codice in
> `scene/` e ne scrive l'elenco in `scene/elenco.json` **caricando le scene**, non con
> un regex (`metrics` può essere calcolato). Nel kit il pulsante "Scene dell'opera" le
> apre nell'editor.
> Licenza del repository pubblico: **MIT** (`LICENSE`, conservato dal publish). Le
> librerie incluse restano dei loro autori: la build scrive `vendor/LICENZE.md` con
> versione e licenza prese da `node_modules`. **p5.js è LGPL-2.1**, inclusa senza
> modifiche: non si può coprire con la licenza del kit.

- `config/kit.json`: `{ "publishClone": "../scultura-led-kit", "scenes": ["gravita.js", …] }`.
- Lo script: controlla che il clone esista e sia pulito, lancia la build, copia `kit/dist/` nel clone (cancellando i file vecchi tranne `.git`, `CNAME`, `README.md`), mostra `git status` del clone, **chiede conferma** ("Pubblico? s/N"), poi commit e push. Mai push senza conferma, mai `--force`.
- Il repository pubblico `scultura-led-kit` con GitHub Pages sul ramo `main`, cartella radice. Si crea una volta a mano (`gh repo create scultura-led-kit --public`), con conferma dell'autore.

## 7. Test (riassunto)

- `test/kit/sim.test.js`, `compile.test.js`, `errors.test.js`, `check.test.js`, `probe.test.js`: funzioni pure, `node:test`.
- `test/kit-ui/*.test.js`: jsdom come `test/panel-ui/` (con lo stesso spessore per `requestAnimationFrame`), finto p5 esteso.
- `test/kit/build.test.js`: build in una cartella temporanea e controlli del §5.9.
- `test/scenes.test.js` esteso a esempi e modello.
- Comando: `npm test` (mai `node --test <cartella>`: su questo Node fallisce, usare il glob predefinito).

## 8. Errori già incontrati nel pannello (da non ripetere)

- In Preact, un oggetto creato nel corpo del componente (`createApi()`) si ricrea a ogni rendering: usare `useState(() => …)` o `useRef`.
- Stato letto in callback ritardate: usare aggiornamenti funzionali (`setX((x) => …)`) o `ref`.
- Schede smontate perdono lo stato: tenerle montate e nascoste.
- Aree sicure dell'iPhone: `env(safe-area-inset-*)` per barre in basso e messaggi.
- jsdom non ha `requestAnimationFrame`: spessore nei test.
- Le schermate di prova del browser vanno in `.playwright-mcp/` (esclusa da git).

## 9. Fuori da questo lavoro

Caricamento delle scene dal pannello, area "bozze", editor visuale senza codice, dati reali nel kit, account degli studenti.
