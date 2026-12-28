<p align="center">
  <img src="assets/kase_preview_256.png" alt="KASE Browser" width="96" />
</p>

<h1 align="center">KASE Browser</h1>

<p align="center">
  Browser leggero, veloce e minimalista per Windows scritto in <strong>Rust + WebView2</strong>.<br/>
  Zero bloat, animazioni fluide a 120–144 Hz, estensioni Chromium MV3 e ottimizzazione Zero-Lag Gaming.
</p>

---

## Funzionalità principali (`0.5.2`)

- **Host nativo in Rust (`winit` + `wry` / WebView2)**: ~22 MB di RAM host, pacchetto portabile leggero (`KASE.exe` + `ui/`), finestra borderless Windows 11 con ridimensionamento nativo sui 4 lati/angoli (`WM_NCHITTEST`), doppio clic massimizza/ripristina, angoli arrotondati e Snap Layouts.
- **Motore Overlay Nativo & Preview Live**: pillola permessi (microfono/fotocamera), Toast e suggerimenti barra indirizzi flottanti sopra qualsiasi sito o video senza mai nascondere la scheda attiva (**0% CPU/GPU a riposo**, zero `backdrop-filter`), e pannelli KASE con anteprima live della pagina sottostante (mai schermo nero).
- **Estensioni Chromium MV3**: importa e gestisci estensioni (uBlock Origin Lite, SponsorBlock, Dark Reader, Keepa, ecc.) con attivazione/rimozione live.
- **Importatore Multi-Browser Dinamico (opt-in)**: rileva automaticamente tutti i profili Chromium e Firefox presenti sul PC e importa in sicurezza preferiti, cronologia, schede aperte (lazy) ed estensioni anche con i browser aperti.
- **Zero-Lag Gaming & Risparmio RAM**: sospensione reale delle schede inattive (`TrySuspend` / `Resume`) escludendo audio in background e permessi attivi, pausa automatica delle animazioni su perdita di focus/minimizzazione, pre-warming `ICoreWebView2Environment` e rilevamento proxy per avvii e ricerche istantanee.
- **Aggiornamenti automatici in-app**: controllo silenzioso sulle GitHub Releases e aggiornamento in 1 clic senza perdere schede, preferiti, cronologia o sessioni.
- **Multilingua**: rilevamento automatico della lingua di sistema (`Italiano`, `English`, `Русский`) con cambio istantaneo senza riavvio.

---

## Download e Installazione (Windows 10/11)

1. Scarica l'ultimo pacchetto **`KASE-x.y.z.zip`** dalla pagina [**Releases**](https://github.com/svogliatq/kase/releases/latest).
2. Estrai lo `.zip` in una cartella a tua scelta (es. `C:\KASE` o `E:\KASE`).
3. Avvia **`KASE.exe`**.

> **Requisito:** Microsoft Edge WebView2 Runtime (già preinstallato su Windows 11; se assente, KASE propone automaticamente il link ufficiale Microsoft).  
> Tutti i dati utente (profili, schede, preferiti, estensioni) vengono salvati in `%LOCALAPPDATA%\KASE.Web\`, separati dall'eseguibile.

---

## Compilazione da sorgente

Requisiti: **Rust** (toolchain MSVC x64) + **Visual Studio Build Tools** (Windows SDK).

```powershell
cargo build --release
```

L'eseguibile viene generato in `target\release\kase.exe` (da affiancare alla cartella `ui/`).

---

## Roadmap

Consulta [ROADMAP.md](ROADMAP.md) per il piano completo verso la `1.0.0` e [REGRESSION_CHECK.md](REGRESSION_CHECK.md) per la checklist pre-release.
