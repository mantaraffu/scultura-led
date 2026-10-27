# Collaudo in sito

1. Collega il VX400 e il Mac mini come da installazione.
2. Avvia `npm start`; verifica `/api/status`: `vx400.connected: true`, `supervisor.running: true`, nessun errore.
3. Esegui i pattern di test (`columns`, `panels`, `gradient`, `white`) e verifica ordine colonne, pannello piccolo, uniformità.
4. Verifica blackout e riaccensione manuale dal pannello.
5. Togli alimentazione al Mac mini e ridalla: l'opera deve tornare nella fascia corretta.
6. Chiudi Chrome una sola volta: deve riaprirsi entro pochi secondi.
