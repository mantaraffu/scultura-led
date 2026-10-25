# Pannello di controllo — design

Data: 2026-10-25. Estende la spec generale `2026-10-22-scultura-led-design.md` (§7 "Pannello di controllo, orari e VX400") e la sostituisce dove sono in conflitto. Si realizza in due piani: **5a** (motore: orari a programmi, stato manuale, parametri delle scene, accesso, API) e **5b** (interfaccia).

## 1. Obiettivo e destinatari

- Un solo account amministratore, usato dall'autore o da una o due persone fidate. Nessun ruolo, nessun account personale.
- Usabile da un utente medio/preparato, da PC e da smartphone.
- Accesso da qualunque rete: la scelta della connessione (Tailscale, Cloudflare Tunnel o altro) è rimandata. Il pannello è comunque scritto per essere esposto su internet (password robusta, blocco dei tentativi, sessioni che scadono, controllo dell'origine).
- Lingua: solo italiano.

## 2. Orari: programmi e calendario

### 2.1 Modello (`config/schedule.json`)

```json
{
  "timezone": "Europe/Rome",
  "latitude": 40.7259,
  "longitude": 8.5557,
  "programs": {
    "Normale": [
      { "from": "07:00", "brightness": 1 },
      { "from": "sunset", "brightness": 0.4 },
      { "from": "23:00", "brightness": 0.25 }
    ]
  },
  "default": "Normale",
  "weekdays": {},
  "dates": {},
  "restartChromeAt": "04:00"
}
```

- `programs`: programmi con nome (1–40 caratteri). Ogni programma è una lista di **cambi** con lo stesso formato delle fasce del piano 4: `from` = `"HH:MM"`, `"sunrise"` o `"sunset"` (anche `"sunset+30"`, `"sunrise-15"`), più `brightness` (0–1) **oppure** `blackout: true`. Un programma ha almeno un cambio.
- `default`: programma dei giorni senza assegnazione; deve esistere in `programs`.
- `weekdays`: giorno della settimana → programma. Chiavi `"mon"`, `"tue"`, `"wed"`, `"thu"`, `"fri"`, `"sat"`, `"sun"`.
- `dates`: data `"AAAA-MM-GG"` → programma.
- Un riferimento a un programma inesistente rende il file non valido.
- **Programma predefinito**: un solo programma "Normale" senza spegnimento: l'opera è sempre accesa, la luminosità varia con l'ora. Il blackout dall'01:00 alle 07:00 della configurazione del piano 4 sparisce.

### 2.2 Regole

- Programma di un giorno: `dates[giorno]`, altrimenti `weekdays[giorno della settimana]`, altrimenti `default`.
- In un giorno vale l'ultimo cambio già iniziato del programma di quel giorno. Prima del primo cambio vale l'ultimo cambio del giorno precedente, secondo il programma del giorno precedente (passaggio della mezzanotte: un "Evento" del 31/12 continua dopo la mezzanotte fino al primo cambio del programma del 1/1).
- Ore calcolate nel fuso del file con `Intl`, alba e tramonto con `suncalc` (come nel piano 4).
- Le voci di `dates` più vecchie di 7 giorni vengono tolte al primo salvataggio successivo.
- **Compatibilità**: un file con `bands` (formato del piano 4) si legge come `programs: { "Normale": bands }`, `default: "Normale"`. Il primo salvataggio dal pannello lo riscrive nel nuovo formato.

### 2.3 Stato manuale (`data/manual.json`)

```json
{ "off": { "since": "2026-10-25T18:03:00Z" } | null,
  "brightness": { "value": 0.6, "since": "…", "until": "…" } | null }
```

- **Opera spenta** (`off`): attivata dal pannello o da `npm run cmd`, resta finché non viene disattivata. Sopravvive ai riavvii del server e del Mac.
- **Luminosità a mano** (`brightness`): vale fino al prossimo cambio previsto dagli orari (cambio di programma o cambio dentro il programma), calcolato al momento del comando e salvato in `until`; poi si cancella da sola. Sopravvive ai riavvii finché `until` non è passato.
- Disattivare "Opera spenta" riporta alla situazione normale: se una luminosità a mano è ancora valida resta, altrimenti vale il programma.
- "Torna agli orari" cancella la luminosità a mano.

### 2.4 Precedenza e stato risultante

1. Opera spenta a mano → blackout.
2. Luminosità a mano valida → quella luminosità.
3. Programma del giorno → cambio in corso.

Lo stato risultante va al display (VX400 e ripiego software, come nel piano 3) a ogni cambio, all'avvio **prima** del VX400 (come nel piano 4) e a ogni comando. L'API lo descrive con: stato attuale (`on`/`off`, luminosità, origine `manual-off` | `manual-brightness` | `program`), nome del programma, **fino a quando** vale e **cosa viene dopo** (prossimo cambio: ora e luminosità/spenta).

Il comando `blackout` di `/api/command` (locale, `npm run cmd`) diventa l'interruttore "Opera spenta"; `brightness` diventa la luminosità a mano.

## 3. Scene

### 3.1 Parametri dichiarati

Formato esteso, compatibile con quello attuale (`params: { pulse: { min, max, default } }`):

```js
params: {
  speed: { type: 'number', label: 'Velocità', min: 0, max: 2, step: 0.1, default: 1, unit: '×' },
  tint:  { type: 'color',  label: 'Colore', default: '#ff7800' },
  rain:  { type: 'boolean', label: 'Pioggia', default: false },
  mode:  { type: 'choice', label: 'Modo', options: ['onde', 'punti'], default: 'onde' }
}
```

- Senza `type` il parametro è `number`. Senza `label` il pannello mostra la chiave.
- Validazione dei valori in arrivo: `number` riportato in [min, max] e arrotondato a `step` se presente; `color` = `#rrggbb`; `boolean`; `choice` tra le `options`; chiavi sconosciute scartate; valori mancanti = `default`.

### 3.2 Catalogo

- Il renderer, che carica comunque le scene, manda al server il catalogo `[{ file, name, author, space, params }]` al collegamento e dopo ogni ricarica. Il server non esegue mai codice delle scene.
- Accettato solo dal renderer autenticato (§4.3). Se nessun renderer l'ha ancora mandato, il catalogo contiene solo i nomi dei file (`/api/scenes`) senza parametri.

### 3.3 Prova dal vivo

- Avviata dal pannello su una scena con certi parametri: la playlist va in pausa e l'opera mostra subito quella scena. Ogni modifica ai parametri si applica subito.
- Scade dopo 5 minuti senza modifiche dal pannello, o alla chiusura del WebSocket del pannello che l'ha avviata; poi la playlist riprende da dove era.
- **Salva** scrive i parametri nella voce della playlist; **Annulla** termina la prova.
- La prova non scavalca "Opera spenta": l'opera resta al buio, l'effetto si vede nell'anteprima.

### 3.4 Playlist (`config/playlist.json`)

- Voci: `scene`, `minutes`, `params`, `enabled` (predefinito `true`). Le voci disattivate si saltano.
- "Prossima" passa alla voce successiva; "Scegli…" mostra una scena (con i parametri della sua voce, se esiste) per la durata della sua voce (o `defaultMinutes`), poi la playlist riprende dalla voce successiva a quella in corso prima della scelta. Nessuna delle due modifica il file.

### 3.5 Salvataggi

- Playlist e orari si scrivono in modo atomico (file temporaneo + rinomina) dopo la validazione completa; un contenuto non valido viene rifiutato con un messaggio in italiano e il file in uso non cambia.
- Il server applica subito il nuovo contenuto senza riavviarsi (playlist e scheduler ricaricati).

## 4. Accesso e sicurezza

### 4.1 Password

- `config/admin.json`: `{ "hash": "scrypt$…", "updatedAt": "…" }`. Mai in chiaro, mai in git (`.gitignore`).
- `npm run password` (sul Mac) la imposta o la reimposta; minimo 10 caratteri.
- Dal pannello si cambia inserendo quella attuale.
- Senza `admin.json` il pannello mostra solo come impostarla.

### 4.2 Sessione

- Cookie di sessione casuale, `HttpOnly`, `SameSite=Strict`, `Path=/`, validità 30 giorni con rinnovo all'uso; `Secure` se `config/panel.json` ha `secureCookies: true` (da accendere quando il pannello sarà dietro HTTPS).
- Sessioni salvate in `data/sessions.json` come impronta SHA-256 del codice (mai il codice stesso), così sopravvivono ai riavvii; cambiare la password chiude tutte le altre sessioni. "Esci" chiude la sessione corrente.
- Dopo 5 accessi sbagliati: blocco degli accessi per 5 minuti, per tutti; il blocco va nel log.
- Le richieste che modificano (`POST`, `PUT`) e il WebSocket del pannello richiedono `Origin` uguale all'host del server.

### 4.3 Renderer autenticato

- Il supervisore genera un codice casuale a ogni avvio di Chrome e lo mette nell'indirizzo del renderer (`?token=…`). Il server accetta heartbeat, catalogo e comandi del renderer solo con il codice in vigore.
- A supervisore spento (sviluppo) vale il comportamento del piano 4: renderer locale con `role=renderer`.

### 4.4 Accesso locale

`/api/command`, `/api/status` e `npm run cmd` restano come oggi: senza sessione, solo da questo computer.

## 5. API del pannello

Tutte richiedono la sessione, tranne login e stato della password.

| Metodo e percorso | Cosa fa |
|---|---|
| `GET /api/panel/auth` | `{ configured, loggedIn, lockedUntil }` |
| `POST /api/panel/login` | `{ password }` → cookie |
| `POST /api/panel/logout` | chiude la sessione |
| `POST /api/panel/password` | `{ current, next }` |
| `GET /api/panel/state` | tutto lo stato (sotto) |
| `POST /api/panel/opera/off`, `/opera/on` | interruttore "Opera spenta" |
| `POST /api/panel/brightness` | `{ value }` o `{ value: null }` (torna agli orari) |
| `POST /api/panel/scene/next` | voce successiva della playlist |
| `POST /api/panel/scene/show` | `{ scene }` fino al prossimo cambio |
| `POST /api/panel/trial` | `{ scene, params }` avvia o aggiorna la prova |
| `POST /api/panel/trial/end` | termina la prova |
| `PUT /api/panel/playlist` | salva la playlist |
| `PUT /api/panel/schedule` | salva gli orari |
| `POST /api/panel/test-pattern` | `{ source: 'app' \| 'vx400', pattern \| null }` |
| `GET /ws?role=panel` | WebSocket con sessione: stato e miniatura circa ogni secondo, eventi nuovi |

`state` contiene: stato dell'opera (§2.4) con "fino a quando" e "poi"; programma di oggi con i suoi cambi in ore effettive, alba e tramonto; scena attuale, tempo rimanente, prova in corso; playlist; catalogo delle scene; VX400 (`connected`, `lastAck`, `lastError`, ingresso HDMI quando disponibile, ripiego `soft`); supervisore (`running`, `lastAction`, `restartsRecent`, `lastReboot`); sorgenti dati (aggiornate/vecchie); fps e ultimo heartbeat; ultimi 100 eventi; miniatura.

Errori: JSON `{ error: "messaggio in italiano" }` con codici 400 (dati non validi), 401 (sessione mancante), 403 (origine), 429 (bloccato).

## 6. Interfaccia (piano 5b)

### 6.1 Tecnica e stile

- Preact + htm copiati in `panel/vendor/` (nessuna compilazione, nessuna CDN). Pagine servite dal server Node su `/panel/`; `/` reindirizza lì.
- Stile scuro tecnico: fondo quasi nero, card grigio scuro, accento rosso per l'azione di spegnimento, verde per riaccendere.
- Telefono: quattro schede in basso. Da ~900 px di larghezza: menu laterale, scheda Opera su due colonne.

### 6.2 Schede

- **Opera**: anteprima dal vivo; stato in una frase ("Accesa · 40% · fino alle 23:00, poi 25%"); pulsante grande "Spegni l'opera" (con conferma) / "Riaccendi l'opera"; cursore della luminosità con "Torna agli orari"; scena attuale con tempo rimanente, "Prossima" e "Scegli…".
- **Scene**: playlist riordinabile trascinando, con durata e interruttore "attiva" per voce; aggiungi/togli voce; tocco su una voce → prova dal vivo con i controlli guidati dei parametri; Salva / Annulla.
- **Orari**: in alto la giornata di oggi (programma, alba, tramonto, barra delle 24 ore con la luminosità). Calendario del mese con ogni giorno segnato dal colore del suo programma; tocco su un giorno → scelta del programma e "solo questo giorno" / "tutti i <giorno della settimana>". Elenco dei programmi; modifica di un programma come elenco di cambi in frasi ("dalle 07:00 → 100%", "dal tramonto (oggi 17:21) → 40%"), con "+ aggiungi un cambio", barra della giornata aggiornata mentre si modifica, Salva / Annulla. Non si può eliminare un programma in uso o quello predefinito.
- **Stato**: opera (fps, uptime, ultimo heartbeat), VX400, supervisore, sorgenti dati, ultimi 100 eventi filtrabili per gravità, pattern di test (app e VX400), cambio password, Esci.

### 6.3 Avvisi e usabilità

- Barra in cima a ogni scheda per: "Opera spenta a mano dalle … · Riaccendi"; "In prova: modifiche non salvate"; "Collegamento al server perso, riprovo…"; problemi seri (VX400 scollegato, Chrome riavviato più volte di recente, dati vecchi).
- Pulsanti grandi, adatti al tocco. Ogni azione conferma l'esito con un messaggio breve o spiega l'errore in italiano semplice.
- Niente termini tecnici nelle schede Opera, Scene e Orari.

## 7. Prove

- **5a**: test unitari per programmi e calendario (passaggio della mezzanotte, cambio d'ora, data che vince sul giorno della settimana, programma inesistente, conversione dal formato con `bands`), stato manuale (scadenza della luminosità, persistenza dello spegnimento), validazione dei parametri, password (scrypt), sessioni, blocco dopo 5 tentativi, salvataggi atomici. Test di integrazione su tutte le API e sul WebSocket del pannello, con e senza sessione e con origine sbagliata. Token del renderer.
- **5b**: test dei componenti con un DOM finto (senza browser) per le schede e gli avvisi; prova manuale guidata su telefono e PC con `npm run dev`.

## 8. Fuori da questo lavoro

- Scelta e configurazione dell'accesso da fuori (Tailscale, Cloudflare Tunnel): solo `secureCookies` e il controllo dell'origine sono predisposti.
- Più account, ruoli, registro "chi ha fatto cosa".
- Caricamento di scene dal pannello (resta fuori dalla prima versione, come da spec generale).
- Eccezioni "ripeti ogni anno".
