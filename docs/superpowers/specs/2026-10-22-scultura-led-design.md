# Scultura LED C.O.M. — design dell'app di gestione

Data: 2026-10-22 · Stato: design approvato, in attesa di revisione della spec

## 1. Obiettivo

Un'app che gira 24/7 sul Mac mini nel rack della scultura LED (Progetto PNRR C.O.M. City Open Museum, Accademia "Mario Sironi" di Sassari) e che:

1. trasforma i dati dei sensori urbani in visual generativi sulle 4 colonne LED;
2. fa ruotare automaticamente una playlist di scene;
3. gestisce orari e luminosità comandando il controller NovaStar VX400;
4. si riprende da sola da crash, blocchi e mancanza di corrente;
5. si controlla da un pannello web.

Fuori dalla prima versione: playlist di video/immagini (digital signage), caricamento di scene dal pannello (le scene le carica l'amministratore copiando i file), notifiche email/Telegram, adattatore MQTT.

## 2. Hardware di riferimento

| Elemento | Valore |
|---|---|
| Colonne | 4, ognuna 500×3500 mm |
| Pannelli per colonna | 3 × INFiLED 1000×500 (128×256 px) + 1 × 500×500 (128×128 px) |
| Risoluzione per colonna | 128×896 px |
| Totale | 512×896 px = 458.752 px |
| Controller | NovaStar VX400 (confermato, non Pro), ingresso HDMI, 4 uscite Ethernet (1 per colonna) |
| Computer | Mac mini (richiesto al FAT del 30/06/2026), uscita HDMI verso il VX400 |
| Rete | Rete cablata o Wi-Fi del Comune/Accademia |

**Geometria (render e tavole 2, 3, 5, 6, 7).** In pianta le 4 colonne formano una X, con i bracci sulle diagonali, unite al centro da un corpo organico con aperture. Ogni colonna LED è la faccia esterna in testa a un braccio: le 4 facce guardano in 4 direzioni a 90° l'una dall'altra, sono larghe 500 mm e distano circa 2 m l'una dall'altra lungo una circonferenza di circa 9 m. Da qualunque punto se ne vedono al massimo 2 (tra due bracci), oppure 1 di fronte (lungo una diagonale). Le staffe inclinano le facce con la cima più in fuori della base, quindi guardano leggermente verso il basso; l'inclinazione non cambia la mappatura dei pixel. Il pannello 500×500 è con ogni probabilità **in alto**, sotto il taglio obliquo della cima (tavole 6 e 7; la tavola 9 è uno schema).

**Prova in laboratorio (foto di Artifact).** La catena sorgente esterna → HDMI → controller → 4 colonne è già funzionante e la mappatura NovaLCT esiste. In ambiente illuminato il nero dei pannelli spenti appare grigio-viola: le scene devono reggersi su forme chiare e sature su fondo nero, senza informazione affidata ai toni scuri.

## 3. Architettura

```
[adattatori dati] → [server Node.js] ──WebSocket──▶ [renderer in Chrome kiosk] ──HDMI──▶ [VX400] ──Ethernet──▶ [4 colonne]
                        │   ▲                                   │
                        │   └──── heartbeat (fps, scena, miniatura) ┘
                        ├── TCP 5200 ──▶ VX400 (luminosità, blackout, ping)
                        └── HTTP :8080 ──▶ pannello di controllo
```

Due processi sul Mac mini:

- **Server Node.js** (avviato da launchd con KeepAlive): adattatori dati, archivio dati, scheduler (playlist + orari), driver VX400, supervisore di Chrome, pannello web, log.
- **Renderer** (pagina web in Chrome kiosk, lanciato e sorvegliato dal server): motore delle scene p5.js, transizioni, mappatura sul frame HDMI.

Unità e responsabilità:

| Modulo | Fa | Dipende da |
|---|---|---|
| `server/sources/*` | Un adattatore per fonte; produce letture nel formato unico | `sources.json` |
| `server/store` | Ultimo valore + storico 24 h, normalizzazione, flag stale; persistenza SQLite | `metrics.json`, `shared/aggregate.js` |
| `shared/aggregate.js` | Media, normalizzazione, stale e trend: funzioni pure usate da server e renderer | — |
| `server/scheduler` | Playlist, fasce orarie, alba/tramonto per Sassari | `playlist.json`, `schedule.json` |
| `server/vx400` | Costruzione frame, checksum, invio/ack, ping, riconnessione | TCP |
| `server/supervisor` | Avvio Chrome, controllo heartbeat, escalation | — |
| `server/panel` | API HTTP + pagina del pannello, autenticazione | tutti i precedenti |
| `renderer/engine` | Ciclo di disegno, caricamento scene, try/catch, fps, transizioni | p5.js |
| `renderer/layout` | Dal canvas logico 512×896 al frame HDMI secondo `layout.json` | `layout.json` |
| `renderer/testpatterns` | Pattern di collaudo | — |
| `scenes/*.js` | Una scena per file | API scene (§6) |

## 4. Frame HDMI e mappatura

- Uscita del Mac mini: 1920×1080 a 60 Hz, nessuno scaling Retina; Chrome con `--force-device-scale-factor=1`.
- Le 4 colonne sono affiancate in alto a sinistra del frame: colonna k nella regione x = 128·k, y = 0, 128×896 px. Il resto del frame è nero.
- Nel VX400 (NovaLCT, configurazione una tantum): porta Ethernet k ← regione della colonna k, scaling disattivato, rapporto 1:1 tra pixel e LED.
- `layout.json` descrive la realtà fisica:
  - `columnOrder`: ordine delle colonne attorno alla scultura (es. orario da nord) → posizione nel canvas continuo;
  - `smallPanel`: `"top"` | `"bottom"`, default `"top"` (da confermare in sito con il pattern Grid);
  - `origin`: offset della regione nel frame HDMI (default 0,0);
  - `faceAngles`: angolo in gradi di ogni faccia attorno alla scultura, default `[45, 135, 225, 315]`;
  - `panoramaWidth`: larghezza in px del mondo a 360° della modalità panorama, default 2304 (circa 18 larghezze di faccia: circonferenza ~9 m / 0,5 m).
- Le scene disegnano in uno dei due spazi descritti al §6; il motore converte sempre il risultato nella striscia 512×896 che va sul frame HDMI.

## 5. Dati

Formato unico di una lettura:

```json
{ "source": "widata", "sensor": "P04-advanced_s800", "metric": "pm10", "value": 23.4,
  "ts": "2026-10-23T08:49:28.000Z", "trend": "stable" }
```

- `sensor` è il nome del punto (`P05`); se un punto ha più dispositivi diventa `<punto>-<modello>` (P04: `P04-advanced_s800`, `P04-base_s2103`). Le grandezze medie della città (`people`, `aqi`) hanno `sensor: "città"`. L'unità non viaggia con la lettura: sta in `metrics.json`, inviato nello `snapshot`.
- **Adattatori v1**: `widata` (sensori reali, vedi sotto), `simulator` (valori plausibili con ciclo giorno/notte e rumore, grandezze definite in `metrics.json`; serve allo sviluppo e come ripiego) e `replay` (rilegge un CSV). MQTT si aggiunge come nuovo file in `server/sources/` senza toccare il resto.
- **`metrics.json`**: per ogni grandezza unità, `min`, `max`, soglie. Il server calcola `norm` in 0..1 (valori fuori scala vengono limitati).
- **Archivio**: ultimo valore per sensore×grandezza + storico 24 h in SQLite, ricaricato all'avvio.
- **Stale**: una fonte senza dati da più di `staleAfterMinutes` (configurabile per fonte, 30 per `widata`) marca le sue letture `stale: true`; avviso nel pannello.

**Fonte WiData** (verificata il 2026-10-23 sul portale Smart City Xplore, gruppo `accademia_arte_ss`; criticità nel report "Sensori WiData: criticità per la scultura LED").

- Rete: 4 punti nel centro di Sassari, sensori Seeed SenseCAP LoRaWAN. P04 Piazza d'Italia (sensore avanzato: temperatura, umidità, CO2, PM10, PM2.5, rumore, pressione, vento); P05 Piazza Castello, P06 Piazza Tola, P07 Piazza Fiume (temperatura, umidità, CO2). Il portale fornisce anche AQI e conteggio persone (`pcount`), di origine da chiarire.
- API REST non documentata (ricostruita dal traffico del portale), base `https://ol4tb4lcrd.execute-api.eu-west-1.amazonaws.com/production`, JSON, orari UTC. Login `POST /oauth/login` → token Bearer di 1 h + refresh token di 30 giorni; l'adattatore rinnova il token con `POST /oauth/token/refresh` (endpoint letto nel codice del portale, da verificare) e rifà il login se il rinnovo fallisce.
- Endpoint usati: `/stations/env` (punti, coordinate, grandezze), `/stations/env/v2/data/current` (media per grandezza + `trend`), `/sensors/group/accademia_arte_ss` (ultimo contatto, segnale), `/sensors/<id>/data/raw/metric/<m>?datetime_start&datetime_end` (letture grezze, `{time[], data[]}`).
- Ritmo reale: un invio ogni 10 min per sensore, con circa 1/3 di letture perse (buchi fino a 40 min). Il valore "attuale" a volte è nullo anche se esiste una lettura grezza recente.
- Quindi l'adattatore interroga ogni 2 min le letture grezze dell'ultima ora per sensore×grandezza (dopo un'interruzione, dall'ultimo giro riuscito meno 10 min, al massimo 24 h), scarta i duplicati per timestamp e passa allo store solo le nuove; `data/current` serve solo per `trend` e `pcount`. All'avvio riempie lo storico delle ultime 24 h.
- Credenziali in `config/widata.json`, escluso da git; da sostituire con un account tecnico o una chiave dedicata appena WiData li fornisce.
- Se l'API non risponde: attesa crescente tra i tentativi, letture marcate stale, avviso nel pannello; le scene continuano sullo storico.

Messaggi WebSocket:

| Direzione | Tipo | Contenuto |
|---|---|---|
| server → renderer | `snapshot` | Stato completo, alla connessione |
| server → renderer | `reading` | Nuove letture |
| server → renderer | `command` | `scene`, `params`, `softBrightness`, `softBlackout`, `testPattern`, `reload` |
| renderer → server | `heartbeat` | Ogni 1 s: fps, scena attiva, errori; ogni 2 s anche una miniatura JPEG del canvas |

## 6. API delle scene

Ogni scena è un modulo ES in `scenes/`:

```js
export default {
  name: "Respiro della città",
  author: "Nome Cognome",
  space: "strip",                 // oppure "panorama"
  metrics: ["pm10", "noise"],
  params: { speed: { min: 0, max: 2, default: 1 } },
  setup(p, ctx) {},
  draw(p, ctx, data) {}
}
```

**Due spazi di disegno**, scelti dalla scena con `space`:

| | `strip` (default) | `panorama` |
|---|---|---|
| Superficie di disegno | 512×896, le 4 facce affiancate | `panoramaWidth`×896 (default 2304×896), il giro completo attorno alla scultura |
| Cosa si vede | Tutto il canvas: ogni pixel è un LED | Solo 4 finestre larghe 128 px, centrate in `faceAngles[i] / 360 · panoramaWidth` |
| Avvolgimento in x | modulo 512 | modulo `panoramaWidth` |
| Adatto a | Pattern astratti, colori, dati per colonna | Forme che "girano" attorno all'opera e ricompaiono sulla faccia successiva dopo il tempo giusto |

Il motore ritaglia le 4 finestre del panorama e le copia nella striscia 512×896; per `strip` la copia è diretta.

- `p`: istanza p5 (modalità instance) già dimensionata secondo lo spazio scelto; è consentita la modalità WEBGL.
- `ctx.width`, `ctx.height`: dimensioni dello spazio.
- `ctx.wrapX(x)`: x modulo `ctx.width`. `ctx.wrap(fn)`: esegue `fn` tre volte con traslazione −`ctx.width`, 0, +`ctx.width`, così le forme che attraversano il bordo compaiono dall'altro lato.
- `ctx.column(i)`: `{ x, y, w, h, angle }` della faccia i (0–3) nello spazio scelto: in `strip` la sua colonna, in `panorama` la sua finestra.
- `ctx.params`, `ctx.time` (secondi dall'avvio della scena), `ctx.brightness` (0–1, informativo).
- `data.get(metric)`: `{ value, norm, unit, stale, ageMinutes, trend, history }` aggregato su tutti i sensori (media); `data.get(metric, sensor)` per un sensore preciso; `data.list()` elenca le grandezze disponibili.
- Robustezza: `setup`/`draw` in try/catch; errore o fps < 30 per 10 s → scena successiva + log. Scena di riserva integrata (`renderer/fallback.js`) senza dipendenze dai dati.
- Transizione: dissolvenza incrociata di 2 s tra due buffer offscreen.
- Ricarica a caldo: un watcher sul server rileva file nuovi o modificati in `scenes/` e manda `reload` al renderer.
- Pagina `/dev`: gira su qualsiasi portatile, con simulatore attivo, selettore scene e slider dei parametri. Mostra:
  - lo spazio di disegno ingrandito (in panorama con le 4 finestre evidenziate);
  - un **modello 3D semplificato della scultura** (three.js: basamento Ø 3000 × 750 mm, 4 bracci a X con facce larghe 500 mm, alte 3500 mm e inclinate) con la striscia 512×896 applicata come texture sulle facce, da ruotare con il mouse, più viste rapide "tra due bracci" e "lungo una diagonale".
- Linee guida per le scene (`docs/scene-guide.md`): fondo nero, forme chiare e sature, spessori minimi di 3–4 px; tenere conto che lo spettatore vede al massimo 2 facce adiacenti alla volta.

## 7. Pannello di controllo, orari e VX400

**Pannello** su `http://<mac-mini>:8080`, un account amministratore con password (hash in `config/admin.json`), sessione via cookie:

- anteprima live (miniatura dell'heartbeat);
- scena attiva: salta, scegli, parametri;
- playlist: ordine, durata, parametri per voce;
- orari: accensione/spegnimento, fasce di luminosità;
- stato: fps, uptime, fonti dati, VX400 (connesso, ultimo ack, segnale HDMI presente), ultimi errori;
- pattern di test (dell'app e del VX400).

**Orari** (`schedule.json`): spegnimento e riaccensione a orari fissi; fasce di luminosità riferite all'orologio o ad alba/tramonto calcolati per Sassari (40,7259 N, 8,5557 E). Esempio: giorno 100%, dal tramonto 40%, dalle 23:00 25%, 01:00–07:00 blackout.

**Driver VX400** — fonte: NovaStar "VX400 V1.0 Control Protocol" del 22/12/2022.

- TCP porta 5200 (configurabile). Scoperta facoltativa via UDP 3800 (`rqProMI:`).
- Frame: richieste `55 aa …`, risposte `aa 55 …`. Checksum = somma dei byte dopo l'intestazione + 0x5555, accodata come `SUM_L SUM_H`.
- Una richiesta alla volta: si invia, si attende l'ack (timeout 2 s), poi la richiesta successiva.

| Funzione | Corpo della richiesta dopo `55 aa`, senza checksum |
|---|---|
| `ping()` — lettura ID | `00 00 fe 00 00 00 00 00 00 00 02 00 00 00 02 00` |
| `setBrightness(b)`, b 0–255 | `00 00 fe ff 01 ff ff ff 01 00 01 00 00 02 01 00 b` |
| `display('normal')` | `00 00 fe 00 00 00 00 00 01 00 04 00 00 13 02 00 03 00` |
| `display('freeze')` | `… 13 02 00 04 00` |
| `display('blackout')` | `… 13 02 00 05 00` |
| `testPattern(t)` | `… 13 02 00 06 t` |
| `loadPreset(n)`, n 0–9 | `00 00 fe 00 00 00 00 00 01 00 00 01 51 13 01 00 n` |
| `inputStatus()` | `00 00 fe 00 00 00 00 00 00 00 01 00 01 13 00 01` |

- Il reset di fabbrica e il salvataggio/cancellazione dei preset non vengono implementati.
- Il controller non permette di leggere luminosità e modalità: il server tiene lo stato desiderato e lo **riapplica per intero** a ogni connessione o riavvio.
- `ping()` ogni 30 s. In caso di errore: riconnessione con attesa crescente (1, 2, 4… fino a 60 s) e ripiego su luminosità/blackout software nel renderer.

**Accesso remoto**: il pannello è raggiungibile in LAN. Da fuori, Tailscale sul Mac mini (solo connessione in uscita), previo ok dell'IT; altrimenti solo in locale.

## 8. Avvio automatico e watchdog

Preparazione di macOS (script `ops/setup-macos.sh` + checklist):

- `pmset autorestart 1`, niente stop/salvaschermo/spegnimento del display;
- login automatico dell'utente `scultura`; notifiche e aggiornamenti automatici disattivati;
- display 1920×1080 senza scaling.

Avvio: LaunchAgent `ops/it.accademiasironi.scultura.plist` → server Node (KeepAlive) → avvio di Chrome kiosk (`--kiosk --force-device-scale-factor=1 --noerrdialogs --disable-session-crashed-bubble`, profilo dedicato) → riallineamento del VX400.

Escalation del watchdog:

| Sintomo | Azione |
|---|---|
| Scena in errore o < 30 fps per 10 s | Scena successiva (renderer) |
| Nessun heartbeat per 10 s | Ricarica della pagina |
| Ancora nessun heartbeat 15 s dopo | Chiusura e riavvio di Chrome |
| 3 riavvii di Chrome in 10 min | Riavvio del Mac (massimo 1 all'ora) |
| VX400 non risponde | Riconnessione con attesa crescente + ripiego software |
| Ingresso HDMI del VX400 senza segnale | Avviso nel pannello |
| API WiData non risponde o login rifiutato | Nuovi tentativi con attesa crescente, letture stale, avviso nel pannello |

- Riavvio preventivo di Chrome ogni notte durante il blackout (04:00).
- Log su file a rotazione (30 giorni) in `logs/`; ultimi 100 eventi visibili nel pannello.

## 9. Test

- **Protocollo VX400**: test unitari che confrontano i frame generati con quelli del documento NovaStar (luminosità 0–100% a passi del 10%, normal/freeze/blackout, preset 1–10, ping).
- **Finto VX400**: server TCP che risponde con gli ack del documento; serve ai test del driver e del watchdog e allo sviluppo senza hardware.
- **Store**: normalizzazione, limiti, stale, storico.
- **Adattatore WiData**: su risposte reali salvate come fixture (2026-10-23): parsing, duplicati, buchi nelle letture, valore attuale nullo, token scaduto, API giù.
- **Scheduler**: fasce orarie, alba/tramonto, passaggio della mezzanotte.
- **Motore**: `wrapX`, `column` in entrambi gli spazi, ritaglio delle finestre del panorama, mappatura di `layout.json`, salto automatico di una scena che lancia eccezioni.
- **Collaudo in sito** (`docs/collaudo.md`): ordine delle colonne, posizione del pannello piccolo, uniformità tra pannelli da 4000 e 3000 nit, blackout e riaccensione, riavvio a freddo togliendo l'alimentazione.

## 10. Stack e struttura

- Node.js LTS, nessun framework pesante: `ws` per WebSocket, `better-sqlite3`, `suncalc` per alba/tramonto, server HTTP minimale.
- Renderer e pannello: HTML + JS moderno senza build step; p5.js (e three.js per l'anteprima `/dev`) serviti in locale, nessuna dipendenza da CDN in opera.
- Test con `node:test`.

```
scultura-led/
  server/        sources/ store/ scheduler/ vx400/ supervisor/ panel/
  renderer/      engine, layout, testpatterns, fallback
  scenes/        una scena per file
  shared/        codice comune a server e renderer (aggregate.js)
  config/        layout.json sources.json metrics.json playlist.json schedule.json widata.json (fuori da git)
  ops/           launchd plist, setup-macos.sh
  docs/          spec, collaudo
  test/
```

## 11. Punti aperti

1. Conferma del pannello 500×500 in alto (foto con il pattern Grid del VX400).
2. Ordine fisico delle colonne, `faceAngles` e orientamento rispetto alla piazza.
3. Configurazione NovaLCT (file RCFG) e video di prova usati da Artifact in laboratorio, con la loro risoluzione.
4. Sensori WiData: permesso di usare l'API, account tecnico o chiave dedicata, limiti di frequenza, origine del conteggio persone, ricezione debole di P07 e del sensore avanzato di P04 (domande nel report).
5. Rete: IP fisso o DHCP riservato per Mac mini e VX400; ok dell'IT per Tailscale.
6. Copia ufficiale del protocollo NovaStar per il modello installato.
