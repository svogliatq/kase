# ARKION 0.3.4 — Edizione Italiana + Host Rust (WebView2)

Progetto pulito generato a partire dall'analisi di `ARKION-Setup.exe` (0.3.4), **senza alterare l'eseguibile originale né eludere i suoi controlli SHA-256 integrati**.

## Cosa contiene questo progetto

- `ui/` — Interfaccia grafica originale ARKION 0.3.4 **tradotta integralmente in italiano** (con **English** e **Русский** selezionabili in tempo reale da *Personalizza → Lingua dell'interfaccia*) e micro-ottimizzata senza alterare il design né la fisica delle animazioni:
  - `ui/index.html` — Struttura HTML in italiano (`lang="it"`).
  - `ui/ui.js` — Tutte le 470 stringhe di interfaccia tradotte, scorciatoia `!w` su `it.wikipedia.org`, suggerimenti offline italiani, date/mesi/formati `it-IT`, ricerca impostazioni con parole chiave italiane, fix tooltip chiusura (`#exit`), compatibilità ponte IPC sia per WebView2 diretto sia per Rust `wry`.
  - `ui/scene.js` — Animazioni Canvas 2D dei capelli, battito di ciglia e pioggia di meteore identiche all'originale, con cache dei `Path2D` statici delle ciglia e curve dirette Canvas 2D (zero allocazioni `Path2D` per frame durante il rendering!).
  - `ui/style.css` — Stile ed easing originali al 100%, più piccolo rifinimento per etichette italiane più lunghe e `contain: layout style` su `#visual` e `#meteors`.
  - `ui/luna.png`, `ui/mark.svg`, `ui/word.svg` — Asset originali intatti.
- `Cargo.toml` e `src/main.rs` — Host nativo **in Rust** basato su `winit` + `wry` (**Microsoft Edge WebView2**), senza Electron e con rendering GPU accelerato.

## Funzionalità dell'host Rust attualmente implementate vs da completare

Già implementate in `src/main.rs`:
- Finestra borderless nativa (trascinamento, riduci a icona, ingrandisci, chiudi).
- Protocollo locale `arkion://localhost/` con protezione da path traversal.
- Schede web come WebView2 figli nativi (profilo normale + profilo incognito + profilo `[TCP]` con `--disable-quic`).
- Ponte IPC bidirezionale compatibile con `ui/ui.js` (`go`, `private`, `compat`, `activate`, `close`, `back`, `next`, `reload`, `stop`, `zoom`, `mute`, `panel-box`, `panel-close`, `hintbox`, `https-on/off`, `protect-*`, `clear`, impostazioni Windows).

Estensioni Win32 opzionali non ancora collegate nell'host Rust:
- Icona nella tray di Windows e avvio automatico.
- Nota protetta cifrata con Windows DPAPI (`ARKION-note.dat`).
- Gestore download nativo (`Ctrl+J`).
- Mini-player YouTube floating dedicato.

## Come compilare su Windows (richiede Rust + MSVC Build Tools)

Al momento su questo PC risultano installati **WebView2 Runtime**, **.NET** e **Python**, ma **non** `rustup`/`cargo` né i **Visual Studio C++ Build Tools**.

Per compilare `arkion-it.exe`:

```powershell
# 1. Installa Rust (rustup) e Visual Studio Build Tools (Desktop C++)
winget install Rustlang.Rustup
winget install Microsoft.VisualStudio.2022.BuildTools --override "--add Microsoft.VisualStudio.Workload.VCTools --includeRecommended --passive"

# 2. Compila in modalità release (ottimizzata con LTO)
cd C:\Users\andre\.gemini\antigravity\scratch\arkion-it-rust
cargo build --release
```

L'eseguibile verrà creato in `target\release\arkion-it.exe` (tieni la cartella `ui\` accanto all'eseguibile).
