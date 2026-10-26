# Avvio e collaudo — scultura-led (registro piano 5b, 2026-10-26)

Registro operativo lasciato alla fine del piano 5b: come avviare la macchina di sviluppo,
password in uso, prove e pulizia. Riferimenti: commit `e411428`, `bf637bb`, `becdf9a`.

## Password del pannello (di collaudo)

Per scelta lasciata in fondo al collaudo, il pannello di sviluppo usa la password
**di collaudo**:

```
password-di-prova-2026
```

`config/admin.json` ne conserva la hash (scrypt). Per cambiarla (lo strumento legge **due
righe** dallo stdin: password e conferma):

```bash
printf 'NUOVA-PASSWORD\nNUOVA-PASSWORD\n' | npm run password
```

Verifica subito dopo accedendo al pannello: `http://127.0.0.1:8099/panel/`.

## Avvio ambiente di sviluppo

Tre invii (dalla cartella del progetto), in finestre separate o Servizi equivalenti:

```bash
# 1) finto VX400 (il pannello e lo schermo lo vedono connesso, modello 1162)
npm run vx400:fake

# 2) server di sviluppo con supervisore (Chrome dedicato, CDP su 9223), porta 8099
npm run dev:soak

# 3) uso: pannello
open http://127.0.0.1:8099/panel/
```

Note:

- `npm run dev:soak` imposta già le variabili ambientali (`SCULTURA_SOURCES=sources.dev.json`,
  `SCULTURA_VX400=vx400.dev.json`, `SCULTURA_SUPERVISOR=supervisor.soak.json`,
  `SCULTURA_DATA=data/dev`, `SCULTURA_LOGS=logs/dev`, `PORT=8099`). I log vanno in `logs/dev/`.
- `supervisor.soak.json`: Chrome dedicato senza kiosk, porta di debug 9223; riavvio notturno interno
  alle 04:00. **Fermare il server chiude anche Chrome** (una finestra che fa parte della banda non si
  osserva mentre il server è giù).
- Il token nella pagina `/renderer/?token=…` cambia a ogni riavvio del server: comportamento atteso.
- Il pannello riceve lo stato in diretta con un push ogni secondo (WebSocket `/ws?role=panel`).
- Da non fare in sviluppo: `npm start` (riparte con le config reali) e non leggere `config/widata.json`.

## Prove

Test automatici (433/433 verdi):

```bash
env PWD="$(pwd)" npm test
```

(Il `PWD` esplicito aggira un fastidio di `test/ops.test.js` se la shell passa un percorso con
maiuscole/minuscole particolari.)

Collaudo del pannello nel browser vero (`logs/dev/prova-tutto.mjs`, punto 6 di piano 5b):

- Prerequisiti: `dev:soak` e finto VX400 in esecuzione (porta 8099).
- Comando: `node logs/dev/prova-tutto.mjs`
- Cosa fa, da solo: apre **un Chrome a testa** (headless, CDP su **9333**, profilo
  `logs/dev/prova-chrome`); fase A = accesso sbagliato poi giusto, quattro schede, spegni/riaccendi,
  luminosità, scelta scena, playlist con due voci e Salva, prova dei parametri salvata, riordino,
  Orari con calendario, Stato con pattern; fase B = **ferma il server** e attende l'avviso
  «Collegamento al server perso»; fase C = riavvia il server, attende che l'avviso sparisca e
  completa con l'**uscita** (Stato → Esci).
- Output in `logs/dev/prova/`: `risultati.json` (elenco passi + `esito`), `avvisi.log`,
  `pids.json` (pid del Chrome di prova) e le 11 schermate `01-…-11.png`.
- Ripetibile: azzera i cookie di sessione e riconnette da solo.
- Dopo il collaudo: la prova salva una playlist a due voci in `data/dev/playlist.json` —
  **rimuoverla** per riportare lo sviluppo all'originale (`rm data/dev/playlist.json`; senza file la
  playlist gira in ordine alfabetico). La password invece resta quella di collaudo, per scelta.

Limitatore degli accessi: 5 tentativi sbagliati chiudono il pannello per 5 minuti; il conteggio vive
**in memoria nel processo del server** — un riavvio lo azzera.

## Esito del collaudo 2026-10-26

- **32 passi, 0 errori, 11 schermate** — dettagli in `logs/dev/prova/risultati.json`.
- Coperti: password sbagliata/giusta, spegni con conferma e blackout del VX400 finto, riaccendi,
  luminosità manuale 60% e ritorno agli orari, scelta scena dal menù, playlist con due voci,
  prova dei parametri (`pulse` 0.37) conservata con «Salva nella playlist», riordino con le frecce,
  Orari (alba 06:49, tramonto 17:31), calendario (in dev c'è solo «Normale», quindi il cambio di
  programma del giorno è saltato per mancanza di alternative), Stato (7 sezioni, eventi filtrabili,
  pattern `columns`), banner «Collegamento al server perso» al riavvio, uscita.
- Dal collaudo è nata una correzione reale, già registrata (`becdf9a`): il pannello nel browser vero
  chiedeva lo stato dell'accesso senza fine (API di default ricreata a ogni render); in jsdom non
  si vedeva perché i test passano sempre un'api esplicita. Test di regressione incluso.

## Da completare

- Riordino della playlist col trascinamento (per ora frecce Sposta su / Sposta giù).
- Avvisi persistenti.
- Kit completo (editor, 3D, materiale didattico).
- Parametri estesi delle scene e catalogo dal renderer.
