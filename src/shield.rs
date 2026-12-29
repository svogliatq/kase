//! KASE Shield — motore nativo anti-ads, anti-tracker, anti-redirect, privacy e anti-fingerprinting.
//!
//! Progettato per zero dipendenze esterne, lookup in memoria a bassa latenza e 0 `.unwrap()`/`.expect()`.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicU64, AtomicU8, Ordering};
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde_json::{json, Value};
use webview2_com::Microsoft::Web::WebView2::Win32::{
    ICoreWebView2, ICoreWebView2Environment, COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
    COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT,
};
use webview2_com::{
    take_pwstr, AddScriptToExecuteOnDocumentCreatedCompletedHandler,
    WebResourceRequestedEventHandler,
};
use windows::core::{HSTRING, PCWSTR, PWSTR};

use crate::config::{self, AppConfig};

#[derive(Clone, Debug)]
pub struct ShieldSettings {
    pub level: u8, // 0 = Disattivato, 1 = Standard, 2 = Aggressivo
    pub block_3p_cookies: bool,
    pub hide_cookie_banners: bool,
    pub strip_tracking_params: bool,
    pub anti_fingerprint: bool,
    pub excluded_domains: HashSet<String>,
}

impl ShieldSettings {
    pub fn from_config(cfg: &AppConfig) -> Self {
        Self {
            level: cfg.shield_level.min(2),
            block_3p_cookies: cfg.block_3p_cookies,
            hide_cookie_banners: cfg.hide_cookie_banners,
            strip_tracking_params: cfg.strip_tracking_params,
            anti_fingerprint: cfg.anti_fingerprint,
            excluded_domains: cfg.shield_exceptions.iter().cloned().collect(),
        }
    }

    pub fn is_excluded(&self, host: &str) -> bool {
        is_host_excluded_set(&self.excluded_domains, host)
    }

    pub fn to_json(&self, total_blocked: u64) -> Value {
        let mut list: Vec<&String> = self.excluded_domains.iter().collect();
        list.sort();
        json!({
            "level": self.level,
            "block3pCookies": self.block_3p_cookies,
            "hideCookieBanners": self.hide_cookie_banners,
            "stripTrackingParams": self.strip_tracking_params,
            "antiFingerprint": self.anti_fingerprint,
            "exceptions": list,
            "totalBlocked": total_blocked
        })
    }
}

pub struct ShieldEngine {
    settings: RwLock<ShieldSettings>,
    level_fast: AtomicU8,
    tab_hosts: RwLock<HashMap<u64, String>>,
    tab_private: RwLock<HashMap<u64, bool>>,
    private_excluded: RwLock<HashMap<u64, HashSet<String>>>,
    tab_counts: Mutex<HashMap<u64, u64>>,
    last_emit: Mutex<HashMap<u64, Instant>>,
    total_blocked: AtomicU64,
    session_seed: u32,
    private_seed_seq: AtomicU64,
}

fn is_host_excluded_set(set: &HashSet<String>, host: &str) -> bool {
    let norm = normalize_host_fast(host);
    if norm.is_empty() || set.is_empty() {
        return false;
    }
    if set.contains(norm) {
        return true;
    }
    let mut cur = norm;
    while let Some((_, rest)) = cur.split_once('.') {
        if set.contains(rest) {
            return true;
        }
        cur = rest;
    }
    false
}

fn h_star() -> &'static HSTRING {
    static H: OnceLock<HSTRING> = OnceLock::new();
    H.get_or_init(|| HSTRING::from("*"))
}

fn h_cookie() -> &'static HSTRING {
    static H: OnceLock<HSTRING> = OnceLock::new();
    H.get_or_init(|| HSTRING::from("Cookie"))
}

fn h_referer() -> &'static HSTRING {
    static H: OnceLock<HSTRING> = OnceLock::new();
    H.get_or_init(|| HSTRING::from("Referer"))
}

fn h_sec_fetch_dest() -> &'static HSTRING {
    static H: OnceLock<HSTRING> = OnceLock::new();
    H.get_or_init(|| HSTRING::from("Sec-Fetch-Dest"))
}

fn h_block_reason() -> &'static HSTRING {
    static H: OnceLock<HSTRING> = OnceLock::new();
    H.get_or_init(|| HSTRING::from("Blocked by KASE Shield"))
}

fn h_block_headers() -> &'static HSTRING {
    static H: OnceLock<HSTRING> = OnceLock::new();
    H.get_or_init(|| HSTRING::from("Content-Type: text/plain\r\nCache-Control: no-store"))
}

impl ShieldEngine {
    pub fn new(cfg: &AppConfig) -> Arc<Self> {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.subsec_nanos())
            .unwrap_or(0x5A17_C0DE);
        let pid = std::process::id();
        let seed = (nanos ^ pid.wrapping_mul(0x9E37_79B9)) | 1;
        let initial_level = cfg.shield_level.min(2);
        Arc::new(Self {
            settings: RwLock::new(ShieldSettings::from_config(cfg)),
            level_fast: AtomicU8::new(initial_level),
            tab_hosts: RwLock::new(HashMap::new()),
            tab_private: RwLock::new(HashMap::new()),
            private_excluded: RwLock::new(HashMap::new()),
            tab_counts: Mutex::new(HashMap::new()),
            last_emit: Mutex::new(HashMap::new()),
            total_blocked: AtomicU64::new(cfg.shield_total_blocked),
            session_seed: seed,
            private_seed_seq: AtomicU64::new(1),
        })
    }

    pub fn snapshot(&self) -> ShieldSettings {
        self.settings
            .read()
            .map(|g| g.clone())
            .unwrap_or_else(|e| e.into_inner().clone())
    }

    pub fn total_blocked(&self) -> u64 {
        self.total_blocked.load(Ordering::Relaxed)
    }

    pub fn tab_blocked(&self, tab_id: u64) -> u64 {
        self.tab_counts
            .lock()
            .ok()
            .and_then(|m| m.get(&tab_id).copied())
            .unwrap_or(0)
    }

    pub fn update_from_config(&self, cfg: &AppConfig) {
        self.level_fast
            .store(cfg.shield_level.min(2), Ordering::Relaxed);
        if let Ok(mut g) = self.settings.write() {
            *g = ShieldSettings::from_config(cfg);
        }
    }

    pub fn register_tab(&self, tab_id: u64, is_private: bool) {
        if let Ok(mut m) = self.tab_private.write() {
            m.insert(tab_id, is_private);
        }
    }

    pub fn is_tab_private(&self, tab_id: u64) -> bool {
        self.tab_private
            .read()
            .ok()
            .and_then(|m| m.get(&tab_id).copied())
            .unwrap_or(false)
    }

    pub fn toggle_private_site_exception(&self, tab_id: u64, raw_host: &str) -> Option<(String, bool)> {
        let domain = config::normalize_domain(raw_host)?;
        let mut map = self.private_excluded.write().ok()?;
        let set = map.entry(tab_id).or_default();
        let is_currently_excluded = is_host_excluded_set(set, &domain);
        let now_excluded = if is_currently_excluded {
            set.retain(|ex| domain != *ex && !domain.ends_with(&format!(".{ex}")));
            false
        } else {
            if set.len() < 128 {
                set.insert(domain.clone());
            }
            true
        };
        Some((domain, now_excluded))
    }

    fn is_private_excluded(&self, tab_id: u64, host: &str) -> bool {
        if !self.is_tab_private(tab_id) {
            return false;
        }
        self.private_excluded
            .read()
            .ok()
            .and_then(|m| m.get(&tab_id).map(|set| is_host_excluded_set(set, host)))
            .unwrap_or(false)
    }

    pub fn check_request_policy(&self, tab_id: u64, page_host: &str) -> Option<(u8, bool)> {
        if self.level_fast.load(Ordering::Relaxed) == 0 {
            return None;
        }
        if self.is_private_excluded(tab_id, page_host) {
            return None;
        }
        let guard = self.settings.read().ok()?;
        if guard.level == 0 || is_host_excluded_set(&guard.excluded_domains, page_host) {
            return None;
        }
        Some((guard.level, guard.block_3p_cookies))
    }

    fn next_private_seed(&self, tab_id: u64) -> u32 {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.subsec_nanos() as u64)
            .unwrap_or(0xA5A5_5A5A);
        let seq = self.private_seed_seq.fetch_add(1, Ordering::Relaxed);
        let mix = nanos
            ^ tab_id.wrapping_mul(0x9E37_79B9_7F4A_7C15)
            ^ seq.wrapping_mul(0xBF58_476D_1CE4_E5B9);
        ((mix ^ (mix >> 32)) as u32) | 1
    }

    pub fn set_tab_url(&self, tab_id: u64, url: &str) {
        let host = extract_host(url).unwrap_or_default();
        let changed = if let Ok(mut map) = self.tab_hosts.write() {
            let prev = map.insert(tab_id, host.clone());
            prev.as_deref() != Some(host.as_str())
        } else {
            false
        };
        if changed {
            if let Ok(mut counts) = self.tab_counts.lock() {
                counts.insert(tab_id, 0);
            }
        }
    }

    pub fn tab_host(&self, tab_id: u64) -> String {
        self.tab_hosts
            .read()
            .ok()
            .and_then(|m| m.get(&tab_id).cloned())
            .unwrap_or_default()
    }

    pub fn remove_tab(&self, tab_id: u64) {
        if let Ok(mut m) = self.tab_hosts.write() {
            m.remove(&tab_id);
        }
        if let Ok(mut m) = self.tab_private.write() {
            m.remove(&tab_id);
        }
        if let Ok(mut m) = self.private_excluded.write() {
            m.remove(&tab_id);
        }
        if let Ok(mut m) = self.tab_counts.lock() {
            m.remove(&tab_id);
        }
        if let Ok(mut m) = self.last_emit.lock() {
            m.remove(&tab_id);
        }
    }

    pub fn record_block(&self, tab_id: u64) -> (u64, u64, bool) {
        let total = if self.is_tab_private(tab_id) {
            self.total_blocked.load(Ordering::Relaxed)
        } else {
            self.total_blocked.fetch_add(1, Ordering::Relaxed) + 1
        };
        let tab_count = if let Ok(mut m) = self.tab_counts.lock() {
            let e = m.entry(tab_id).or_insert(0);
            *e += 1;
            *e
        } else {
            1
        };
        let should_emit = if let Ok(mut m) = self.last_emit.lock() {
            let now = Instant::now();
            match m.get(&tab_id) {
                Some(prev) if now.duration_since(*prev) < Duration::from_millis(220) => false,
                _ => {
                    m.insert(tab_id, now);
                    true
                }
            }
        } else {
            true
        };
        (tab_count, total, should_emit)
    }

    pub fn toggle_site_exception(&self, raw_host: &str) -> Option<(String, bool)> {
        let domain = config::normalize_domain(raw_host)?;
        let mut g = self.settings.write().ok()?;
        let is_currently_excluded = is_host_excluded_set(&g.excluded_domains, &domain);
        let now_excluded = if is_currently_excluded {
            g.excluded_domains
                .retain(|ex| domain != *ex && !domain.ends_with(&format!(".{ex}")));
            false
        } else {
            if g.excluded_domains.len() < 256 {
                g.excluded_domains.insert(domain.clone());
            }
            true
        };
        Some((domain, now_excluded))
    }

    pub fn is_active_for_host_tab(&self, tab_id: u64, host: &str) -> (bool, u8) {
        if self.level_fast.load(Ordering::Relaxed) == 0 {
            return (false, 0);
        }
        if self.is_private_excluded(tab_id, host) {
            return (false, self.level_fast.load(Ordering::Relaxed));
        }
        self.is_active_for_host(host)
    }

    pub fn is_active_for_host(&self, host: &str) -> (bool, u8) {
        if self.level_fast.load(Ordering::Relaxed) == 0 {
            return (false, 0);
        }
        let Ok(guard) = self.settings.read() else {
            return (false, 0);
        };
        if guard.level == 0 || is_host_excluded_set(&guard.excluded_domains, host) {
            (false, guard.level)
        } else {
            (true, guard.level)
        }
    }

    pub fn should_block_popup(&self, tab_id: u64, target_url: &str, is_js_popup: bool) -> bool {
        let source_host = self.tab_host(tab_id);
        let (active, level) = self.is_active_for_host_tab(tab_id, &source_host);
        if !active {
            return false;
        }
        let Some(target_host) = extract_host(target_url) else {
            return false;
        };
        if is_auth_or_captcha_host(&target_host) {
            return false;
        }
        // Blocca sempre popunder, circuiti casino/streaming redirect e domini pubblicitari noti
        if host_matches_list(&target_host, POPUNDER_CASINO_HOSTS)
            || host_matches_list(&target_host, AD_TRACKER_HOSTS)
        {
            return true;
        }
        let cross_site = !source_host.is_empty()
            && registrable_domain(&source_host) != registrable_domain(&target_host);
        if level >= 2 && cross_site && is_js_popup {
            return true;
        }
        if cross_site && has_popunder_path(target_url) {
            return true;
        }
        false
    }

    pub fn should_block_redirect(&self, tab_id: u64, target_url: &str) -> bool {
        let source_host = self.tab_host(tab_id);
        let (active, level) = self.is_active_for_host_tab(tab_id, &source_host);
        if !active || source_host.is_empty() {
            return false;
        }
        let Some(target_host) = extract_host(target_url) else {
            return false;
        };
        if is_auth_or_captcha_host(&target_host) {
            return false;
        }
        let cross_site = registrable_domain(&source_host) != registrable_domain(&target_host);
        if !cross_site {
            return false;
        }
        if host_matches_list(&target_host, POPUNDER_CASINO_HOSTS) {
            return true;
        }
        if level >= 2 && host_matches_list(&target_host, AD_TRACKER_HOSTS) {
            return true;
        }
        false
    }

    pub fn strip_url_if_enabled(&self, url: &str) -> Option<String> {
        let s = self.snapshot();
        if s.level == 0 || !s.strip_tracking_params {
            return None;
        }
        if let Some(host) = extract_host(url) {
            if s.is_excluded(&host) {
                return None;
            }
        }
        strip_tracking_url(url)
    }

    pub fn strip_url_for_tab(&self, tab_id: u64, url: &str) -> Option<String> {
        if self.level_fast.load(Ordering::Relaxed) == 0 {
            return None;
        }
        let s = self.settings.read().ok()?;
        if s.level == 0 || !s.strip_tracking_params {
            return None;
        }
        if let Some(host) = extract_host(url) {
            if self.is_private_excluded(tab_id, &host) || s.is_excluded(&host) {
                return None;
            }
        }
        strip_tracking_url(url)
    }

    pub fn build_document_start_script(&self, tab_id: u64, is_private: bool) -> String {
        let s = self.snapshot();
        let mut excluded: Vec<String> = s.excluded_domains.iter().cloned().collect();
        if is_private {
            if let Ok(map) = self.private_excluded.read() {
                if let Some(priv_set) = map.get(&tab_id) {
                    for d in priv_set {
                        if !excluded.iter().any(|x| x == d) {
                            excluded.push(d.clone());
                        }
                    }
                }
            }
        }
        let excluded_json = serde_json::to_string(&excluded).unwrap_or_else(|_| "[]".to_string());
        let seed = if is_private {
            self.next_private_seed(tab_id)
        } else {
            self.session_seed
        };
        format!(
            r#"(function(){{
'use strict';
if(window.__kaseShieldInit)return;
window.__kaseShieldInit=true;
const CFG={{level:{level},banners:{banners},antiFp:{anti_fp},seed:{seed},excluded:{excluded}}};
const host=(location.hostname||'').toLowerCase().replace(/^www\./,'');
if(!host||location.protocol==='kase:'||location.protocol==='about:'||CFG.level===0)return;
for(let i=0;i<CFG.excluded.length;i++){{const ex=CFG.excluded[i];if(host===ex||host.endsWith('.'+ex))return;}}
const BLOCK_RE=/(^|\.)(doubleclick\.net|googlesyndication\.com|googleadservices\.com|adnxs\.com|criteo\.(com|net)|outbrain\.com|taboola\.com|popads\.net|popcash\.net|propellerads\.com|propellerclick\.com|exoclick\.com|exosrv\.com|juicyads\.com|trafficjunky\.net|adsterra\.com|highcpmgate\.com|effectivegatecpm\.com|profitableratecpm\.com|clickadu\.com|hilltopads\.net|admaven\.com|monetag\.com|galaksion\.com|onclickalgo\.com|onclickmax\.com|onclasrv\.com|realsrv\.com|tsyndicate\.com|magsrv\.com|mgid\.com|revcontent\.com|scorecardresearch\.com|quantserve\.com|hotjar\.com|clarity\.ms|mixpanel\.com|segment\.(io|com)|amplitude\.com|1xbet\.com|melbet\.com|mostbet\.com|22bet\.com|vavada\.com)$/i;
const PATH_RE=/\/(pagead|adserver|popunder|pop\.js|vast\.xml|vpaid|prebid|beacon|telemetry|g\/collect|j\/collect)\b/i;
function isBlockedUrl(u){{
  try{{
    const p=new URL(u,location.href);
    const h=p.hostname.toLowerCase();
    if(BLOCK_RE.test(h))return true;
    if(h!==location.hostname.toLowerCase()&&PATH_RE.test(p.pathname+p.search))return true;
  }}catch(_e){{}}
  return false;
}}
// 1. Guardia anti-popup / anti-redirect su window.open
let lastGesture=0;
const markGesture=()=>{{lastGesture=Date.now();}};
window.addEventListener('pointerdown',markGesture,{{capture:true,passive:true}});
window.addEventListener('keydown',markGesture,{{capture:true,passive:true}});
const origOpen=window.open;
if(typeof origOpen==='function'){{
  window.open=function(u,t,f){{
    const urlStr=typeof u==='string'?u:'';
    if(urlStr&&isBlockedUrl(urlStr))return null;
    const recent=(Date.now()-lastGesture)<1200;
    if(!recent&&urlStr)return null;
    if(CFG.level>=2&&urlStr){{
      try{{
        const p=new URL(urlStr,location.href);
        if(p.hostname!==location.hostname&&!/accounts\.|oauth|login|auth|sso|signin/i.test(urlStr)){{
          if(!recent)return null;
        }}
      }}catch(_e){{}}
    }}
    return origOpen.apply(this,arguments);
  }};
}}
// 2. Filtro navigator.sendBeacon verso tracker noti
if(navigator&&typeof navigator.sendBeacon==='function'){{
  const origBeacon=navigator.sendBeacon.bind(navigator);
  navigator.sendBeacon=function(url,data){{
    if(typeof url==='string'&&isBlockedUrl(url))return true;
    return origBeacon(url,data);
  }};
}}
// 3. Filtro cosmetico leggero + player video + banner cookie (zero loop continui)
const baseCss=[
  'ins.adsbygoogle,.adsbygoogle,[id^="google_ads_iframe"],[id^="div-gpt-ad"],[data-ad-slot],[data-ad-client],.ad-slot,.ad-banner,.ad-container,.sponsored-ad,.ad-wrapper',
  '.ytp-ad-overlay-container,.ytp-ad-text-overlay,#player-ads,ytd-ad-slot-renderer,ytd-promoted-sparkles-web-renderer,ytd-display-ad-renderer,ytd-banner-promo-renderer'
].join(',')+'{{display:none!important;}}';
const cookieCss=CFG.banners?[
  '#onetrust-banner-sdk,#onetrust-consent-sdk,#CybotCookiebotDialog,#CybotCookiebotDialogBodyUnderlay,.cc-window,.qc-cmp2-container,#didomi-host,.fc-consent-root,[id^="sp_message_container"],[class*="cookie-banner"],[id*="cookie-banner"],[class*="cookie-consent"],[id*="cookie-consent"]'
].join(',')+'{{display:none!important;pointer-events:none!important;}}':'';
function injectCss(){{
  if(document.getElementById('__kase_shield_css'))return;
  const st=document.createElement('style');
  st.id='__kase_shield_css';
  st.textContent=baseCss+cookieCss;
  (document.head||document.documentElement).appendChild(st);
}}
injectCss();
// Neutralizza link/overlay trasparenti trappola sopra i player video (esecuzione mirata, zero polling)
function cleanPlayerTraps(){{
  try{{
    if(CFG.banners){{
      if(document.documentElement&&getComputedStyle(document.documentElement).overflow==='hidden'){{
        if(document.querySelector('#onetrust-banner-sdk,#CybotCookiebotDialog,.qc-cmp2-container,#didomi-host,.fc-consent-root')){{
          document.documentElement.style.setProperty('overflow','auto','important');
          if(document.body)document.body.style.setProperty('overflow','auto','important');
        }}
      }}
    }}
    const videos=document.querySelectorAll('video');
    if(!videos.length)return;
    const vw=window.innerWidth||1,vh=window.innerHeight||1;
    const anchors=document.querySelectorAll('a[target="_blank"],div[style*="z-index"]');
    for(let i=0;i<anchors.length&&i<120;i++){{
      const el=anchors[i];
      if(el.querySelector('video'))continue;
      const cs=getComputedStyle(el);
      const z=parseInt(cs.zIndex,10)||0;
      if(z<50)continue;
      const r=el.getBoundingClientRect();
      const covers=(r.width*r.height)/(vw*vh);
      const invisible=parseFloat(cs.opacity)<0.05||(cs.backgroundColor==='rgba(0, 0, 0, 0)'&&(el.textContent||'').trim()==='');
      if(covers>0.45&&invisible&&(cs.position==='fixed'||cs.position==='absolute')){{
        el.style.setProperty('pointer-events','none','important');
        el.style.setProperty('display','none','important');
      }}
    }}
  }}catch(_e){{}}
}}
if(document.readyState==='loading'){{
  document.addEventListener('DOMContentLoaded',()=>{{injectCss();setTimeout(cleanPlayerTraps,350);}},{{once:true}});
}}else{{
  setTimeout(cleanPlayerTraps,250);
}}
// 4. Anti-fingerprinting conservativo deterministico (per sessione + dominio)
if(CFG.antiFp){{
  let h=CFG.seed|0;
  for(let i=0;i<host.length;i++){{h=Math.imul(h^host.charCodeAt(i),0x01000193);}}
  const noiseBit=(h&1)?1:-1;
  const noiseIdx=(Math.abs(h)%29)+1;
  try{{
    const origGetImageData=CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData=function(sx,sy,sw,sh){{
      const img=origGetImageData.apply(this,arguments);
      if(img&&img.data&&sw>=16&&sh>=16&&sw<=1024&&sh<=1024&&img.data.length>noiseIdx*4+2){{
        const p=noiseIdx*4;
        img.data[p]=Math.max(0,Math.min(255,img.data[p]+noiseBit));
      }}
      return img;
    }};
    const origToDataURL=HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL=function(){{
      if(this.width>=16&&this.height>=16&&this.width<=512&&this.height<=512){{
        try{{
          const ctx=this.getContext('2d');
          if(ctx){{
            const d=origGetImageData.call(ctx,0,0,1,1);
            d.data[0]=Math.max(0,Math.min(255,d.data[0]+noiseBit));
            ctx.putImageData(d,0,0);
          }}
        }}catch(_e){{}}
      }}
      return origToDataURL.apply(this,arguments);
    }};
  }}catch(_e){{}}
  try{{
    const touched=new WeakSet();
    const origChan=AudioBuffer.prototype.getChannelData;
    AudioBuffer.prototype.getChannelData=function(c){{
      const arr=origChan.apply(this,arguments);
      if(arr&&arr.length>8&&!touched.has(arr)){{
        touched.add(arr);
        arr[0]+=noiseBit*1e-7;
      }}
      return arr;
    }};
  }}catch(_e){{}}
  try{{
    const patchGl=proto=>{{
      if(!proto||typeof proto.getParameter!=='function')return;
      const orig=proto.getParameter;
      proto.getParameter=function(p){{
        if(p===37445)return 'Generic GPU Vendor';
        if(p===37446)return 'Generic GPU Renderer';
        return orig.apply(this,arguments);
      }};
    }};
    if(typeof WebGLRenderingContext!=='undefined')patchGl(WebGLRenderingContext.prototype);
    if(typeof WebGL2RenderingContext!=='undefined')patchGl(WebGL2RenderingContext.prototype);
  }}catch(_e){{}}
  try{{
    const hc=navigator.hardwareConcurrency||4;
    Object.defineProperty(navigator,'hardwareConcurrency',{{get:()=>hc>=8?8:4,configurable:true}});
    if('deviceMemory' in navigator){{
      Object.defineProperty(navigator,'deviceMemory',{{get:()=>8,configurable:true}});
    }}
  }}catch(_e){{}}
}}
}})();"#,
            level = s.level,
            banners = if s.hide_cookie_banners { "true" } else { "false" },
            anti_fp = if s.anti_fingerprint { "true" } else { "false" },
            seed = seed,
            excluded = excluded_json
        )
    }
}

/// Collega filtro rete (`WebResourceRequested`) e script `document_start` su una scheda WebView2.
pub fn attach_tab_shield<F>(
    tab_id: u64,
    is_private: bool,
    webview: &ICoreWebView2,
    env: Option<ICoreWebView2Environment>,
    engine: Arc<ShieldEngine>,
    script_id_slot: Arc<Mutex<Option<String>>>,
    on_block: F,
) where
    F: Fn(u64, u64, u64) + Send + Sync + 'static,
{
    engine.register_tab(tab_id, is_private);
    update_tab_document_script(tab_id, is_private, webview, &script_id_slot, &engine);

    let filter_uri = h_star();
    unsafe {
        let _ = webview.AddWebResourceRequestedFilter(
            PCWSTR(filter_uri.as_ptr()),
            COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
        );
    }

    let on_block_arc = Arc::new(on_block);
    let handler = WebResourceRequestedEventHandler::create(Box::new(move |_sender, args| {
        let Some(args) = args else {
            return Ok(());
        };
        let page_host = engine.tab_host(tab_id);
        let Some((level, block_3p_cookies)) = engine.check_request_policy(tab_id, &page_host)
        else {
            return Ok(());
        };
        unsafe {
            let Ok(req) = args.Request() else {
                return Ok(());
            };
            let mut uri_ptr = PWSTR::null();
            if req.Uri(&mut uri_ptr).is_err() || uri_ptr.is_null() {
                return Ok(());
            }
            let req_url = take_pwstr(uri_ptr);
            let Some(req_host) = extract_host(&req_url) else {
                return Ok(());
            };

            let mut ctx = COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL;
            let _ = args.ResourceContext(&mut ctx);
            let is_doc_ctx = ctx == COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT;
            let req_headers = req.Headers().ok();
            let is_top_level_doc = if is_doc_ctx {
                if let Some(ref headers) = req_headers {
                    let mut dest_ptr = PWSTR::null();
                    if headers
                        .GetHeader(PCWSTR(h_sec_fetch_dest().as_ptr()), &mut dest_ptr)
                        .is_ok()
                        && !dest_ptr.is_null()
                    {
                        let dest = take_pwstr(dest_ptr);
                        dest.eq_ignore_ascii_case("document")
                    } else {
                        page_host.is_empty() || req_host == page_host
                    }
                } else {
                    page_host.is_empty() || req_host == page_host
                }
            } else {
                false
            };
            let third_party = !page_host.is_empty()
                && registrable_domain(&page_host) != registrable_domain(&req_host);

            // 1. Blocco richieste di rete (ads, tracker, iframe pubblicitari, popunder, telemetria) prima del download
            if !is_top_level_doc && !is_auth_or_captcha_host(&req_host) {
                let mut block = host_matches_list(&req_host, AD_TRACKER_HOSTS)
                    || host_matches_list(&req_host, POPUNDER_CASINO_HOSTS);
                if !block && level >= 2 && third_party {
                    block = host_matches_list(&req_host, AGGRESSIVE_HOSTS);
                }
                if !block && third_party && has_blocked_subresource_path(&req_url, level >= 2) {
                    block = true;
                }
                if block {
                    if let Some(ref e) = env {
                        if let Ok(resp) = e.CreateWebResourceResponse(
                            None,
                            204,
                            PCWSTR(h_block_reason().as_ptr()),
                            PCWSTR(h_block_headers().as_ptr()),
                        ) {
                            let _ = args.SetResponse(&resp);
                            let (tab_c, tot_c, emit) = engine.record_block(tab_id);
                            if emit {
                                on_block_arc(tab_id, tab_c, tot_c);
                            }
                            return Ok(());
                        }
                    }
                }
            }

            // 2. Cookie di terze parti e Referrer pulito (strict-origin-when-cross-origin)
            if let Some(headers) = req_headers {
                if block_3p_cookies
                    && !is_top_level_doc
                    && third_party
                    && !is_auth_or_captcha_host(&req_host)
                {
                    let _ = headers.RemoveHeader(PCWSTR(h_cookie().as_ptr()));
                }

                let h_ref = h_referer();
                let mut ref_ptr = PWSTR::null();
                if headers
                    .GetHeader(PCWSTR(h_ref.as_ptr()), &mut ref_ptr)
                    .is_ok()
                    && !ref_ptr.is_null()
                {
                    let ref_val = take_pwstr(ref_ptr);
                    if let Some(clean_ref) = sanitize_referrer(&ref_val, &req_url) {
                        if clean_ref.is_empty() {
                            let _ = headers.RemoveHeader(PCWSTR(h_ref.as_ptr()));
                        } else if clean_ref != ref_val {
                            let val_h = HSTRING::from(clean_ref);
                            let _ = headers
                                .SetHeader(PCWSTR(h_ref.as_ptr()), PCWSTR(val_h.as_ptr()));
                        }
                    }
                }
            }
        }
        Ok(())
    }));

    let mut token = 0i64;
    unsafe {
        let _ = webview.add_WebResourceRequested(&handler, &mut token);
    }
}

/// Rimuove il precedente script `document_start` (se presente) e registra quello aggiornato.
pub fn update_tab_document_script(
    tab_id: u64,
    is_private: bool,
    webview: &ICoreWebView2,
    script_id_slot: &Arc<Mutex<Option<String>>>,
    engine: &ShieldEngine,
) {
    if let Ok(mut guard) = script_id_slot.lock() {
        if let Some(old_id) = guard.take() {
            let old_h = HSTRING::from(old_id);
            unsafe {
                let _ = webview.RemoveScriptToExecuteOnDocumentCreated(PCWSTR(old_h.as_ptr()));
            }
        }
    }
    let script = engine.build_document_start_script(tab_id, is_private);
    let script_h = HSTRING::from(script);
    let slot = script_id_slot.clone();
    let script_cb = AddScriptToExecuteOnDocumentCreatedCompletedHandler::create(Box::new(
        move |err, id| {
            if err.is_ok() && !id.is_empty() {
                if let Ok(mut guard) = slot.lock() {
                    *guard = Some(id);
                }
            }
            Ok(())
        },
    ));
    unsafe {
        let _ = webview.AddScriptToExecuteOnDocumentCreated(PCWSTR(script_h.as_ptr()), &script_cb);
    }
}

/// Rimuove i parametri di tracciamento noti da un URL HTTP/HTTPS senza alterare i parametri legittimi.
pub fn strip_tracking_url(url: &str) -> Option<String> {
    if !(url.starts_with("http://") || url.starts_with("https://")) {
        return None;
    }
    let q_idx = url.find('?')?;
    let base = &url[..q_idx];
    let after_q = &url[q_idx + 1..];
    let (query, frag) = match after_q.find('#') {
        Some(f) => (&after_q[..f], &after_q[f..]),
        None => (after_q, ""),
    };
    if query.is_empty() {
        return None;
    }
    // Non toccare endpoint OAuth/SSO/login
    let lower_base = base.to_ascii_lowercase();
    if lower_base.contains("/oauth")
        || lower_base.contains("/authorize")
        || lower_base.contains("/signin")
        || lower_base.contains("/login")
        || lower_base.contains("accounts.google.com")
        || lower_base.contains("login.microsoftonline.com")
    {
        return None;
    }

    let host = extract_host(url).unwrap_or_default();
    let mut kept: Vec<&str> = Vec::new();
    let mut removed = false;
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let key = pair.split('=').next().unwrap_or("").to_ascii_lowercase();
        if is_tracking_param(&key, &host) {
            removed = true;
        } else {
            kept.push(pair);
        }
    }
    if !removed {
        return None;
    }
    let mut out = String::with_capacity(url.len());
    out.push_str(base);
    if !kept.is_empty() {
        out.push('?');
        out.push_str(&kept.join("&"));
    }
    out.push_str(frag);
    Some(out)
}

fn is_tracking_param(key: &str, host: &str) -> bool {
    if key.starts_with("utm_") {
        return true;
    }
    if key == "si" {
        return host == "youtube.com"
            || host.ends_with(".youtube.com")
            || host == "youtu.be"
            || host == "open.spotify.com";
    }
    matches!(
        key,
        "fbclid"
            | "gclid"
            | "dclid"
            | "gbraid"
            | "wbraid"
            | "msclkid"
            | "yclid"
            | "mc_cid"
            | "mc_eid"
            | "igshid"
            | "twclid"
            | "ttclid"
            | "li_fat_id"
            | "epik"
            | "mkt_tok"
            | "vero_id"
            | "_hsenc"
            | "_hsmi"
            | "oly_enc_id"
            | "oly_anon_id"
            | "ref_src"
            | "ref_url"
            | "spm"
    )
}

fn sanitize_referrer(referer: &str, target_url: &str) -> Option<String> {
    let ref_is_https = referer.starts_with("https://");
    let target_is_http = target_url.starts_with("http://");
    if ref_is_https && target_is_http {
        return Some(String::new());
    }
    let ref_origin = extract_origin_str(referer)?;
    let target_origin = extract_origin_str(target_url)?;
    if ref_origin.eq_ignore_ascii_case(&target_origin) {
        None
    } else {
        Some(format!("{ref_origin}/"))
    }
}

fn extract_origin_str(url: &str) -> Option<&str> {
    let scheme_end = url.find("://")?;
    let rest = &url[scheme_end + 3..];
    let host_end = rest.find(['/', '?', '#']).unwrap_or(rest.len());
    if host_end == 0 {
        return None;
    }
    Some(&url[..scheme_end + 3 + host_end])
}

pub fn extract_host(url: &str) -> Option<String> {
    let scheme_end = url.find("://")?;
    let rest = &url[scheme_end + 3..];
    let authority = rest.split(['/', '?', '#']).next()?;
    let host_port = authority.rsplit('@').next().unwrap_or(authority);
    let host = if host_port.starts_with('[') {
        match host_port.find(']') {
            Some(i) => &host_port[..=i],
            None => host_port,
        }
    } else {
        host_port.split(':').next().unwrap_or(host_port)
    };
    let clean = host.trim_matches('.').to_ascii_lowercase();
    if clean.is_empty() {
        None
    } else {
        Some(clean)
    }
}

fn normalize_host_fast(host: &str) -> &str {
    let h = host.trim().trim_matches('.');
    h.strip_prefix("www.").unwrap_or(h)
}

fn registrable_domain(host: &str) -> &str {
    let h = normalize_host_fast(host);
    let mut dots = h.rmatch_indices('.');
    let Some((last_dot, _)) = dots.next() else {
        return h;
    };
    let tld = &h[last_dot + 1..];
    if let Some((prev_dot, _)) = dots.next() {
        let sld = &h[prev_dot + 1..last_dot];
        // Gestione semplice di eTLD composti comuni (.co.uk, .com.au, .co.jp, ecc.)
        if tld.len() == 2 && matches!(sld, "co" | "com" | "org" | "net" | "gov" | "ac") {
            if let Some((third_dot, _)) = dots.next() {
                return &h[third_dot + 1..];
            }
            return h;
        }
        return &h[prev_dot + 1..];
    }
    h
}

fn host_matches_list(host: &str, sorted_list: &[&str]) -> bool {
    let mut cur = host.trim_matches('.');
    loop {
        if sorted_list.binary_search(&cur).is_ok() {
            return true;
        }
        match cur.split_once('.') {
            Some((_, rest)) => cur = rest,
            None => return false,
        }
    }
}

fn is_auth_or_captcha_host(host: &str) -> bool {
    host_matches_list(host, AUTH_CAPTCHA_SAFE_HOSTS)
}

fn has_popunder_path(url: &str) -> bool {
    let lower = url.to_ascii_lowercase();
    lower.contains("/popunder")
        || lower.contains("/clickunder")
        || lower.contains("pop_under")
        || lower.contains("/afu.php")
        || lower.contains("/redirect/ad")
}

fn has_blocked_subresource_path(url: &str, aggressive: bool) -> bool {
    let lower = url.to_ascii_lowercase();
    if lower.contains("/pagead/")
        || lower.contains("/adserver/")
        || lower.contains("/popunder")
        || lower.contains("/pop.js")
        || lower.contains("/vast.xml")
        || lower.contains("/vpaid")
        || lower.contains("/g/collect")
        || lower.contains("/j/collect")
    {
        return true;
    }
    if aggressive
        && (lower.contains("/telemetry")
            || lower.contains("/prebid")
            || lower.contains("/beacon?")
            || lower.contains("/pixel?"))
    {
        return true;
    }
    false
}

/// Host di autenticazione, SSO e CAPTCHA mai bloccati né privati dei cookie.
/// NOTA: array rigorosamente ordinato in ordine alfabetico ASCII per `binary_search`.
const AUTH_CAPTCHA_SAFE_HOSTS: &[&str] = &[
    "accounts.google.com",
    "accounts.youtube.com",
    "auth0.com",
    "challenges.cloudflare.com",
    "discord.com",
    "github.com",
    "gstatic.com",
    "hcaptcha.com",
    "id.twitch.tv",
    "identitytoolkit.googleapis.com",
    "login.live.com",
    "login.microsoftonline.com",
    "okta.com",
    "passport.twitch.tv",
    "recaptcha.net",
    "signin.aws.amazon.com",
    "stripe.com",
];

/// Domini di ads, tracker e telemetria noti (livello Standard e Aggressivo).
/// NOTA: array rigorosamente ordinato in ordine alfabetico ASCII per `binary_search`.
const AD_TRACKER_HOSTS: &[&str] = &[
    "33across.com",
    "a-ads.com",
    "adform.net",
    "adjust.com",
    "adnxs.com",
    "adroll.com",
    "ads.pinterest.com",
    "ads.reddit.com",
    "ads.tiktok.com",
    "ads.twitter.com",
    "adsafeprotected.com",
    "adservice.google.com",
    "adsrvr.org",
    "advertising.com",
    "alb.reddit.com",
    "amazon-adsystem.com",
    "amplitude.com",
    "analytics.google.com",
    "analytics.tiktok.com",
    "analytics.twitter.com",
    "appsflyer.com",
    "bat.bing.com",
    "bidswitch.net",
    "bitmedia.io",
    "bluekai.com",
    "branch.io",
    "bugsnag.com",
    "casalemedia.com",
    "chartbeat.com",
    "chartbeat.net",
    "clarity.ms",
    "coinzilla.com",
    "crazyegg.com",
    "criteo.com",
    "criteo.net",
    "ct.pinterest.com",
    "demdex.net",
    "doubleclick.net",
    "doubleverify.com",
    "events.redditmedia.com",
    "flashtalking.com",
    "fullstory.com",
    "google-analytics.com",
    "googleadservices.com",
    "googlesyndication.com",
    "heap.io",
    "heapanalytics.com",
    "hotjar.com",
    "indexww.com",
    "innovid.com",
    "kissmetrics.com",
    "kochava.com",
    "krxd.net",
    "lijit.com",
    "media.net",
    "mgid.com",
    "mixpanel.com",
    "moatads.com",
    "mouseflow.com",
    "newrelic.com",
    "nr-data.net",
    "omtrdc.net",
    "openx.net",
    "outbrain.com",
    "pagead2.googlesyndication.com",
    "parsely.com",
    "pubmatic.com",
    "px.ads.linkedin.com",
    "quantserve.com",
    "revcontent.com",
    "rlcdn.com",
    "rubiconproject.com",
    "sc-static.net",
    "scorecardresearch.com",
    "segment.com",
    "segment.io",
    "serving-sys.com",
    "sharethrough.com",
    "singular.net",
    "smartadserver.com",
    "sovrn.com",
    "spotxchange.com",
    "springserve.com",
    "stats.g.doubleclick.net",
    "taboola.com",
    "teads.tv",
    "tr.snapchat.com",
    "tremorhub.com",
    "triplelift.com",
    "turn.com",
    "yieldmo.com",
    "zedo.com",
];

/// Domini aggiuntivi bloccati in livello Aggressivo (solo su subrisorse di terze parti).
/// NOTA: array rigorosamente ordinato in ordine alfabetico ASCII per `binary_search`.
const AGGRESSIVE_HOSTS: &[&str] = &[
    "connect.facebook.net",
    "googletagmanager.com",
    "googletagservices.com",
    "sentry.io",
];

/// Domini di popunder, redirect streaming e circuiti casino/betting invasivi.
/// NOTA: array rigorosamente ordinato in ordine alfabetico ASCII per `binary_search`.
const POPUNDER_CASINO_HOSTS: &[&str] = &[
    "1xbet.com",
    "22bet.com",
    "acint.net",
    "acscdn.com",
    "ad-maven.com",
    "admaven.com",
    "adskeeper.co.uk",
    "adsterra.com",
    "adxpansion.com",
    "bidgear.com",
    "clickadu.com",
    "clickaine.com",
    "effectivegatecpm.com",
    "ero-advertising.com",
    "evadav.com",
    "exoclick.com",
    "exosrv.com",
    "galaksion.com",
    "highcpmgate.com",
    "hilltopads.net",
    "juicyads.com",
    "magsrv.com",
    "melbet.com",
    "monetag.com",
    "mostbet.com",
    "notifpush.com",
    "onclasrv.com",
    "onclickalgo.com",
    "onclickmax.com",
    "pin-up.casino",
    "plugrush.com",
    "popads.net",
    "popcash.net",
    "profitableratecpm.com",
    "propellerads.com",
    "propellerclick.com",
    "pushame.com",
    "pushub.net",
    "realsrv.com",
    "richpush.co",
    "rollerads.com",
    "trafficfactory.biz",
    "trafficjunky.net",
    "trafficstars.com",
    "tsyndicate.com",
    "vavada.com",
    "zeropark.com",
];
