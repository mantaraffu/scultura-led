# Installazione sul Mac mini

Checklist per preparare il Mac mini della scultura. I passi 1–4 si fanno a mano (macOS non li lascia automatizzare), il resto con gli script in `ops/`.

## 1. Utente e login automatico

- Crea l'utente `scultura` (Impostazioni di Sistema → Utenti e gruppi).
- Disattiva FileVault (Impostazioni → Privacy e sicurezza): con FileVault acceso il login automatico non è possibile.
- Login automatico come `scultura` (Utenti e gruppi → "Login automatico").

## 2. Display

- Collega l'uscita HDMI del Mac all'ingresso **HDMI IN** del controller LED NovaStar **MCTRL660** (il Mac lo vede come monitor «NOVA HD CARD»).
- Collega la presa USB **TO PC** dell'MCTRL660 al Mac (cavo USB A–B): da lì il server comanda la luminosità. Il cavo in **UART IN/OUT** non serve (collega più controller tra loro).
- La posizione di ciascun pannello nell'immagine (quale colonna prende) si imposta una volta con NovaLCT (Windows), in «Configurazione schermo» dell'MCTRL660. Senza, tutti i pannelli mostrano lo stesso angolo in alto a sinistra.
- Impostazioni → Monitor: risoluzione **1920×1080**, 60 Hz, senza ridimensionamento ("più spazio"/"testo più grande" no). Se macOS non la propone, tieni premuto Opzione mentre clicchi su "Ridimensionato".

## 3. Notifiche e avvisi

- Full immersion → Non disturbare sempre attivo (programmazione 00:00–23:59, tutti i giorni).
- Impostazioni → Generali → Aggiornamento Software: tutto disattivato (lo script lo conferma).

## 4. Software

- Google Chrome in `/Applications`.
- Node.js ≥ 24 dall'installer ufficiale (nodejs.org): finisce in `/usr/local/bin/node`.
- Copia del progetto in `/Users/scultura/scultura-led`, poi nella cartella: `npm ci`.

## 5. Configurazione

Nella cartella `config/`:

- `widata.json`: credenziali WiData (non sono nel repository; formato in `widata.example.json`).
- `vx400.json`: per l'MCTRL660 (installazione attuale) `enabled: true`, `model: "mctrl660"`, `serial` con la porta USB (`ls /dev/cu.usbserial-*`), `baudRate: 1048576`. Per un VX400 via rete: `enabled: true`, `host` con l'IP fisso e `port` (5200).
- `supervisor.json`: `enabled: true` (già così nel repository).
- `schedule.json` e `playlist.json`: orari e scene.
  Sono solo i valori di partenza: playlist e orari modificati dal pannello stanno in `data/` (`data/playlist.json`, `data/schedule.json`), valgono al posto di questi e sopravvivono agli aggiornamenti.
- Password del pannello: `npm run password` (la chiede due volte, almeno 10 caratteri). Finisce in `config/admin.json`, fuori dal repository. Se la dimentichi, rilancia lo stesso comando.
- `panel.json` (facoltativo): `{ "secureCookies": true }` solo quando il pannello sarà raggiungibile in HTTPS da fuori.
- Pannello raggiungibile da fuori: il tunnel deve aggiungere `X-Forwarded-For` o `CF-Connecting-IP` (es. Cloudflare Tunnel), altrimenti le richieste da internet sembrano arrivare da questo computer. Prova obbligatoria: attraverso il tunnel `/api/status` deve rispondere 401. Tunnel che non aggiungono queste intestazioni (es. `ssh -R`) non vanno usati.

Prova a mano, come utente `scultura`: `npm run vx400:check -- /dev/cu.usbserial-XXXX` (deve rispondere «Modello: 0111 (MCTRL660)»), poi `npm start` e Ctrl+C.

## 6. Preparazione di macOS

```bash
sudo ops/setup-macos.sh scultura
```

Riaccensione automatica dopo un'interruzione di corrente, niente stop né salvaschermo, niente aggiornamenti automatici, permesso al server di riavviare il Mac (`/etc/sudoers.d/scultura-reboot`). Per vedere i comandi senza eseguirli: `ops/setup-macos.sh --dry-run`.

`systemsetup` funziona solo se il Terminale ha l'accesso completo al disco (Impostazioni → Privacy e sicurezza → Accesso completo al disco → Terminale). Senza, quel passo fallisce con un messaggio e lo script prosegue con gli altri: dai l'accesso e rilancia lo script.

## 7. Avvio automatico

Come utente `scultura`, nella sessione grafica (non via ssh):

```bash
ops/install.sh
```

Il server parte subito e a ogni login; launchd lo riavvia se si ferma. Per toglierlo: `ops/install.sh --remove`.

## 8. Prove prima di lasciare l'opera

- `curl -s http://127.0.0.1:8080/api/status`: `supervisor.running: true`, `vx400.connected: true`, `schedule` con la fascia giusta, nessun `error`.
- `curl -s http://127.0.0.1:8080/api/panel/auth`: `configured: true` (password impostata).
- Dal telefono o dal PC nella rete dell'Accademia apri `http://<indirizzo-del-mac-mini>:8080/`: compare il pannello. Entra con la password e controlla che la scheda Opera mostri l'anteprima e la frase dello stato.
- `npm run cmd -- blackout on` spegne l'opera finché non si dà `npm run cmd -- blackout off`, anche dopo un riavvio: controlla di averla riaccesa prima di andare via.
- Chiudi Chrome (Cmd+Q) **una volta sola**: deve riaprirsi entro pochi secondi. Non ripetere la prova: 3 chiusure in 10 minuti fanno riavviare il Mac (è il comportamento previsto del watchdog).
- Riavvia il server: `launchctl kickstart -k gui/$(id -u)/it.accademiasironi.scultura`.
- Togli la corrente al Mac mini e ridalla: l'opera deve tornare da sola, nella fascia oraria giusta.

## Log

- `logs/AAAA-MM-GG.log`: un file al giorno, tenuti 30 giorni.
- `logs/launchd.log`: solo ciò che Node stampa quando muore all'improvviso.

## Aggiornare il software

```bash
cd /Users/scultura/scultura-led
git pull            # oppure copia la nuova versione
npm ci
launchctl kickstart -k gui/$(id -u)/it.accademiasironi.scultura
```

Playlist e orari modificati dal pannello stanno in `data/` e sopravvivono agli aggiornamenti; `config/schedule.json` e `config/playlist.json` sono solo i valori di partenza.
