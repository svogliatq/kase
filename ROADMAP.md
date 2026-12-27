# KASE Browser — Roadmap verso la 1.0.0

Piano evolutivo di **KASE** (Rust + WebView2) dalla `0.5.0` alla `1.0.0`, mantenendo i principi guida: zero bloat, animazioni GPU fluide (`transform`/`opacity`), zero `backdrop-filter` pesanti e 0% overhead a riposo / in background.

---

## v0.5.0 — Download Live Overlay, Modalità Gioco & Stato Tab Sospese
- **Download Live Overlay**: pillola nativa di progresso download in tempo reale sopra le pagine (velocità, barra leggera, apertura rapida a fine download).
- **Modalità Gioco (1 clic / automatica)**: sospensione immediata (`TrySuspend`) di tutte le schede non audio e congelamento UI durante le sessioni di gioco per 0% interferenze su FPS e ping.
- **Indicatore visivo tab sospese**: feedback discreto (es. opacità ridotta / icona) sulle schede congelate in RAM per distinguere a colpo d'occhio quelle attive da quelle sospese.

## v0.6.0 — Split View & Quick Peek
- **Split View (affiancamento 2 schede)**: visualizzazione affiancata ridimensionabile di due WebView2 nella stessa finestra (es. video/docs o chat/ricerca).
- **Quick Peek**: anteprima rapida dei link in overlay senza aprire definitivamente una nuova scheda.

## v0.7.0 — Workspace Live
- **Workspace separati e switch istantaneo**: gruppi di lavoro persistenti (es. Gaming, Studio, Lavoro) con cambio rapido da toolbar/scorciatoia e sospensione automatica dei workspace inattivi.

## v0.8.0 — Tray Icon, Avvio con Windows & Mini-Player PiP
- **Tray Icon nativa Win32 + Avvio automatico con Windows**: chiusura opzionale nell'area di notifica con menu rapido e toggle reale «Avvia con Windows».
- **Mini-Player YouTube Floating (PiP)**: finestra video compatta sempre in primo piano mentre navighi in altre schede o app.

## v0.9.0 — Preset Home WebP & Audit Finale Pre-1.0
- **Selettore personaggi Nuova Scheda**: scelta chiusa in «Personalizza» tra *Default* (animato), 6 preset B&N ottimizzati in **WebP** (<1 MB totale) e *Nessuno* (solo cielo stellato).
- **Audit globale finale**: verifica completa di `REGRESSION_CHECK.md` su YouTube, Twitch, Discord, Google/Docs, Reddit, X, GitHub, memoria su 60+ schede e zero warning.

## v1.0.0 — Release Stabile & Distribuzione
- **Installer `KASE-Setup.exe`**: installazione/aggiornamento con un solo eseguibile, collegamenti automatici Desktop + Menu Start e disinstallazione pulita.
- **Registrazione Browser Predefinito Windows**: registrazione completa di `http`/`https`/`.html` in Windows Default Apps.
- **GitHub Release ufficiale**: pacchetto firmato/verificato con SHA-256 compatibile con l'updater integrato di KASE.
