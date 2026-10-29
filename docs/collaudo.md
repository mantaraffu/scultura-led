# Collaudo in sito

1. Collega l'MCTRL660 (HDMI IN e USB TO PC) e il Mac mini come da installazione; i pannelli configurati in NovaLCT.
2. Avvia `npm start`; verifica `/api/status`: `vx400.controller: "MCTRL660"`, `vx400.connected: true`, `supervisor.running: true`, nessun errore.
3. Luminosità a occhio: dal pannello porta la luminosità a 50%, 10%, poi di nuovo 100%; la luce deve cambiare (provato il 2026-10-29). L'opera spenta porta l'MCTRL660 a luminosità 0.
4. Scene di collaudo: `collaudo-denso.js` (fasce di prova al pixel, numero di colonna in basso) e `flusso-denso.js` (plasma in moto ovunque). Ogni pannello deve mostrare la sua colonna, non lo stesso pezzo.
5. Esegui i pattern di test (`columns`, `panels`, `gradient`, `white`) e verifica ordine colonne, pannello piccolo, uniformità.
6. Verifica blackout e riaccensione manuale dal pannello.
7. Togli alimentazione al Mac mini e ridalla: l'opera deve tornare nella fascia corretta.
8. Chiudi Chrome una sola volta: deve riaprirsi entro pochi secondi.
