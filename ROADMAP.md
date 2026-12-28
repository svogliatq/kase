# KASE Browser — Roadmap verso la 1.0.0

Piano evolutivo di **KASE** (Rust + WebView2) dalla `0.5.1` alla `1.0.0`, mantenendo i principi guida: zero bloat, animazioni GPU fluide (`transform`/`opacity`), zero `backdrop-filter` pesanti e 0% overhead a riposo / in background.

---

## v0.5.1 — Motore, RAM, Processi, Stabilità & 0% GPU (Completata)
- **Gestione RAM ottimizzata & meno processi**: rimozione di `--js-flags=--optimize-for-size` dal default, aggiunta di `--process-per-site` e `--renderer-process-limit=6`, disabilitazione telemetria/servizi superflui del motore senza intaccare GPU, HTTP/3, DRM, OAuth o download.
- **Gestione memoria WebView2**: `MemoryUsageLevel::Low` su `chrome`, `overlay` e schede inattive; `TrySuspend`/`Resume` deterministico su `overlay`; trim debounced (12 s) del working set su perdita focus/minimizzazione (protetto da audio/download attivi).
- **Tab Discarding configurabile (`5 / 10 / 30 min / Mai`) + scaricamento manuale**: distruzione del controller WebView2 delle schede inattive (escludendo scheda attiva, fissate, audio e download) con indicatore discreto nella tab bar, ricaricamento istantaneo al clic e voce «Scarica dalla memoria» nel menu contestuale.
- **Profilo release snello**: `opt-level = 3`, `lto = true`, `codegen-units = 1`, `panic = "abort"`, `strip = true`.
- **Stabilità Win32**: Windows Job Object (`JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`) anti-zombie, clamp multi-monitor via `MonitorFromRect` / `GetMonitorInfoW`, controllo nativo WebView2 Runtime con `MessageBoxW`, audit `.unwrap()`/`.expect()` e pulizia branding.
- **Zero GPU in background & Slider FPS**: riscrittura leggera di `ui/scene.js` (delta-time con clamp `50 ms`, `dpr = 1`, offscreen star cache, cap FPS reale), slider discreto `Off / 15 / 24 / 30 / 60 / 120 / Max` sincronizzato tra Personalizza, Impostazioni, pulsante `||` e `config.json`.
- **Fix salto sfondo Home**: rimossa la transizione indesiderata al ripristino da minimizzato e ignorati i resize `0×0`.
- **Refresh icona Windows**: `kase-<hash8>.ico` versionato nell'updater + `SHChangeNotify` al cambio versione.

## v0.5.2 — Bug Bloccanti Win32, Web & QA (Completata)
- **Ridimensionamento finestra sui 4 lati e angoli (`WM_NCHITTEST`)** con subclassing Win32 DPI-aware e `WM_NCCALCSIZE` pulito da massimizzato.
- **Doppio clic sulla barra libera** per passare da massimizzato a finestra e viceversa (drag avviato solo dopo soglia movimento `4 px`).
- **Fix scia bianca sui 4 bordi in Fullscreen** su YouTube/streaming (copertura monitor pixel-perfect, `chrome` nascosta, `WM_ERASEBKGND` nero puro, `DWMWA_BORDER_COLOR` azzerato).
- **Fix pagina web che diventa nera** aprendo i 3 puntini o i pannelli proprietari (`CapturePreview` JPEG in RAM su `#tabBackdrop` prima di nascondere la WebView2 attiva).
- **Fix clic sul logo "Kase" in alto a sinistra** e pulsante Home non distruttivo (nuova scheda/Home esistente dal logo, `returnUrl` ripristinabile con Indietro da Home).
- **Fix siti chiari (Pinterest/Vinted)** con sfondo tab opaco `(255, 255, 255, 255)` + verifica DRM/OAuth/PDF.
- **Logo "K" pulito in barra schede** (`ui/mark.svg` allineato a `kase.ico` senza bordo grigio) + cursori nativi Windows.
- **Importazione browser opt-in** (copia sicura SQLite/WAL/SHM/Bookmarks/Sessions a browser aperti) con rilevamento dinamico di tutti i browser Chromium presenti sul PC + tutti i profili Firefox (rimosso elenco fisso incoerente di 4 nomi).

## v0.5.3 — Animazioni KASE Fluid, Polish UI & Updater 1-clic (Completata)
- **Unificazione animazioni apertura/chiusura** usando solo `transform` + `opacity` (curve KASE Fluid `cubic-bezier(0.22, 1, 0.36, 1)` in apertura e `cubic-bezier(0.4, 0, 1, 1)` in chiusura; eliminati slittamenti e compressioni testo su Cronologia, Modifica sito, 3 puntini e pannelli).
- **Direzioni coerenti per categoria**: tutti i pannelli laterali (Cronologia inclusa) da destra, popover 3 puntini da `top right`, modali centrate simmetriche sul centro, con fade sincronizzato di `#tabBackdrop` e macchina a stati anti-blocco su aperture/chiusure rapide.
- **Fix definitivo salto sfondo Home al ripristino da minimizzato**: bounds congelati e `chrome` mantenuto pronto in minimizzazione (0% CPU/GPU preservato via `window-occluded`).
- **Aggiornamento 1-clic**: repository predefinito `svogliatq/kase` (`releases/latest` + fallback automatico `releases.atom`) con sorgente manuale spostata nelle opzioni avanzate facoltative.
- **Audit zero `backdrop-filter: blur()`**, micro-rifinitura schede/Home K e verifica live a raffica multi-frame.

## v0.6.0 — Velocità Pura & Adblocker (Prima release pubblica)
- **Adblocker nativo in Rust a zero-allocazioni** (`KASE Shell` / `KASE Guard`).
- **Lazy Restore all'avvio + avvio di default su Home a destra** (con 3 opzioni in Impostazioni e salto diretto su link esterni).
- **Profilo `Veloce` / `Eco`** (`--optimize-for-size` opzionale solo in `Eco`) + taglio `overlay` in idle + pulsante «Libera RAM ora».
- **Icona audio + Mute tab in 1 clic**.
- **URL Cleaner** (`utm_*`, `fbclid`, `gclid`, `si`).
- **Bangs locali** (`!yt`, `!g`, `!w`, `!gh`, `!rd`).
- **Blocco silenzioso popup notifiche**.
- **Gestione crash scheda (`ProcessFailed`)**.

## v0.7.0 — Multi-Finestra, Tab Tear-Off & Temi
- **Architettura multi-finestra nello stesso processo** (`Ctrl+N`, `ICoreWebView2Environment` condiviso).
- **Tab Tear-Off e riaggancio tra finestre** via `SetParentWindow` senza ricaricare + isolamento rigoroso tra finestre normali e Finestra Privata.
- **Tema Chiaro / Scuro / Sistema** completo su tutta la UI.

## v0.8.0 — Browser Quotidiano Completo
- **Adblocker v2** (liste auto-aggiornanti, regole custom, cosmetica e cookie banner).
- **Cronologia (`Ctrl+H`) & Download (`Ctrl+J`)**.
- **Picture-in-Picture (PiP)**.
- **Traduttore pagina**.
- **Dark Mode forzata sui siti / Modalità Lettura**.
- **Autofill/Password nativo pulito**.
- **Barra Preferiti «Solo su Nuova Scheda»**.
- **Menu tasto destro completo su tab**.
- **Zoom per dominio**.
- **Screenshot rapido (`Ctrl+Shift+S`)**.
- **`Ctrl+F` completo con contatore**.
- **Tetto cache disco (`--disk-cache-size`)**.

## v0.9.0 — Power Features Opt-in, 0 Bloat
- **Split View** (2 schede affiancate).
- **Vertical Tabs opzionali + Barra compatta**.
- **Command Palette (`Ctrl+K`)**.
- **Profili / Workspaces separati** (sessioni e cookie isolati).
- **Personalizzazione accenti**.

## v1.0.0 — Architettura Ibrida Nativa
- **Riscrittura della sola cornice superiore** (barra schede, toolbar, barra indirizzi) in Rust nativo per eliminare definitivamente le WebView `chrome` e `overlay` (-60/90 MB e -2 processi fissi a browser vuoto).
- **Pagine interne `kase://`**.
- **Audit finale di prestazioni/sicurezza e rilascio stabile**.
