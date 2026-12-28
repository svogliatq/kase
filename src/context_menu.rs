//! Filtri nativi per il menu contestuale WebView2 (`ContextMenuRequested`).
//!
//! - Sul chrome KASE (`attach_chrome_context_menu`): zero menu nativo Edge su Home e toolbar;
//!   nei campi editabili (`input`/`textarea`) restano solo le voci di editing essenziali.
//! - Sui tab web (`attach_tab_context_menu`): allowlist pulita in stile Brave, con rimozione
//!   di separatori orfani, iniziali, finali e consecutivi.

#[cfg(target_os = "windows")]
mod imp {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2, ICoreWebView2ContextMenuItemCollection, ICoreWebView2_11,
        COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND, COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SEPARATOR,
    };
    use webview2_com::{take_pwstr, ContextMenuRequestedEventHandler};
    use windows::core::{Interface, BOOL, PWSTR};

    const EDITABLE_ALLOWED: &[&str] = &[
        "undo",
        "redo",
        "cut",
        "copy",
        "paste",
        "pasteAndMatchStyle",
        "delete",
        "selectAll",
    ];

    const BRAVE_STYLE_ALLOWED: &[&str] = &[
        // Navigazione
        "back",
        "forward",
        "reload",
        // Pagina
        "saveAs",
        "print",
        "viewSource",
        "inspectElement",
        // Link
        "openLinkInNewWindow",
        "copyLinkLocation",
        "saveLinkAs",
        // Immagini
        "openImageInNewWindow",
        "copyImage",
        "copyImageLocation",
        "saveImageAs",
        // Media
        "saveMediaAs",
        "copyMediaLocation",
        "loop",
        "showControls",
        "pictureInPicture",
        "mute",
        // Editing / selezione
        "undo",
        "redo",
        "cut",
        "copy",
        "paste",
        "pasteAndMatchStyle",
        "delete",
        "selectAll",
        // Frame
        "reloadFrame",
        "viewFrameSource",
    ];

    fn is_allowed_editable(name: &str) -> bool {
        EDITABLE_ALLOWED
            .iter()
            .any(|item| item.eq_ignore_ascii_case(name))
    }

    fn is_allowed_brave_style(name: &str) -> bool {
        BRAVE_STYLE_ALLOWED
            .iter()
            .any(|item| item.eq_ignore_ascii_case(name))
    }

    unsafe fn is_separator(items: &ICoreWebView2ContextMenuItemCollection, index: u32) -> bool {
        let Ok(item) = items.GetValueAtIndex(index) else {
            return false;
        };
        let mut kind = COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND::default();
        item.Kind(&mut kind).is_ok() && kind == COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SEPARATOR
    }

    unsafe fn filter_items(
        items: &ICoreWebView2ContextMenuItemCollection,
        allow: fn(&str) -> bool,
    ) {
        let mut count = 0u32;
        if items.Count(&mut count).is_err() || count == 0 {
            return;
        }

        // Passaggio 1: filtra le voci non ammesse iterando dall'ultima alla prima.
        for i in (0..count).rev() {
            let Ok(item) = items.GetValueAtIndex(i) else {
                continue;
            };
            let mut kind = COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND::default();
            if item.Kind(&mut kind).is_ok() && kind == COREWEBVIEW2_CONTEXT_MENU_ITEM_KIND_SEPARATOR
            {
                continue;
            }
            let mut pwstr = PWSTR::null();
            let name = if item.Name(&mut pwstr).is_ok() {
                take_pwstr(pwstr)
            } else {
                String::new()
            };
            if !allow(&name) {
                let _ = items.RemoveValueAtIndex(i);
            }
        }

        // Passaggio 2: rimuovi separatori in coda, consecutivi e in testa.
        let mut remaining = 0u32;
        if items.Count(&mut remaining).is_err() || remaining == 0 {
            return;
        }
        let mut last_kept_was_sep = true;
        for i in (0..remaining).rev() {
            if is_separator(items, i) {
                if last_kept_was_sep {
                    let _ = items.RemoveValueAtIndex(i);
                } else {
                    last_kept_was_sep = true;
                }
            } else {
                last_kept_was_sep = false;
            }
        }
        loop {
            let mut rem = 0u32;
            if items.Count(&mut rem).is_err() || rem == 0 {
                break;
            }
            if is_separator(items, 0) {
                if items.RemoveValueAtIndex(0).is_err() {
                    break;
                }
            } else {
                break;
            }
        }
    }

    pub fn attach_chrome_context_menu(webview: &ICoreWebView2) {
        let Ok(wv11) = webview.cast::<ICoreWebView2_11>() else {
            return;
        };
        let handler = ContextMenuRequestedEventHandler::create(Box::new(|_sender, args| {
            let Some(args) = args else {
                return Ok(());
            };
            unsafe {
                let Ok(target) = args.ContextMenuTarget() else {
                    let _ = args.SetHandled(true);
                    return Ok(());
                };
                let mut editable = BOOL::default();
                if target.IsEditable(&mut editable).is_err() || !editable.as_bool() {
                    let _ = args.SetHandled(true);
                    return Ok(());
                }
                if let Ok(items) = args.MenuItems() {
                    filter_items(&items, is_allowed_editable);
                    let mut count = 0u32;
                    if items.Count(&mut count).is_err() || count == 0 {
                        let _ = args.SetHandled(true);
                    }
                } else {
                    let _ = args.SetHandled(true);
                }
            }
            Ok(())
        }));
        let mut token = 0i64;
        unsafe {
            let _ = wv11.add_ContextMenuRequested(&handler, &mut token);
        }
    }

    pub fn attach_tab_context_menu(webview: &ICoreWebView2) {
        let Ok(wv11) = webview.cast::<ICoreWebView2_11>() else {
            return;
        };
        let handler = ContextMenuRequestedEventHandler::create(Box::new(|_sender, args| {
            let Some(args) = args else {
                return Ok(());
            };
            unsafe {
                if let Ok(items) = args.MenuItems() {
                    filter_items(&items, is_allowed_brave_style);
                    let mut count = 0u32;
                    if items.Count(&mut count).is_err() || count == 0 {
                        let _ = args.SetHandled(true);
                    }
                } else {
                    let _ = args.SetHandled(true);
                }
            }
            Ok(())
        }));
        let mut token = 0i64;
        unsafe {
            let _ = wv11.add_ContextMenuRequested(&handler, &mut token);
        }
    }
}

#[cfg(target_os = "windows")]
pub use imp::{attach_chrome_context_menu, attach_tab_context_menu};

#[cfg(not(target_os = "windows"))]
pub fn attach_chrome_context_menu<T>(_webview: &T) {}

#[cfg(not(target_os = "windows"))]
pub fn attach_tab_context_menu<T>(_webview: &T) {}
