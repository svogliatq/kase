<p align="center">
  <img src="assets/kase_preview_256.png" alt="KASE Browser" width="96" />
</p>

<h1 align="center">KASE Browser</h1>

<p align="center">
  Browser leggero, veloce e minimalista per Windows scritto in <strong>Rust + WebView2</strong>.<br/>
  Zero bloat, animazioni fluide a 120–144 Hz, estensioni Chromium MV3 e ottimizzazione Zero-Lag Gaming.
</p>

---

## Funzionalità principali (`0.7.1`)

- **Identità Home `Centro Minimal OLED` & Personalizzazione (`Personalizza`)**:
  - Profilo predefinito **`Centro Minimal OLED`** (`#000000` reale, zero caricamento di `luna.webp` all'avvio); **Luna** (con 4 outfit) resta selezionabile come opzione secondaria in **Personalizza → Home**, insieme a **Immagine personalizzata** (con oscuramento regolabile) e **Colore / Gradiente** (incluso **6° slot colore live** salvabile), **Posizione Home** (*Centro*, *Destra*, *Sinistra Mirror*) e **Dimensione blocco Home** (`Auto` o manuale).
  - **Barra di ricerca KASE** con raggi `17 px`, icona motore attiva, badge cliccabile **`Ctrl+K`** e **mini bangs locali live** (`!yt`, `!gh`, `!w`, `!r`, `!g`, `!ddg`, `!mdn`, `!tr`, `!maps`) con chip destinazione e risoluzione sicura `https://`.
  - **Bianco e Nero ↔ Modalità Colore** con selettore colore personalizzato (`#HEX`, riquadro 2D + barra arcobaleno, contrasto testo automatico, *Tinta barre e pannelli* e sync reale sull'overlay) + **Nero puro OLED (`#000000`)** persistito anche a livello Win32/WebView2.
  - **Siti rapidi (`#quick`) fino a 10 collegamenti (`5×2`)**: default internazionali (*YouTube*, *GitHub*, *Reddit*, *Wikipedia*), **drag-and-swap fluido 1-a-1** (Pointer Events + FLIP + compensazione scala), **toast *"Rimosso — Annulla"*** per ripristinare subito un sito nella posizione originale, icone personalizzate (*Automatica*, *Immagine* ≤ 96×96, *Testo / Emoji*) e visualizzazione nitida anti-sfocatura per favicon `16×16`.
  - **Chrome Bar & `kase://updates` KASE**: linea attiva `2 px` `--accent` sulle schede, chip **KASE Shield** integrato nella barra indirizzi, pagina **Aggiornamenti** con **occhi vettoriali KASE** adattivi a OLED/sfondo chiaro (drop-in ready per futuri personaggi) e barra di stato compatta.
  - **8 font offline condivisi** (incluso *Fluid* calibrato con `Segoe Script`) per **Orologio** e **Testo fluttuante** (draggabile e bloccabile).
  - Sezioni dedicate e chiare (**Home**, **Aspetto**, **Animazioni**) con note di stato contestuali e reset mirati su `Centro Minimal OLED` che preservano i dati creati a mano (siti rapidi, 6° slot colore, testo fluttuante e `custom_bg.webp`).
- **Favicon Native & Cache Locale Privacy-First**: acquisizione nativa via `ICoreWebView2_15` senza alcuna richiesta di rete esterna, cache locale su disco (LRU, protezione anti-downgrade, esclusione assoluta di *Incognito* e *Cronologia in memoria*, solo raster sicuri).
- **KASE Shield nativo in Rust**: filtro rete `WebResourceRequested` prima del download per ads, tracker, popunder e redirect cross-domain; guardia anti-popup, blocco cookie di terze parti, occultamento leggero banner cookie, pulizia parametri traccianti URL (nel rispetto delle eccezioni per-scheda *Incognito*), Referrer pulito e anti-fingerprinting conservativo; icona Scudo con contatore live, toggle rapido per dominio e 3 livelli (*Disattivato* / *Standard* / *Aggressivo*).
- **Performance Engine & Zero-Lag Gaming**: eseguibile standalone **single-file (`KASE.exe`)** con UI e asset incorporati (`include_bytes!`), Tab Sleeping e Tab Discarding configurabili con eccezioni per audio attivo e domini esclusi, unico `WebView2 Manager` condiviso, pausa animazioni fuori focus (`~0%` CPU/GPU), zero flash bianco all'avvio e apertura **KASE Fluid**.
- **Produttività & Daily Driver**: **Command Palette (`Ctrl+K`)** e ricerca schede unificata (`Ctrl+Shift+A`), popover **Download** compatto, **Omnibox** intelligente con suggerimenti locali, **Backup / Ripristino JSON** + importazione `bookmarks.html` e protezione anti-perdita sessione.
- **Estensioni Chromium MV3 & Importatore Multi-Browser**: gestione estensioni live e importazione opt-in di preferiti, cronologia, schede (lazy) ed estensioni da browser locali.
- **Aggiornamenti automatici in-app**: controllo silenzioso sulle GitHub Releases e aggiornamento in 1 clic con verifica obbligatoria SHA-256.
- **Multilingua**: rilevamento automatico (`Italiano`, `English`, `Русский`) con cambio istantaneo senza riavvio.

---

## Download e Installazione (Windows 10/11)

1. Scarica l'ultimo pacchetto **`KASE-v0.7.1-win64.zip`** dalla pagina [**Releases**](https://github.com/svogliatq/kase/releases/latest).
2. Estrai **`KASE.exe`** in una cartella a tua scelta (es. `C:\KASE` o `E:\KASE`).
3. Avvia **`KASE.exe`** (tutti gli asset dell'interfaccia sono incorporati nell'eseguibile).

> **Requisito:** WebView2 Runtime (già preinstallato su Windows 11; se assente, KASE propone automaticamente il link ufficiale di installazione).  
> Tutti i dati utente (profili, schede, preferiti, estensioni) vengono salvati in `%LOCALAPPDATA%\KASE.Web\`, separati dall'eseguibile.

---

## Compilazione da sorgente

Requisiti: **Rust** (toolchain MSVC x64) + **Visual Studio Build Tools** (Windows SDK).

```powershell
cargo build --release
```

L'eseguibile standalone viene generato in `target\release\kase.exe`.

---

## Roadmap

Consulta [ROADMAP.md](ROADMAP.md) per il piano completo verso la `1.0.0` e [REGRESSION_CHECK.md](REGRESSION_CHECK.md) per la checklist pre-release.
