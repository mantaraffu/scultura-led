# Progressi – scultura-led

## Stato finale
- Backend completo: dati, store SQLite, VX400, scheduler, supervisore, log, stato manuale.
- Autenticazione pannello e API.
- Pannello web: login, stato, dati sensori, avvisi, prova scene, playlist/orari modificabili.
- Scene reali: Respiro, Pulsazione, Vento, Affollamento, Particelle, Barre, Orbita.
- Playlist predefinita configurata.
- Kit base con editor/esecuzione.
- Documentazione di collaudo.

## Test
- `npm test`: 291/291 verdi.

## Avvio
```bash
npm run password -- config data laTuaPassword
npm run dev
```
Poi apri `/panel/`, `/renderer/`, `/kit/`.
