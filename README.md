<p align="center">
  <img src="assets/kase_preview_256.png" alt="KASE Browser" width="96" />
</p>

<h1 align="center">KASE Browser</h1>

<p align="center">
  Browser leggero, veloce e minimalista per Windows scritto in <strong>Rust + WebView2</strong>.<br/>
  Zero bloat, animazioni fluide a 120–144 Hz, estensioni Chromium MV3 e ottimizzazione Zero-Lag Gaming.
</p>

---

## Funzionalità principali (`0.6.0`)

- **KASE Shield nativo in Rust**: filtro rete `WebResourceRequested` prima del download per ads, tracker, popunder e telemetria; guardia anti-popup e anti-redirect cross-domain (focus anti-casinò/streaming); filtro cosmetico leggero su banner e player video; blocco cookie di terze parti, occultamento leggero banner cookie, URL query stripping (`utm_*`, `fbclid`, `gclid`, `msclkid`, ecc.), Referrer `strict-origin-when-cross-origin` e anti-fingerprinting conservativo; icona Scudo in barra indirizzi con contatore live, toggle rapido per dominio e 3 livelli (*Disattivato* / *Standard* / *Aggressivo*).
- **Performance Engine & Zero-Lag Gaming**: Tab Sleeping e Tab Discarding configurabili con eccezioni per audio attivo e domini esclusi, tetto cache disco/media con pulizia cache volatili alla chiusura, unico `WebView2 Manager` condiviso, pausa automatica delle animazioni fuori focus (`~0%` CPU/GPU) e stabilità testo **KASE Fluid**.
- **Host nativo in Rust (`winit` + `wry` / WebView2)**: ~22 MB di RAM host, pacchetto portabile leggero (`KASE.exe` + `ui/`), finestra borderless Windows 11 con ridimensionamento nativo sui 4 lati/angoli (`WM_NCHITTEST`), doppio clic massimizza/ripristina, angoli arrotondati e Snap Layouts.
- **Motore Overlay Nativo & Preview Live**: pillola permessi (microfono/fotocamera), Toast e suggerimenti barra indirizzi flottanti sopra qualsiasi sito o video senza mai nascondere la scheda attiva (**0% CPU/GPU a riposo**, zero `backdrop-filter`), e pannelli KASE con anteprima live della pagina sottostante (mai schermo nero).
- **Estensioni Chromium MV3**: importa e gestisci estensioni (ad-blocker, temi scuri e script di pagina) con attivazione/rimozione live.
- **Importatore Multi-Browser Dinamico (opt-in)**: rileva automaticamente i profili dei browser locali installati sul PC e importa in sicurezza preferiti, cronologia, schede aperte (lazy) ed estensioni anche con i browser aperti.
- **Aggiornamenti automatici in-app**: controllo silenzioso sulle GitHub Releases e aggiornamento in 1 clic senza perdere schede, preferiti, cronologia o sessioni.
- **Multilingua**: rilevamento automatico della lingua di sistema (`Italiano`, `English`, `Русский`) con cambio istantaneo senza riavvio.

---

## Download e Installazione (Windows 10/11)

1. Scarica l'ultimo pacchetto **`KASE-x.y.z.zip`** dalla pagina [**Releases**](https://github.com/svogliatq/kase/releases/latest).
2. Estrai lo `.zip` in una cartella a tua scelta (es. `C:\KASE` o `E:\KASE`).
3. Avvia **`KASE.exe`**.

> **Requisito:** WebView2 Runtime (già preinstallato su Windows 11; se assente, KASE propone automaticamente il link ufficiale di installazione).  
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
