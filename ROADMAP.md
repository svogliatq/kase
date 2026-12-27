# KASE Browser — Roadmap verso la 1.0.0

Piano evolutivo di **KASE** (Rust + WebView2) dalla `0.5.0` alla `1.0.0`, mantenendo i principi guida: zero bloat, animazioni GPU fluide (`transform`/`opacity`), zero `backdrop-filter` pesanti e 0% overhead a riposo / in background.

---

## v0.5.0 — Logo #2E, Sfondo Custom B&N, Avvio con Windows & Browser Predefinito (Rilasciata)
- **Sfondo Custom Nuova Scheda B&N**: caricamento immagine locale convertita in WebP B&N con sfumatura single-pass anti-banding e micro-dithering.
- **Logo KASE #2E nativo Windows**: icona multi-risoluzione `16`–`256 px`, `ICON_SMALL` + `ICON_BIG`, `AppUserModelID` e `VERSIONINFO`.
- **Avvio automatico con Windows (`HKCU`)**: switch nativo in *Impostazioni → Generali* sincronizzato col registro Windows.
- **Browser Predefinito + Link Esterni Single-Instance**: registrazione completa `HKCU` (`http`/`https`/`.html`) senza privilegi admin e apertura istantanea di link esterni (Discord, Telegram, ecc.) nell'istanza KASE già aperta.
- **Zero `backdrop-filter` & Stabilità 30+ schede**: rimozione totale dei blur pesanti, `TrySuspend`/`Resume` async-safe e Z-order overlay blindato.

## v0.5.1 / v0.6.0 — Download Live Overlay, Modalità Gioco & Split View
- **Download Live Overlay**: pillola nativa di progresso download in tempo reale sopra le pagine (velocità, barra leggera, apertura rapida a fine download).
- **Modalità Gioco (1 clic / automatica)**: sospensione immediata (`TrySuspend`) di tutte le schede non audio e congelamento UI durante le sessioni di gioco per 0% interferenze su FPS e ping.
- **Indicatore visivo tab sospese**: feedback discreto sulle schede congelate in RAM per distinguere a colpo d'occhio quelle attive da quelle sospese.
- **Split View (affiancamento 2 schede)** & **Quick Peek**: visualizzazione affiancata ridimensionabile di due WebView2 e anteprima rapida dei link in overlay.

## v0.7.0 — Workspace Live
- **Workspace separati e switch istantaneo**: gruppi di lavoro persistenti (es. Gaming, Studio, Lavoro) con cambio rapido da toolbar/scorciatoia e sospensione automatica dei workspace inattivi.

## v0.8.0 — Tray Icon & Mini-Player PiP
- **Tray Icon nativa Win32**: chiusura opzionale nell'area di notifica con menu rapido.
- **Mini-Player YouTube Floating (PiP)**: finestra video compatta sempre in primo piano mentre navighi in altre schede o app.

## v0.9.0 — Preset Home WebP & Audit Finale Pre-1.0
- **Selettore personaggi Nuova Scheda**: scelta chiusa in «Personalizza» tra *Default* (animato), 6 preset B&N ottimizzati in **WebP** (<1 MB totale) e *Nessuno* (solo cielo stellato).
- **Audit globale finale**: verifica completa di `REGRESSION_CHECK.md` su YouTube, Twitch, Discord, Google/Docs, Reddit, X, GitHub, memoria su 60+ schede e zero warning.

## v1.0.0 — Release Stabile & Distribuzione
- **Installer `KASE-Setup.exe`**: installazione/aggiornamento con un solo eseguibile, collegamenti automatici Desktop + Menu Start e disinstallazione pulita.
- **GitHub Release ufficiale**: pacchetto firmato/verificato con SHA-256 compatibile con l'updater integrato di KASE.
