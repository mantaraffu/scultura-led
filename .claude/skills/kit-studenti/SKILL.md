---
name: kit-studenti
description: Usare quando si lavora al kit online delle scene per gli studenti della scultura LED (cartella kit/, npm run kit:build/kit:publish, osserva(), esempi in kit/esempi, scenes/_modello.js, docs/scene-guide.md, docs/collaudo.md). Regole, fonti, ordine dei lavori e controlli prima di dire "fatto".
---

# Kit delle scene per gli studenti

## Fonti, in ordine di autorità

1. `docs/superpowers/specs/2026-10-25-kit-scene-design.md` — cosa deve fare il kit (vince in caso di conflitto).
2. `docs/kit/istruzioni-kit.md` — come costruirlo: struttura dei file, passi 6a e 6b, test, errori già fatti.
3. Il codice dell'opera: `renderer/context.js`, `renderer/data.js`, `shared/*.js`, `server/sources/simulator.js`, `panel/` (stile e componenti), `scenes/*.js` (scene vere).

Leggi 1 e 2 prima di toccare codice. Se esiste il piano (`docs/superpowers/plans/…-06a-…md` / `06b`), segui il piano.

## Regole che non si discutono

- **Stesso motore dell'opera**: il kit importa i moduli condivisi così come sono. Mai copiarli e modificarli. Se un modulo condiviso cambia, i test dell'opera devono restare verdi.
- **Niente CDN**: tutte le librerie dentro il sito costruito, versioni esatte in `package.json` (senza `^`).
- **Niente segreti nel kit**: mai `config/` (solo i campi pubblici di `metrics.json`), mai `data/`, `logs/`, credenziali, indirizzi IP. Non leggere, stampare o creare `config/widata.json`. Non creare né lasciare `config/admin.json`.
- **Il kit non si blocca**: guardia dei cicli inserita con acorn senza cambiare i numeri di riga; errori della scena presi e mostrati, mai propagati. La guardia conta il **tempo** (2 s per fotogramma), non i giri: una scena che tocca ogni pixel ne fa 458 752 ed è lecita.
- **"Controlla la scena" non assolve una scena rotta**: le rotture viste durante le prove (dato mancante, dato vecchio) entrano nel verdetto con la prova che le ha causate e la riga.
- **`osserva()`** sull'opera è una funzione vuota (`globalThis.osserva ??= () => {}` in `renderer/main.js`).
- **Italiano semplice** in ogni testo visibile: lo leggono studenti che programmano poco. Errori = cosa è successo + cosa fare + riga.
- **Sicurezza durante lo sviluppo**: non lanciare `npm start` (contatta WiData e accende la supervisione). Usare `npm run dev`. Nessun VX400 reale, nessun Chrome/launchctl/sudo/spegnimento nei test.
- **Pubblicazione**: `npm run kit:publish` e la creazione del repo pubblico chiedono sempre conferma all'autore. Mai `--force`.

## Ordine dei lavori

6a (fatto): `osserva()` sull'opera → dati simulati (`sim.js`) → compilazione (`compile.js`) → esecuzione (`stage.js`) → registrazione (`probe.js`) → errori in italiano (`errors.js`) → controlli (`check.js`) → interfaccia → build e `/kit/` → prove a mano → anteprima condivisa (`preview.js`) e vista 3D (`panels/view3d.js`).
6b: modello e 8 esempi → guida → collaudo → pubblicazione.

Quello che la vista mostra passa tutto da `kit/preview.js`: una sola striscia 512×896
composta con `sourceCopies` di `shared/layout.js`, al massimo 30 volte al secondo. Chi
deve disegnare (ritagli delle facce, vista 3D) si iscrive lì; non si compone due volte.

Lavorare su un ramo (`kit-6a`, `kit-6b`), non su `main`. Una cosa alla volta, test prima del codice.

## Come scrivere una scena di esempio

- Un solo concetto nuovo per esempio; commenti in italiano sopra ogni blocco, non su ogni riga (tranne `_modello.js`, commentato riga per riga).
- `export default { name, author, space, metrics, params, setup, draw }`; `params` con `type`, `label`, `default`.
- Tempo da `ctx.time`, mai `frameCount`/`millis()`. Niente `createCanvas`.
- Gestire sempre `data.get()` che restituisce `null` e `stale: true`.
- `osserva('nome', valore)` sulle variabili che legano dato e forma.
- Fondo nero, colori saturi, spessori ≥ 3 px.
- Deve passare `test/scenes.test.js` (finto p5: le funzioni p5 che restituiscono valori, come `random`, `noise`, `color`, `textWidth`, lì restituiscono `undefined`; usare `Math.random` o gestire `undefined`).

## Prima di dire "fatto"

1. `npm test` verde (tutto, non solo i test del kit). Mai `node --test <cartella>`.
2. `npm run kit:build` e controllo che `kit/dist/` non contenga file proibiti (il test della build lo verifica).
3. Prova nel browser: kit servito da `kit/dist/`, modello modificato, dato mosso a mano, errore voluto, ciclo infinito voluto, "Controlla la scena", Salva. Schermate in `.playwright-mcp/`.
4. Larghezza da telefono (390 px): schede Codice · Vista · Dati, nessuno scorrimento orizzontale.
5. Riferire all'autore cosa è stato provato e cosa no, con gli esiti veri.

## Commit

Messaggi in italiano, brevi, che dicono cosa cambia per chi usa il kit. Ultima riga:
`Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
