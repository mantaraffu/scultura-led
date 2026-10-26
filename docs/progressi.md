# Progressi – scultura-led

## Implementato
- Backend completo: dati, store SQLite, VX400, scheduler, supervisore, log, manual state.
- Autenticazione pannello e API.
- Pannello web: quattro schede (Opera, Scene, Orari, Stato) con stato in diretta, calendario dei programmi, prova dei parametri sull'opera e riordino della playlist.
- Scene reali: Respiro, Pulsazione, Vento, Affollamento.
- Playlist predefinita.
- Kit base con editor/esecuzione.
- Documentazione di collaudo.

## Test
- `npm test`: 433/433 verdi.
- Collaudo del pannello nel browser vero (punto 6 di piano 5b): 32 passi e 11 schermate senza errori, compresse password sbagliata, spegni/riaccendi, prova dei parametri, riordino, calendario, Stato e l'avviso «Collegamento al server perso» durante il riavvio del server, poi uscita. Dal collaudo è nata una correzione reale: il pannello nel browser chiedeva lo stato dell'accesso senza fine (commit becdf9a).

## Da completare
- Riordino della playlist col trascinamento (per ora con le frecce Sposta su/Sposta giù).
- Avvisi persistenti.
- Kit completo (editor, 3D, materiale didattico).
- Parametri estesi scene e catalogo dal renderer.
