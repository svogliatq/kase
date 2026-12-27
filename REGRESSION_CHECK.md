# KASE — Checklist di Regressione e Regole Pre-Release

Documento vivo da verificare **prima di ogni rilascio** di KASE (Rust + WebView2) per evitare regressioni su siti reali (YouTube, Twitch, Discord, Google/Docs, Reddit, X, GitHub) e sull'interfaccia host.

---

## 1. Checklist breve dei flussi critici (pre-release)

### Media, GPU & Runtime
- [ ] **YouTube / Twitch 1080p–4K + Fullscreen HTML5**: avvia un video, entra in fullscreen, premi `Ctrl+Tab`, `Ctrl+L` e `Ctrl+Shift+P` -> la finestra esce dal fullscreen, `document.fullscreenElement` torna `null`, i pannelli UI sono visibili sopra la pagina e il rientro in fullscreen funziona.
- [ ] **Minimizzazione / Occlusione**: sulla Home page minimizza KASE -> l'uso GPU/CPU del processo `chrome` scende a ~0% (`scene.js` fermo) e al ripristino l'animazione riparte fluida.
- [ ] **Resilienza `ProcessFailed` & Runtime**: un reset GPU (`GPU_PROCESS_EXITED`) o crash di un iframe non chiude le schede aperte; all'avvio su PC senza WebView2 Runtime appare una `MessageBoxW` leggibile invece di un crash silenzioso.
- [ ] **Risparmio RAM intelligente**: le schede inattive passano a `MemoryUsageLevel::Low`, ma le schede con audio attivo in background (es. YouTube/Twitch/Spotify) **non** vengono sospese.

### Input, Focus, Z-Order & Zoom
- [ ] **Ciclo di focus HWND**: `pagina web -> Ctrl+L -> digita URL -> Invio -> Space/Frecce nella pagina`; `pagina -> Ctrl+Shift+P -> digita -> Esc -> scroll da tastiera`; `Alt+Tab` fuori e dentro KASE. Nessun clic extra richiesto.
- [ ] **Spostamento finestra e DPI multi-monitor**: sposta la finestra (o cambia monitor/scala DPI), poi apri `<select>` sia in Impostazioni di KASE sia su un sito web -> il popup resta allineato alla finestra.
- [ ] **Scorciatoie web app & protezione `chrome`**: `Ctrl+K` funziona su Discord/Google Docs/GitHub e `Ctrl+M` su Docs/Slides; `Ctrl+Shift+R`, `Ctrl+F5`, `Ctrl+F` e `Ctrl+P` con focus nella toolbar non ricaricano né rompono l'UI `chrome`.
- [ ] **Zoom per-tab**: `Ctrl + rotella`, `Ctrl + +` (con e senza `Shift`), `Ctrl + -`, `Ctrl + 0` aggiornano la pagina e il badge `#scale` in modo coerente.
- [ ] **Overlay/Modali e Pannello Estensioni**: `#deviceBar`, `#toast` e tutti i pannelli (`#panel`) restano visibili e senza overflow orizzontale anche a finestre strette (`<750px`) e con 60+ schede in modalità compatta.

### Auth, Rete, Permessi & IPC
- [ ] **OAuth / 2FA & `window.opener`**: login Google su YouTube/Discord/Reddit/X/GitHub e flussi con `window.open("", ..., "width=500,height=600")` completano il callback e chiudono il popup mantenendo la sessione.
- [ ] **HTTP 4xx/5xx e challenge Cloudflare**: una pagina 404 o 403/503 Cloudflare Turnstile resta visibile nella scheda (non apre `connectionDialog`); solo errori reali TLS/DNS/rete aprono `connectionDialog`.
- [ ] **Solo HTTPS + Loopback**: `http://localhost:*` e `http://127.0.0.1:*` funzionano anche con `Solo HTTPS` attivo; `http://` esterni mostrano il banner `Prova HTTPS` con l'URL corretto.
- [ ] **Permessi (`SetSavesInProfile(false)` + `device-reset`)**: "Una sola volta" su microfono/camera richiede di nuovo dopo reload; il reset da Impostazioni ripristina `DEFAULT` nel profilo WebView2.
- [ ] **Cancella dati (`clear`) & profili temporanei**: "Cancella dati siti" con 3+ schede aperte (normali + incognito) completa senza freeze né `status: "err"`, rimuove anche `Favicons/`, e al riavvio non restano cartelle `Private`/`CompatTcp`.

---

## 2. Comandi e test automatici minimi consigliati

Eseguire dalla root del progetto (`C:\Users\andre\.gemini\antigravity\scratch\kase`):

```powershell
# 1. Verifica compilazione Rust (0 errori, 0 warning)
cargo check --offline
cargo build --release --offline

# 2. Test unitari Rust (parser URL, semver updater, sanitizzazione path/filename, importer)
cargo test --offline

# 3. Controllo statico rapido di sicurezza/regressioni su Rust e UI
Select-String -Path src\main.rs -Pattern "to_string\(\)\.unwrap_or_default\(\)" # Deve essere 0 sui PWSTR COM (usare take_pwstr)
Select-String -Path src\updater.rs -Pattern "Command::new\(" -Context 0,1       # Ogni Command::new deve avere creation_flags(CREATE_NO_WINDOW)
Select-String -Path ui\index.html, ui\ui.js, Cargo.toml -Pattern "0\.3\."      # Versione coerente ovunque
```

### Smoke test post-build (Windows)
1. Avvia `E:\KASE\KASE.exe` e verifica che il processo resti attivo (`RAM host < 40 MB`) con le schede/preferiti migrati intatti.
2. Verifica nel profilo `%LOCALAPPDATA%\KASE.Web\` che `Chrome\` esista e che `Private\` / `CompatTcp\` vengano ripulite al riavvio.
3. Esegui uno smoke test manuale sui 3 siti più sensibili: **YouTube** (video 1080p/4K + fullscreen + `Ctrl+L`), **Discord o Google Docs** (`Ctrl+K` + login OAuth), e **un sito dietro Cloudflare / 404**.

---

## 3. Le 5 regole obbligatorie per i futuri agent prima di chiudere un aggiornamento

1. **Zero breaking changes sui profili utente**: mai spostare o rinominare le directory dati (`%LOCALAPPDATA%\KASE.Web\Chrome`, `Main`, `Extensions`) senza migrazione automatica una tantum e senza preservare schede, preferiti, cronologia e nota DPAPI.
2. **Nessuna regressione di Z-order, Focus HWND o Fullscreen**: ogni volta che un pannello/dialog/suggerimento apre su `chrome`, deve uscire dal fullscreen (`exit_fullscreen_if_active()`), nascondere la child WebView2 e chiamare `chrome.focus()`; alla chiusura deve ripristinare visibilità e focus sul tab attivo (`focus_active_surface()`).
3. **Rispetta la semantica WebView2/COM su Windows**: libera sempre ogni `PWSTR` COM con `webview2_com::take_pwstr`, imposta `CREATE_NO_WINDOW` su ogni processo figlio (`curl.exe`/`powershell.exe`), non eseguire `remove_dir_all` sincrono su directory bloccate da `msedgewebview2.exe`, e non trattare HTTP 4xx/5xx (`WebErrorStatus == 0`) o `GPU_PROCESS_EXITED` come crash fatali.
4. **Non rompere OAuth, scorciatoie web app e sicurezza IPC**: preserva `window.opener` per popup OAuth/JS espliciti, non intercettare globalmente scorciatoie usate dalle web app (`Ctrl+K`, `Ctrl+M`), mantieni `.with_browser_accelerator_keys(false)` e il controllo origine `kase.localhost` sull'IPC di `chrome`, e verifica sempre magic bytes (`PK`/`MZ`) e HTTPS nell'updater.
5. **Compilazione pulita + verifica reale prima di consegnare**: ogni aggiornamento deve compilare con `cargo build --release --offline` a **0 errori e 0 warning**, avere la versione allineata in `Cargo.toml`, `ui/index.html` e `ui/ui.js`, essere copiato in `E:\KASE\` e riavviato verificando che il processo resti vivo e reattivo.
