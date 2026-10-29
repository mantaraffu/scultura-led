# Progressi – scultura-led

## Stato finale
- Backend completo: dati, store SQLite, controller LED, scheduler, supervisore, log, stato manuale.
- Controller reale: NovaStar MCTRL660 via USB (1 Mbit/s, stesso protocollo 55aa del VX400). Luminosità e blackout (luminosità 0) provati sul pannello il 2026-10-29; freeze, pattern, preset e stato ingressi non esistono sull'MCTRL660.
- Scene di collaudo: Collaudo denso, Flusso denso.
- Da fare: posizione dei pannelli in NovaLCT (oggi mostrano tutti lo stesso angolo); monitor «NOVA HD CARD» come schermo separato invece che duplicato.
- Autenticazione pannello e API.
- Pannello web: login, stato, dati sensori, avvisi, prova scene, playlist/orari modificabili.
- Scene reali: Respiro, Pulsazione, Vento, Affollamento, Particelle, Barre, Orbita.
- Playlist predefinita configurata.
- Kit base con editor/esecuzione.
- Documentazione di collaudo.

## Test
- `npm test`: 443/443 verdi.

## Avvio
```bash
npm run password -- config data laTuaPassword
npm run dev
```
Poi apri `/panel/`, `/renderer/`, `/kit/`.
