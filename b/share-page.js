// SHARE-01: the shared-bite page's logic (b/index.html). It reads only its own address, the card stored for it (Supabase's get_share,
// through the public values in /delete-account-config.js), that Wikipedia revision, the photo's Commons page and /remote-config.json.
// It sends nothing about the person reading it beyond those requests themselves. Pure parts are exported for site/b/share-page.test.ts
// and scripts/share-check.mjs; the browser runs `main`.
(function (root) {
  "use strict";

  let LINKS = {
    store: "https://play.google.com/store/apps/details?id=io.github.tsm1.kyslap",
    // The owner's closed-test links (2026-12-23).
    group: "https://groups.google.com/g/kyslaptesters",
    optin: "https://play.google.com/apps/testing/io.github.tsm1.kyslap",
  };
  let PACKAGE = "io.github.tsm1.kyslap";
  // derived: the page goes to the background as soon as Android starts Kyslap's screen, before Kyslap draws, so this only has to cover
  // the hand-off; a reader who sees nothing happen gets the next steps within about a second and a half.
  let OPEN_WAIT_MS = 1500;
  // derived: Chrome is a cold start more often than Kyslap's hand-off, so it gets a second more before the help shows.
  let CHROME_WAIT_MS = 2500;
  // What Wikipedia's extract service (TextExtracts' default removal list) leaves out of an article, so the revision's page reads
  // like the text the app took the card from. Math is left out too: a card with a formula isn't shown on this page.
  let REMOVE = "table, div, figure, script, input, style, ul.gallery, .mw-editsection, sup.reference, ol.references, .error, " +
    ".nomobile, .noprint, .noexcerpt, .sortkey, .mwe-math-element";
  // The app's own title rules (src/features/share/shareLink.ts).
  let NAMESPACE = /^(talk|user|wikipedia|file|image|mediawiki|template|help|category|portal|draft|timedtext|module|special|media)( talk)?\s*:/i;

  function normalize(s) {
    return String(s).normalize("NFC").replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/\s+/g, " ").trim();
  }

  function isTitle(t) {
    let title = String(t).replace(/[\s_]+/g, " ").trim();
    return !!title && new TextEncoder().encode(title).length <= 255 && !NAMESPACE.test(title) && !/[#<>[\]{}|]/.test(title);
  }

  /** The same shape the app stores (StoredShare). */
  function isShare(v) {
    return !!v && typeof v === "object" && typeof v.title === "string" && isTitle(v.title) && typeof v.revision === "number" &&
      !!v.card && Array.isArray(v.card.sentences) && v.card.sentences.length > 0 &&
      v.card.sentences.every(function (s) { return s && typeof s.text === "string" && typeof s.afterEllipsis === "boolean"; });
  }

  /** The revision's article text, as the extract service would give it. `parse` turns HTML into a Document. */
  function revisionText(html, parse) {
    let doc = parse(html);
    let top = doc.querySelector(".mw-parser-output") || doc.body;
    Array.prototype.forEach.call(top.querySelectorAll(REMOVE), function (n) { n.remove(); });
    return normalize(top.textContent || "");
  }

  /** Every sentence of the card is in that revision, word for word. */
  function verified(share, text) {
    return share.card.sentences.every(function (s) {
      let hasMath = (s.spans || []).some(function (r) { return r.kind === "math"; });
      return !hasMath && text.indexOf(normalize(s.text)) >= 0;
    });
  }

  function sameTitle(a, b) {
    return normalize(String(a).replace(/_/g, " ")) === normalize(String(b).replace(/_/g, " "));
  }

  /**
   * Where the button goes: the app if it can take the link, else by release stage (owner, 2026-12-23). On Android, when Kyslap can't
   * open (not installed, or a version older than build 17, which has no link handler: the closed tester's "did nothing", 2026-12-26),
   * Chrome goes to the fallback: this same page with #open-help, which offers both an update and, in the closed test, the testers' steps,
   * because the page can't tell a tester from anyone else.
   */
  function buttonPlan(stage, android, here, webview) {
    let closed = stage !== "open" && stage !== "production"; // closed unless the switch says otherwise
    if (!android) return { href: closed ? LINKS.group : LINKS.store, testers: closed };
    let path = here.host + here.pathname + here.search;
    let help = "https://" + here.host + here.pathname + here.search + "#open-help";
    // ?pkg=preview: the owner's preview build (another package) takes the button, to try it inside Instagram before a release.
    let pkg = new URLSearchParams(here.search).get("pkg") === "preview" ? PACKAGE + ".preview" : PACKAGE;
    let app = "intent://" + path + "#Intent;scheme=https;package=" + pkg;
    // In an app's own browser (Instagram, Messenger: an Android WebView) a fallback would open in that same browser, so the button tries
    // Kyslap alone; if nothing opens, the same button becomes "Continue in Chrome" (`chrome`), where an installed Kyslap opens; only then
    // the help (SHARE-03, owner 2026-12-26: make it work there, not a help message). Each step is a tap, as Android and Chrome require.
    // Chrome launches an app only from a tap (developer.chrome.com/docs/android/intents: not from a timer, nor a redirect), and a page an
    // app hands it opens as a page, so the reader taps Open in Kyslap once more there; `via=app` lets that page say so.
    let viaApp = path + (here.search ? "&" : "?") + "via=app";
    if (webview) return { href: app + ";end", chrome: "intent://" + viaApp + "#Intent;scheme=https;package=com.android.chrome;end", testers: closed };
    return { href: app + ";S.browser_fallback_url=" + encodeURIComponent(help) + ";end", testers: closed };
  }

  /** An Android WebView, as inside Instagram, Facebook or Messenger ("; wv)" in its user agent, Android's own marker). */
  function isWebView(ua) {
    return /; wv\)/.test(String(ua)) || inAppBrowser(ua);
  }

  /** The browser inside Instagram or Facebook/Messenger, which ignores a link to an app that can't open, instead of falling back. */
  function inAppBrowser(ua) {
    return /\b(Instagram|FBAN|FBAV|FB_IAB|FBIOS|Messenger)\b/.test(String(ua));
  }

  function articleUrl(title) {
    return "https://en.wikipedia.org/wiki/" + encodeURIComponent(title.replace(/ /g, "_")).replace(/%2F/g, "/");
  }

  // ---- browser only ----

  function el(tag, text, href) {
    let e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (href) e.href = href;
    return e;
  }

  function appendSentence(parent, s, first) {
    let lead = (first ? "" : " ") + (s.afterEllipsis ? "\u2026 " : "");
    if (lead) parent.append(lead);
    if (!s.spans) { parent.append(s.text); return; }
    s.spans.forEach(function (r) {
      let tag = { bold: "strong", italic: "em", sup: "sup", sub: "sub" }[r.kind];
      parent.append(tag ? el(tag, r.text) : r.text);
    });
  }

  function getJson(url, init) {
    return fetch(url, init).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }

  function loadShare(q) {
    let k = q.get("k");
    let cfg = root.KYSLAP_DELETE_CONFIG || {};
    if (k && /^[0-9a-f]{10}$/.test(k) && cfg.supabaseUrl && cfg.anonKey) {
      return getJson(cfg.supabaseUrl + "/rest/v1/rpc/get_share", {
        method: "POST",
        headers: { apikey: cfg.anonKey, Authorization: "Bearer " + cfg.anonKey, "Content-Type": "application/json" },
        body: JSON.stringify({ p_id: k }),
      });
    }
    let d = q.get("d");
    if (d && d.length <= 8000) { try { return Promise.resolve(JSON.parse(d)); } catch { /* a cut link: nothing to show */ } }
    return Promise.resolve(null);
  }

  // IMG-02, the app's rule (src/ui/photoSize.ts `photoFocusY`, PORTRAIT_EYE_LINE 0.38): a portrait's crop sits on the eye
  // line, not the middle. The share of the overflowing height above the window, 0 to 1, or undefined (landscape: centred).
  // share-page.test.ts checks it gives the app's answers.
  let EYE_LINE = 0.38;
  function focusY(aspect, boxAspect) {
    if (!(aspect > 0) || !(boxAspect > 0) || aspect >= 1 || aspect >= boxAspect) return undefined;
    let visible = aspect / boxAspect;
    let top = Math.min(Math.max(EYE_LINE - visible / 2, 0), 1 - visible);
    return top / (1 - visible);
  }

  function placeCrop(img) {
    if (!img.naturalWidth || !img.clientWidth || !img.clientHeight) return;
    let f = focusY(img.naturalWidth / img.naturalHeight, img.clientWidth / img.clientHeight);
    img.style.objectPosition = f === undefined ? "" : "50% " + Math.round(f * 1000) / 10 + "%";
  }

  function showPhoto(file) {
    let url = "https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*&prop=imageinfo" +
      "&iiprop=url|extmetadata&iiurlwidth=960&titles=" + encodeURIComponent("File:" + file);
    return getJson(url).then(function (j) {
      let info = j.query && j.query.pages && j.query.pages[0] && j.query.pages[0].imageinfo && j.query.pages[0].imageinfo[0];
      if (!info || !info.thumburl) return;
      let meta = info.extmetadata || {};
      if (meta.NonFree && String(meta.NonFree.value) === "true") return; // W2: never a non-free file
      let artist = meta.Artist ? new DOMParser().parseFromString(meta.Artist.value, "text/html").body.textContent.trim() : "";
      let license = meta.LicenseShortName ? meta.LicenseShortName.value : "";
      let img = document.getElementById("photo-img");
      img.addEventListener("load", function () { placeCrop(img); });
      window.addEventListener("resize", function () { placeCrop(img); });
      img.src = info.thumburl;
      let cap = document.getElementById("photo-credit");
      cap.append("Photo: " + (artist ? artist + " \u00B7 " : "") + (license ? license + " \u00B7 " : ""), el("a", "Wikimedia Commons", info.descriptionurl));
      document.getElementById("photo").hidden = false;
    }).catch(function () { /* no photo: the card stands without it */ });
  }

  function showOpenHelp() {
    document.getElementById("open-help").hidden = false;
    document.getElementById("in-app").hidden = !inAppBrowser(navigator.userAgent);
  }

  function main() {
    let q = new URLSearchParams(location.search);
    let status = document.getElementById("status");
    getJson("/remote-config.json").catch(function () { return {}; }).then(function (cfg) {
      let android = /Android/i.test(navigator.userAgent);
      let plan = buttonPlan(cfg.release_stage, android, location, isWebView(navigator.userAgent));
      let open = document.getElementById("open");
      open.href = plan.href;
      document.getElementById("testers").hidden = !plan.testers;
      if (location.hash === "#open-help") showOpenHelp();
      if (!android) return;
      // A tap must do something. When Kyslap (or Chrome) opens, this page goes to the background; when it is still on screen a moment
      // later, the next step is offered: in an app's own browser the button turns into "Continue in Chrome" (a timer can't open an app,
      // so the reader's next tap does), and after that, or in Chrome, the help.
      if (new URLSearchParams(location.search).get("via") === "app" && !plan.chrome) document.getElementById("via-app").hidden = false;
      let step = 0;
      open.addEventListener("click", function () {
        let wait = step === 0 ? OPEN_WAIT_MS : CHROME_WAIT_MS;
        let timer = setTimeout(function () {
          if (document.hidden) return;
          if (plan.chrome && step === 0) {
            step = 1;
            open.href = plan.chrome;
            open.textContent = "Continue in Chrome";
            document.getElementById("open-chrome").hidden = false;
          } else showOpenHelp();
        }, wait);
        let gone = function () {
          if (!document.hidden) return;
          clearTimeout(timer);
          document.removeEventListener("visibilitychange", gone);
        };
        document.addEventListener("visibilitychange", gone);
      });
    });
    loadShare(q).then(function (share) {
      if (!isShare(share)) throw new Error("no share");
      let api = "https://en.wikipedia.org/w/api.php?action=parse&format=json&formatversion=2&origin=*&prop=text&oldid=" + encodeURIComponent(share.revision);
      return getJson(api).then(function (j) {
        if (!j.parse || !sameTitle(j.parse.title, share.title)) throw new Error("other article");
        let text = revisionText(j.parse.text, function (h) { return new DOMParser().parseFromString(h, "text/html"); });
        if (!verified(share, text)) throw new Error("not found");
        document.title = share.title + " \u00B7 shared from Kyslap";
        document.getElementById("title").textContent = share.title;
        let p = document.getElementById("text");
        share.card.sentences.forEach(function (s, i) { appendSentence(p, s, i === 0); });
        let credit = document.getElementById("text-credit");
        let history = "https://en.wikipedia.org/w/index.php?title=" + encodeURIComponent(share.title) + "&action=history";
        credit.append(el("a", "Wikipedia", history), " \u00B7 ", el("a", share.title, articleUrl(share.title)), " \u00B7 ",
          el("a", "CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"));
        if (share.card.dyk && isTitle(share.card.dyk.replace(/^Wikipedia:/, ""))) credit.append(" \u00B7 ", el("a", "Did you know", articleUrl(share.card.dyk)));
        if (typeof share.card.photo === "string" && share.card.photo.length <= 255 && !/[#<>[\]{}|]/.test(share.card.photo)) showPhoto(share.card.photo);
        document.getElementById("card").hidden = false;
        status.hidden = true;
      });
    }).catch(function () {
      status.textContent = "This shared bite can\u2019t be shown here.";
    });
  }

  let api = { LINKS: LINKS, normalize: normalize, isTitle: isTitle, isShare: isShare, revisionText: revisionText, verified: verified, sameTitle: sameTitle, buttonPlan: buttonPlan, inAppBrowser: inAppBrowser, isWebView: isWebView, focusY: focusY };
  if (typeof module === "object" && module.exports) module.exports = api;
  else if (typeof document !== "undefined") main();
})(typeof window !== "undefined" ? window : globalThis);
