// web/src/channel-playback-protocol.mjs
var WATCH_ORIGIN = "https://sheepbox-personal-channels.aj-2e2.workers.dev";
var CHANNEL_PLAYER_URL = "https://sheepman90s.github.io/sheepbox-releases/watch/channel-player.html";
var CHANNEL_PLAYER_ORIGIN = new URL(CHANNEL_PLAYER_URL).origin;
var catalogs = {
  roku: "roku/catalog.json",
  byutv: "apk-library.json",
  plex: "plex.json",
  pbs: "pbs.json",
  runtime: "runtime.json",
  freetv: "freetv.json",
  revry: "revry.json",
  cdnlive: "cdnlive.json",
  archive: "catalog.json",
  nasaplus: "catalog.json",
  nfb: "catalog.json",
  pbskids: "catalog.json",
  redbull: "catalog.json",
  filmzie: "catalog.json",
  newson: "catalog.json",
  xumo: "catalog.json",
  yupptv: "catalog.json",
  cw: "catalog.json",
  worldtv: "catalog.json",
  "30a": "catalog.json"
};
function channelCatalog(program) {
  return program?.kind === "provider" && Object.hasOwn(catalogs, program.provider) ? catalogs[program.provider] : void 0;
}
function validChannelProgram(program) {
  return !!channelCatalog(program) && ["channel", "movie", "series", "episode"].includes(program.selection) && typeof program.title === "string" && program.title.trim().length > 0 && program.title.length <= 250 && (program.sourceId === void 0 || typeof program.sourceId === "string" && /^[A-Za-z0-9][A-Za-z0-9._:~+-]{0,199}$/.test(program.sourceId));
}

// web/src/core.mjs
var plainText = (value) => String(Array.isArray(value) ? value[0] ?? "" : value ?? "").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "").replace(/<[^>]+>/g, " ").replace(/&#(\d+);/g, (_, n) => {
  const code = Number(n);
  return code <= 1114111 ? String.fromCodePoint(code) : "";
}).replace(/&(?:amp|quot|apos|lt|gt|nbsp|#8217|#8211|#8212);/g, (c) => ({ "&amp;": "&", "&quot;": '"', "&apos;": "'", "&lt;": "<", "&gt;": ">", "&nbsp;": " ", "&#8217;": "'", "&#8211;": "\u2013", "&#8212;": "\u2014" })[c]).replace(/\s+/g, " ").trim();
var fold = (value) => String(value ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
function safeUrl(value, hosts) {
  try {
    if (typeof value !== "string" || /[\u0000-\u0020\\]/.test(value)) return "";
    const u = new URL(value);
    if (u.protocol !== "https:" || u.username || u.password || u.port) return "";
    if (hosts && !hosts.some((host) => u.hostname === host || host.startsWith(".") && u.hostname.endsWith(host))) return "";
    return u.href;
  } catch {
    return "";
  }
}
function archiveLicense(value) {
  const url = safeUrl(String(Array.isArray(value) ? value[0] ?? "" : value ?? "").replace(/^http:/, "https:"), ["creativecommons.org", "www.creativecommons.org"]);
  if (!url) return "";
  return /^\/(?:publicdomain\/(?:zero|mark)\/1\.0|licenses\/(?:publicdomain|by(?:-nc)?(?:-sa|-nd)?)\/(?:\d\.\d\/?)?)\/?$/.test(new URL(url).pathname) ? url : "";
}
function archiveSchedule(items, category, now = Date.now()) {
  const rows = items.filter((x) => x.provider === "archive" && x.duration >= 60 && (!category || x.categories.includes(category))).sort((a, b) => a.id.localeCompare(b.id));
  const cycle = rows.reduce((s, x) => s + x.duration, 0);
  if (!cycle) return null;
  let offset = ((Math.floor(now / 1e3) - 1767225600) % cycle + cycle) % cycle;
  for (let index = 0; index < rows.length; index++) {
    if (offset < rows[index].duration) return { item: rows[index], offset, next: rows[(index + 1) % rows.length] };
    offset -= rows[index].duration;
  }
  return null;
}

// web/src/video-offers.mjs
async function fetchJson(url, { signal, timeout = 25e3, maxLength = 12e6 } = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, timeout);
  try {
    const r = await fetch(url, { signal: controller.signal, credentials: "omit" });
    if (!r.ok) throw Error(`The publisher returned HTTP ${r.status}.`);
    const text3 = await r.text();
    if (text3.length > maxLength) throw Error("The publisher response is too large.");
    return { data: JSON.parse(text3), response: r };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
function archiveFile(row) {
  const file = String(row.name ?? "");
  if (!file || file.startsWith("/") || file.split("/").some((x) => x === "..") || file.includes("\\") || row.private === true || row.private === "true") return null;
  const format = String(row.format ?? "").toLowerCase();
  const rank = format === "h.264 hd" ? 0 : format === "h.264" ? 1 : format === "mpeg4" ? 2 : format === "h.264 ia" ? 3 : /\.mp4$/i.test(file) ? 4 : /\.webm$/i.test(file) ? 5 : null;
  return rank === null ? null : { file, rank };
}
function availableArchiveFiles(data) {
  if (data.is_dark === true || data.is_restricted === true || !archiveLicense(data.metadata?.licenseurl)) return [];
  return (data.files ?? []).map(archiveFile).filter(Boolean).sort((a, b) => a.rank - b.rank);
}
async function archiveVideo(sourceId, { file, signal } = {}) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(sourceId)) throw Error("Invalid Archive item.");
  const { data } = await fetchJson(`https://archive.org/metadata/${encodeURIComponent(sourceId)}`, { signal });
  const license = archiveLicense(data.metadata?.licenseurl);
  if (!license) throw Error("A supported public reuse license could not be confirmed for this item. Open its publisher page for details.");
  if (data.is_dark || data.is_restricted || [true, 1, "true", "1"].some((value) => data.metadata?.access_restricted === value || data.metadata?.["access-restricted-item"] === value)) throw Error("This item is not available for public playback.");
  const files = availableArchiveFiles(data);
  const selected = file ? files.find((candidate) => candidate.file === file) : files[0];
  if (!selected) throw Error("The Archive does not currently offer the selected browser-playable file.");
  const download = (name) => `https://archive.org/download/${encodeURIComponent(sourceId)}/${name.split("/").map(encodeURIComponent).join("/")}`;
  const tracks = (data.files ?? []).filter((row) => /\.vtt$/i.test(row.name ?? "") && !String(row.name).includes("..")).slice(0, 10).map((row) => ({ url: download(String(row.name)), label: row.title || "Captions", language: "en" }));
  return { kind: "video", url: download(selected.file), tracks, license };
}
async function nasaVideo(sourceId, { live = false, signal } = {}) {
  let url;
  if (!live) {
    if (!/^[1-9]\d*$/.test(sourceId)) throw Error("Invalid NASA+ video.");
    const { data } = await fetchJson(`https://plus.nasa.gov/wp-json/wp/v2/video/${sourceId}?_fields=id,meta`, { signal });
    url = safeUrl(data.meta?.["video-url"], ["nasaplus.akamaized.net"]);
    if (!url || !/^\/output\/\d+\.m3u8$/.test(new URL(url).pathname) || new URL(url).search) throw Error("NASA+ does not currently offer a supported video for this title.");
  } else {
    const { data } = await fetchJson("https://plus.nasa.gov/wp-json/nasaplus/v1/live-streams", { signal });
    url = safeUrl(data.find((row) => /NASA\+/.test(row.title) && String(row["live-stream-link"]).includes("/v1/channel/NASAPrime/NASAPlus.m3u8"))?.["live-stream-link"]);
    if (!url || !new URL(url).hostname.endsWith(".channel-assembly.mediatailor.us-east-1.amazonaws.com") || new URL(url).pathname !== "/v1/channel/NASAPrime/NASAPlus.m3u8") throw Error("The NASA+ live channel is currently unavailable.");
  }
  return { kind: "hls", url, live };
}

// web/src/roku-library.mjs
var SOURCE = /^[a-f0-9]{32}$/;
var EPISODE = /^roku-[a-f0-9]{32}$/;
var privateFields = ["cookies", "headers", "token", "csrf", "adTag", "license", "streams", "url"];
var factual = (item) => item && item.provider === "roku" && SOURCE.test(item.sourceId ?? "") && item.mode === "roku-link" && item.freeGuestVerified === true && privateFields.every((key2) => !(key2 in item));
function isRokuSeriesReference(row) {
  return !!(row?.provider === "roku" && SOURCE.test(row.sourceId ?? "") && row.id === `roku-series-${row.sourceId}` && row.episodeFile === `roku/series/${row.sourceId}.json` && Number.isInteger(row.episodeCount) && row.episodeCount > 0 && (row.episodes === void 0 || Array.isArray(row.episodes) && (row.episodes.length === 0 || row.episodeCount === row.episodes.length && new Set(row.episodes).size === row.episodes.length && row.episodes.every((id) => EPISODE.test(id)))));
}
function isRokuExternalSeries(row) {
  return !!(row?.provider === "roku" && SOURCE.test(row.sourceId ?? "") && row.id === "roku-series-" + row.sourceId && row.kind === "series" && row.mode === "series" && row.externalOnly === true && row.freeGuestVerified === true && row.parentFreeOptionVerified === true && row.episodeCount === void 0 && row.episodeFile === void 0 && (row.episodes === void 0 || Array.isArray(row.episodes) && row.episodes.length === 0) && row.official === "https://app.roku.com/details/" + row.sourceId && privateFields.every((key2) => !(key2 in row)));
}
function isRokuDynamicSeries(row) {
  return !!(row?.provider === "roku" && SOURCE.test(row.sourceId ?? "") && row.id === "roku-series-" + row.sourceId && row.kind === "series" && row.mode === "series" && row.episodeDiscovery === "roku-guest" && row.freeGuestVerified === true && Array.isArray(row.episodes) && Number.isInteger(row.episodeCount) && row.episodeCount === row.episodes.length && new Set(row.episodes).size === row.episodes.length && row.episodes.every((id) => EPISODE.test(id)));
}
function parseRokuEpisodeFile(series, payload) {
  if (!isRokuSeriesReference(series) || payload?.schema !== 1 || payload.provider !== "roku" || payload.seriesId !== series.id || !Array.isArray(payload.items) || payload.items.length !== series.episodeCount) throw Error("The complete episode list could not be loaded.");
  const items = /* @__PURE__ */ new Map();
  for (const item of payload.items) {
    if (!factual(item) || item.kind !== "episode" || item.id !== `roku-${item.sourceId}` || item.seriesId !== series.id || item.episodeOf !== series.id || items.has(item.id)) throw Error("The publisher episode list contains inconsistent title details.");
    items.set(item.id, item);
  }
  const ids = payload.episodes ?? payload.items.map((item) => item.id);
  if (!Array.isArray(ids) || ids.length !== series.episodeCount || new Set(ids).size !== ids.length || !ids.every((id) => items.has(id)) || series.episodes?.length && !series.episodes.every((id) => items.has(id))) throw Error("The complete episode list could not be loaded.");
  return ids.map((id) => items.get(id));
}

// web/src/ads.mjs
var sdk;
function loadAdvertising() {
  if (globalThis.google?.ima) return Promise.resolve(globalThis.google.ima);
  sdk ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://imasdk.googleapis.com/js/sdkloader/ima3.js";
    const timer = setTimeout(() => {
      script.remove();
      sdk = null;
      reject(Error("The publisher player took too long to initialize. Retry, or open its website."));
    }, 2e4);
    script.onload = () => {
      clearTimeout(timer);
      if (globalThis.google?.ima) resolve(globalThis.google.ima);
      else {
        sdk = null;
        reject(Error("The publisher player could not initialize."));
      }
    };
    script.onerror = () => {
      clearTimeout(timer);
      script.remove();
      sdk = null;
      reject(Error("The publisher player could not initialize. Retry, or open its website."));
    };
    document.head.append(script);
  });
  return sdk;
}
var PublisherAds = class {
  constructor(ima, { container, video, adTag, onStatus = () => {
  }, onComplete = () => {
  }, onEnded = () => {
  }, strictErrors = false }) {
    if (!safeUrl(adTag)) throw Error("The publisher did not supply its advertising schedule.");
    Object.assign(this, { ima, container, video, adTag, onStatus, onComplete, onEnded, strictErrors });
    this.dead = false;
    this.started = false;
    this.blocking = true;
    this.contentFinished = false;
    this.controls = new AbortController();
    this.host = document.createElement("div");
    this.host.className = "publisher-ads";
    this.host.hidden = true;
    container.append(this.host);
    this.display = new ima.AdDisplayContainer(this.host, video);
    this.loader = new ima.AdsLoader(this.display);
    this.loader.addEventListener(ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED, (event) => this.loaded(event));
    this.loader.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, (event) => this.error(event));
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.event("READY");
  }
  event(type, code) {
    if (this.dead) return;
    this.container.dataset.adState = type;
    this.container.dispatchEvent(new CustomEvent("sheepbox:advertising", { detail: { type, ...code ? { code } : {} } }));
  }
  start({ autoplay = false, continuous = false } = {}) {
    if (this.dead || this.started) return;
    this.started = true;
    this.blocking = true;
    this.host.hidden = false;
    this.display.initialize();
    this.onStatus("Connecting to the publisher\u2019s player\u2026");
    this.event("REQUESTED");
    const request7 = new this.ima.AdsRequest();
    request7.adTagUrl = this.adTag;
    if (Number.isFinite(this.video.duration) && this.video.duration > 0) request7.contentDuration = this.video.duration;
    const { width, height } = this.container.getBoundingClientRect();
    request7.linearAdSlotWidth = Math.round(width);
    request7.linearAdSlotHeight = Math.round(height);
    request7.nonLinearAdSlotWidth = Math.round(width);
    request7.nonLinearAdSlotHeight = Math.round(height / 3);
    request7.setAdWillAutoPlay?.(autoplay === true);
    request7.setAdWillPlayMuted?.(this.video.muted);
    request7.setContinuousPlayback?.(continuous === true);
    this.loader.requestAds(request7);
  }
  loaded(event) {
    if (this.dead) return;
    try {
      const settings = new this.ima.AdsRenderingSettings();
      settings.restoreCustomPlaybackStateOnAdBreakComplete = true;
      this.manager = event.getAdsManager(this.video, settings);
      const types = this.ima.AdEvent.Type;
      this.manager.addEventListener(this.ima.AdErrorEvent.Type.AD_ERROR, (event2) => this.error(event2));
      this.manager.addEventListener(types.CONTENT_PAUSE_REQUESTED, () => {
        if (this.dead) return;
        this.blocking = true;
        this.video.pause();
        this.video.controls = false;
        this.host.hidden = false;
        this.onStatus("Advertisement");
        this.event("CONTENT_PAUSE_REQUESTED");
      });
      this.manager.addEventListener(types.CONTENT_RESUME_REQUESTED, () => {
        this.event("CONTENT_RESUME_REQUESTED");
        this.resume();
      });
      this.manager.addEventListener(types.STARTED, (event2) => {
        if (this.dead) return;
        this.host.hidden = false;
        this.event("STARTED");
        if (event2.getAd()?.isLinear() === false) this.resume(true);
      });
      this.manager.addEventListener(types.COMPLETE, () => {
        if (this.dead) return;
        this.onComplete();
        this.event("COMPLETED");
      });
      this.manager.addEventListener(types.ALL_ADS_COMPLETED, () => {
        if (this.dead) return;
        this.allAdsCompleted = true;
        this.event("ALL_ADS_COMPLETED");
        if (this.contentFinished) this.finish();
      });
      const { width, height } = this.container.getBoundingClientRect();
      this.manager.init(Math.round(width), Math.round(height), this.ima.ViewMode.NORMAL);
      this.manager.start();
    } catch (error) {
      this.error(error);
    }
  }
  resume(keepOverlay = false) {
    if (this.dead || this.contentFinished || this.adFailed) return;
    this.blocking = false;
    if (!keepOverlay) this.host.hidden = true;
    this.video.controls = true;
    this.video.play().catch(() => this.onStatus("Ready \u2014 press Play to continue."));
  }
  error(event) {
    if (this.dead) return;
    const code = event.getError?.().getErrorCode?.();
    this.event("AD_ERROR", code);
    if (this.strictErrors && [303, 1009].includes(Number(code)) && this.manager) {
      if (!this.contentFinished) this.resume();
      return;
    }
    this.manager?.destroy();
    this.manager = null;
    if (this.strictErrors && ![303, 1009].includes(Number(code))) {
      this.adFailed = true;
      this.started = false;
      this.blocking = true;
      this.video.pause();
      this.video.controls = false;
      this.host.hidden = true;
      this.onStatus("The publisher\u2019s advertising could not start. Retry or use Publisher website.", "error");
      return;
    }
    if (this.contentFinished) this.finish();
    else this.resume();
  }
  ended() {
    if (this.dead || this.blocking) return;
    this.contentFinished = true;
    this.loader.contentComplete();
    if (!this.manager || this.allAdsCompleted) this.finish();
  }
  finish() {
    if (!this.dead && !this.finished) {
      this.finished = true;
      this.onEnded();
    }
  }
  resize() {
    if (!this.dead && this.manager) {
      const box2 = this.container.getBoundingClientRect();
      this.manager.resize(Math.round(box2.width), Math.round(box2.height), document.fullscreenElement ? this.ima.ViewMode.FULLSCREEN : this.ima.ViewMode.NORMAL);
    }
  }
  destroy() {
    if (this.dead) return;
    this.dead = true;
    this.controls.abort();
    this.observer.disconnect();
    this.manager?.destroy();
    this.loader.destroy();
    this.display.destroy();
    this.host.remove();
  }
};

// web/src/plex.mjs
var API = "https://vod.provider.plex.tv";
var AUTH = "https://plex.tv/api/v2/users/anonymous";
var ID = /^[a-f0-9]{24}$/;
var PRIVATE = ["token", "authToken", "headers", "cookies", "Media", "Part", "Ad", "streams", "url", "adTag", "license", "session", "sessionId"];
var yes = (value) => value === true || value === 1 || ["true", "1"].includes(String(value).toLowerCase());
function plexFree(row, now = Date.now() / 1e3) {
  return !!row && typeof row.availabilityId === "string" && !!row.availabilityId && Number.isFinite(Number(row.expiresAt)) && Number(row.expiresAt) > now && !["requiresSubscription", "requiresPurchase", "requiresAuthentication", "isPremium"].some((key2) => yes(row[key2]));
}
function plexOfficial(value, kind) {
  const url = safeUrl(value, ["watch.plex.tv"]);
  if (!url) return "";
  const u = new URL(url);
  if (u.protocol !== "https:" || u.search || u.hash || /%2f|%5c|%2e/i.test(u.pathname)) return "";
  const pattern = kind === "film" ? /^\/movie\/[^/?#\\]+\/?$/ : kind === "series" ? /^\/show\/[^/?#\\]+\/?$/ : /^\/show\/[^/?#\\]+\/season\/\d+\/episode\/\d+\/?$/;
  return pattern.test(u.pathname) ? url : "";
}
function plexImage(value) {
  const url = safeUrl(value);
  if (!url) return "";
  const u = new URL(url);
  return u.protocol === "https:" && ![...u.searchParams.keys()].some((key2) => /token|signature|credential|session/i.test(key2)) ? url : "";
}
function normalizePlex(row, { kind, categories = [], series } = {}) {
  const sourceId = String(row?.ratingKey ?? "");
  kind ??= { movie: "film", show: "series", episode: "episode" }[row?.type];
  const official2 = plexOfficial(row?.publicPagesURL, kind);
  if (!ID.test(sourceId) || !kind || !plexFree(row) || !official2 || !plainText(row.title)) throw Error("Plex returned incomplete free title metadata.");
  const item = { id: "plex-" + (kind === "film" ? "movie" : kind === "series" ? "series" : "episode") + "-" + sourceId, sourceId, sourceType: row.type, provider: "plex", providerName: "Plex", kind, mode: "plex-publisher", freeGuestVerified: true, title: plainText(row.title).slice(0, 250), description: plainText(row.summary).slice(0, 4e3), official: official2, image: plexImage(row.thumb) || series?.image || "", categories: [...new Set([...categories, ...(row.Genre ?? []).map((g) => plainText(g.tag))].filter(Boolean))], expiresAt: Number(row.expiresAt) };
  const duration = Number(row.duration) / 1e3;
  if (Number.isFinite(duration) && duration > 0) item.duration = duration;
  if (Number.isInteger(Number(row.year)) && Number(row.year) > 0) item.year = Number(row.year);
  if (kind === "series") {
    item.episodes = [];
    item.episodeDiscovery = "plex-api";
  }
  if (kind === "episode") {
    if (series) item.seriesId = series.id;
    for (const [key2, field] of [["seasonNumber", "parentIndex"], ["episodeNumber", "index"]]) if (row[field] !== null && row[field] !== void 0 && row[field] !== "" && Number.isInteger(Number(row[field])) && Number(row[field]) >= 0) item[key2] = Number(row[field]);
  }
  return item;
}
function isPlexSeries(row) {
  return !!(row?.provider === "plex" && row.kind === "series" && ID.test(row.sourceId ?? "") && row.id === "plex-series-" + row.sourceId && row.episodeDiscovery === "plex-api" && row.freeGuestVerified === true && plexOfficial(row.official, "series"));
}
function resolvePlex(item, { signal, client = guest, continuePlayback = false } = {}) {
  signal?.throwIfAborted();
  const official2 = plexOfficial(item?.official, item?.kind);
  if (item?.provider !== "plex" || item.freeGuestVerified !== true || !ID.test(item.sourceId ?? "") || !official2 || PRIVATE.some((key2) => key2 in item) || item.id !== "plex-" + (item.kind === "film" ? "movie" : item.kind === "episode" ? "episode" : "series") + "-" + item.sourceId) throw Error("This Plex title has no verified official player address.");
  if (item.kind === "series") return { kind: "external", url: official2, notice: "Choose an available free episode from the show listing." };
  return client.playback(item, { signal, continuePlayback });
}
function plexMediaAddress(raw, prefix) {
  if (typeof raw !== "string" || raw.startsWith("//")) throw Error("Invalid Plex media address.");
  const url = new URL(raw, API);
  if (!safeUrl(url.href, ["vod.provider.plex.tv"]) || url.hash || prefix && !url.pathname.startsWith(prefix)) throw Error("Plex returned an unexpected media endpoint.");
  return url.href;
}
function selector(raw, name, value) {
  const url = new URL(raw);
  if (url.searchParams.has(name)) {
    if (url.searchParams.getAll(name).length !== 1 || url.searchParams.get(name) !== value) throw Error("Plex changed a required playback selector.");
    return raw;
  }
  return raw + (url.search ? "&" : "?") + encodeURIComponent(name) + "=" + encodeURIComponent(value);
}
function plexGuestAddress(raw, token) {
  const safe = plexMediaAddress(raw), url = new URL(safe);
  if ([...url.searchParams.keys()].some((key2) => key2.toLowerCase() === "x-plex-token")) throw Error("Plex supplied an unexpected embedded guest credential.");
  return selector(safe, "X-Plex-Token", token);
}
var PlexGuest = class {
  constructor({ fetchImpl = (...args) => globalThis.fetch(...args), clientId = crypto.randomUUID() } = {}) {
    this.fetchImpl = fetchImpl;
    this.clientId = clientId;
  }
  headers() {
    return { Accept: "application/json", "Content-Type": "application/json", "X-Plex-Product": "Plex Mediaverse", "X-Plex-Client-Identifier": this.clientId, "X-Plex-Platform": "Web", "X-Plex-Device": "Browser", "X-Plex-Language": "en", "X-Plex-Provider-Version": "7.6.0" };
  }
  async response(url, { signal, post = false, token } = {}) {
    const destination = new URL(url);
    if (destination.href !== AUTH && destination.origin !== API || token && destination.origin !== API) throw Error("Plex credentials cannot leave their provider service.");
    const r = await this.fetchImpl(url, { method: post ? "POST" : "GET", headers: { ...this.headers(), ...token ? { "X-Plex-Token": token } : {} }, credentials: "omit", redirect: "error", cache: "no-store", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(35e3)]) : AbortSignal.timeout(35e3) });
    if (!r.ok) {
      const error = Error("Plex returned HTTP " + r.status + ".");
      error.status = r.status;
      throw error;
    }
    const text3 = await r.text();
    if (text3.length > 32e6) throw Error("Plex returned too much metadata.");
    return JSON.parse(text3);
  }
  async session(signal) {
    if (this.token && Date.now() - this.created < 15e5) return this.token;
    for (let attempt = 0; attempt < 2; attempt++) {
      signal?.throwIfAborted();
      if (!this.pending) {
        const task2 = this.response(AUTH, { post: true, signal }).then((row) => {
          if (row.anonymous !== true || typeof row.authToken !== "string" || !row.authToken) throw Error("Plex\u2019s ordinary guest session is unavailable.");
          this.token = row.authToken;
          this.created = Date.now();
          return this.token;
        }).finally(() => {
          if (this.pending === task2) this.pending = null;
        });
        this.pending = task2;
      }
      try {
        return await this.pending;
      } catch (error) {
        if (attempt || signal?.aborted || error.name !== "AbortError") throw error;
      }
    }
  }
  async api(path, { signal } = {}) {
    const url = new URL(path, API);
    if (url.origin !== API || !url.pathname.startsWith("/library/") || url.username || url.password || url.hash) throw Error("Unsupported Plex metadata address.");
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.session(signal);
      try {
        const data = await this.response(url.href, { signal, token });
        if (data?.MediaContainer?.identifier !== "tv.plex.provider.vod") throw Error("Plex returned a different metadata provider.");
        return data.MediaContainer;
      } catch (error) {
        if (![401, 403].includes(error.status) || attempt) throw error;
        if (this.token === token) this.token = "";
      }
    }
  }
  async playback(item, { signal, continuePlayback = false } = {}) {
    signal?.throwIfAborted();
    if (item?.provider !== "plex" || item.freeGuestVerified !== true || !ID.test(item.sourceId ?? "") || !["film", "episode"].includes(item.kind) || item.mode !== "plex-publisher" || item.id !== "plex-" + (item.kind === "film" ? "movie" : "episode") + "-" + item.sourceId) throw Error("Invalid Plex video.");
    const token = await this.session(signal), queue = new URL("/playQueues", API);
    queue.search = new URLSearchParams({ uri: "provider://tv.plex.provider.vod/library/metadata/" + item.sourceId, type: "video", continuous: "1" });
    const reply = await this.response(queue.href, { signal, post: true, token }), container = reply.MediaContainer;
    if (container?.identifier !== "tv.plex.provider.vod" || container.playQueueSelectedItemID === void 0 || container.playQueueSelectedItemID === null || !Array.isArray(container.Metadata)) throw Error("Plex returned a different playback provider.");
    const rows = container.Metadata.filter((row2) => String(row2.playQueueItemID) === String(container.playQueueSelectedItemID) && row2.ratingKey === item.sourceId);
    if (rows.length !== 1) throw Error("Plex did not authorize this exact title.");
    const row = rows[0];
    if (row.type !== (item.kind === "film" ? "movie" : "episode") || !plexFree(row)) throw Error("This Plex title is not currently free to guests.");
    const candidates = (row.Media ?? []).flatMap((media2) => (media2.Part ?? []).map((part2) => ({ media: media2, part: part2 }))), chosen = candidates.find((c) => c.media.protocol === "dash" && c.part.drm === "widevine" && c.part.license) || candidates.find((c) => c.media.protocol === "dash" && !yes(c.media.drm) && !c.part.drm);
    if (!chosen) return { kind: "external", url: plexOfficial(item.official, item.kind), notice: "Plex did not offer a supported DASH edition for this browser. Use its original player." };
    const { media, part } = chosen, protectedVideo = part.drm === "widevine", ads = row.Ad;
    if (!Array.isArray(ads) || ads.length !== 1 || ads[0].type !== "vmap") throw Error("Plex needs an advertising schedule this player cannot retain.");
    let url = selector(plexMediaAddress(part.key, "/library/parts/"), "includeAllStreams", "1");
    if (protectedVideo) url = selector(url, "X-Plex-DRM", "widevine");
    const ad = plexMediaAddress(ads[0].url);
    if (new URL(ad).pathname !== "/vmap") throw Error("Plex changed its advertising endpoint.");
    const adTag = plexGuestAddress(ad, token);
    const owned = /* @__PURE__ */ new Set([token]);
    const authorizeRequest = async (type, request7, { signal: signal2 } = {}) => {
      signal2?.throwIfAborted();
      request7.allowCrossSiteCredentials = false;
      const current = await this.session(signal2);
      owned.add(current);
      request7.uris = request7.uris.map((raw) => {
        const u = new URL(raw);
        if (u.protocol === "data:") return raw;
        if (!safeUrl(raw)) throw Error("Plex supplied an insecure media request.");
        const credentialKeys = [...u.searchParams.keys()].filter((k) => k.toLowerCase() === "x-plex-token");
        if (u.origin !== API) {
          if (credentialKeys.length) throw Error("Plex credentials cannot leave their provider API.");
          return raw;
        }
        if (!u.pathname.startsWith("/library/parts/") && !u.pathname.startsWith("/library/streams/")) throw Error("Unsupported Plex media request.");
        if (credentialKeys.length) {
          if (credentialKeys.length !== 1 || !owned.has(u.searchParams.get(credentialKeys[0]))) throw Error("Plex supplied a different guest credential.");
          u.searchParams.delete(credentialKeys[0]);
          raw = u.href;
        }
        return plexGuestAddress(raw, current);
      });
      for (const key2 of Object.keys(request7.headers ?? {})) if (/^x-plex-|^authorization$/i.test(key2)) delete request7.headers[key2];
    };
    const tracks = (part.Stream ?? []).filter((t) => Number(t.streamType) === 3 && String(t.formats ?? "").split(",").includes("vtt")).map((t) => ({ url: plexGuestAddress(selector(plexMediaAddress(t.key, "/library/streams/"), "format", "vtt"), token), label: plainText(t.language ?? t.languageCode ?? "Captions"), language: plainText(t.languageCode ?? "und") }));
    const drm = protectedVideo ? { licenseUrl: selector(plexMediaAddress(part.license, "/library/parts/"), "X-Plex-DRM", "widevine"), refreshLicense: async ({ signal: signal2 } = {}) => {
      signal2?.throwIfAborted();
      return selector(plexMediaAddress(part.license, "/library/parts/"), "X-Plex-DRM", "widevine");
    } } : void 0;
    return { kind: "dash", url, drm, clear: !protectedVideo, tracks, beforeRequest: authorizeRequest, continuePlayback, createAds: (ima, options) => new PublisherAds(ima, { ...options, adTag, strictErrors: true }) };
  }
  async children(sourceId, { signal } = {}) {
    if (!ID.test(sourceId)) throw Error("Invalid Plex show or season.");
    let offset = 0, total;
    const result = [], ids = /* @__PURE__ */ new Set();
    do {
      const data = await this.api("/library/metadata/" + sourceId + "/children?" + new URLSearchParams({ availabilityType: "free", "X-Plex-Container-Start": String(offset), "X-Plex-Container-Size": "100" }), { signal });
      const rows = data.Metadata ?? [], count = Number(data.size), reported = Number(data.totalSize);
      if (!Array.isArray(rows) || Number(data.offset ?? 0) !== offset || !Number.isSafeInteger(count) || count < 0 || rows.length !== count || !Number.isSafeInteger(reported) || reported < 0 || total !== void 0 && total !== reported || !count && offset < reported) throw Error("The Plex season/episode directory is incomplete.");
      total = reported;
      for (const row of rows) {
        if (!ID.test(row.ratingKey ?? "") || ids.has(row.ratingKey)) throw Error("Plex repeated an episode page.");
        ids.add(row.ratingKey);
        result.push(row);
      }
      offset += count;
      if (offset > total) throw Error("Plex episode counts do not reconcile.");
    } while (offset < total);
    return result;
  }
  async detail(sourceId, { signal } = {}) {
    if (!ID.test(sourceId)) throw Error("Invalid Plex title.");
    const data = await this.api("/library/metadata/" + sourceId, { signal });
    const row = data.Metadata?.find((row2) => row2.ratingKey === sourceId);
    if (!row || data.Metadata.length !== 1) throw Error("This Plex title is unavailable.");
    return row;
  }
  async series(show, { signal } = {}) {
    if (!isPlexSeries(show)) throw Error("Invalid Plex show.");
    const current = await this.detail(show.sourceId, { signal });
    if (current.type !== "show" || !plexFree(current)) throw Error("This Plex show is no longer available to free guests.");
    const seasons = await this.children(show.sourceId, { signal }), items = [], seen = /* @__PURE__ */ new Set();
    for (const season of seasons) {
      if (season.type !== "season" || season.parentRatingKey !== show.sourceId) throw Error("Plex returned an inconsistent season owner.");
      for (const row of await this.children(season.ratingKey, { signal })) {
        if (row.type !== "episode" || row.parentRatingKey !== season.ratingKey || row.grandparentRatingKey !== show.sourceId) throw Error("Plex returned an inconsistent episode owner.");
        if (!plexFree(row) || !Array.isArray(row.Media) || !row.Media.length) continue;
        const item = normalizePlex(row, { series: show, categories: show.categories });
        if (seen.has(item.id)) throw Error("Plex repeated an episode across seasons.");
        seen.add(item.id);
        items.push(item);
      }
    }
    items.sort((a, b) => (a.seasonNumber ?? 1e9) - (b.seasonNumber ?? 1e9) || (a.episodeNumber ?? 1e9) - (b.episodeNumber ?? 1e9) || a.id.localeCompare(b.id));
    return { schema: 1, provider: "plex", complete: true, seriesId: show.id, checkedAt: (/* @__PURE__ */ new Date()).toISOString(), seasonCount: seasons.length, items };
  }
};
var guest = new PlexGuest();
function validatePlexEpisodes(show, value) {
  if (!isPlexSeries(show) || value?.schema !== 1 || value.provider !== "plex" || value.complete !== true || value.seriesId !== show.id || !Number.isFinite(Date.parse(value.checkedAt)) || !Array.isArray(value.items) || new Set(value.items.map((row) => row.id)).size !== value.items.length) throw Error("The complete Plex episode list could not be verified.");
  for (const row of value.items) if (row.id !== "plex-episode-" + row.sourceId || !ID.test(row.sourceId ?? "") || row.provider !== "plex" || row.kind !== "episode" || row.mode !== "plex-publisher" || row.seriesId !== show.id || row.freeGuestVerified !== true || PRIVATE.some((key2) => key2 in row) || !plexOfficial(row.official, "episode") || !row.title) throw Error("Plex episode ownership or metadata is invalid.");
  return value;
}
var metadataCache = "sheepbox-library-data-v1";
var scope = new URL("../", import.meta.url);
var indexWrites = /* @__PURE__ */ new Map();
var cacheUrl = (part) => new URL("data/plex/" + part, scope).href;
async function readCached(part) {
  try {
    const r = await (await caches.open(metadataCache)).match(cacheUrl(part));
    return r ? await r.json() : null;
  } catch {
    return null;
  }
}
async function saveCached(value) {
  try {
    const cache = await caches.open(metadataCache);
    await cache.put(cacheUrl("series/" + value.seriesId.slice(12) + ".json"), new Response(JSON.stringify(value), { headers: { "Content-Type": "application/json" } }));
    const groups = /* @__PURE__ */ new Map();
    for (const row of value.items) {
      const prefix = row.sourceId.slice(0, 2);
      if (!groups.has(prefix)) groups.set(prefix, {});
      groups.get(prefix)[row.sourceId] = value.seriesId;
    }
    await Promise.all([...groups].map(([prefix, entries]) => {
      const job = (indexWrites.get(prefix) ?? Promise.resolve()).catch(() => {
      }).then(async () => {
        const previous = await readCached("index/" + prefix + ".json");
        const safe = Object.fromEntries(Object.entries(previous ?? {}).filter(([id, show]) => ID.test(id) && /^plex-series-[a-f0-9]{24}$/.test(show)));
        await cache.put(cacheUrl("index/" + prefix + ".json"), new Response(JSON.stringify({ ...safe, ...entries }), { headers: { "Content-Type": "application/json" } }));
      });
      indexWrites.set(prefix, job);
      return job;
    }));
  } catch {
  }
}
async function loadPlexSeries(show, { signal, client = guest, force = false } = {}) {
  signal?.throwIfAborted();
  const cached = await readCached("series/" + show.sourceId + ".json");
  let previous;
  try {
    if (cached) previous = validatePlexEpisodes(show, cached);
  } catch {
  }
  signal?.throwIfAborted();
  if (!force && previous && Date.now() - Date.parse(previous.checkedAt) >= 0 && Date.now() - Date.parse(previous.checkedAt) < 216e5) return previous;
  try {
    const value = validatePlexEpisodes(show, await client.series(show, { signal }));
    signal?.throwIfAborted();
    await saveCached(value);
    return value;
  } catch (error) {
    signal?.throwIfAborted();
    if (previous) return { ...previous, retained: true };
    throw error;
  }
}

// web/src/pluto.mjs
var NATIVE = /^[a-f0-9]{24}$/;
var CMS = /^[1-9]\d{0,19}$/;
var privateFields2 = ["token", "authToken", "sessionJwt", "headers", "cookies", "streams", "url", "adTag", "license", "session", "sessionId"];
function plutoOfficial(row) {
  const value = safeUrl(row?.official, ["pluto.tv"]);
  if (!value) return "";
  const url = new URL(value);
  if (url.protocol !== "https:" || url.search || url.hash || /%2f|%5c|%2e/i.test(url.pathname)) return "";
  if (row.kind === "film") return NATIVE.test(row.sourceId ?? "") && url.pathname === "/us/movies/" + row.sourceId + "/" ? value : "";
  if (row.kind === "live") return CMS.test(row.sourceId ?? "") && url.pathname === "/us/watch/live-tv/" + row.sourceId + "/" ? value : "";
  if (row.kind === "series") {
    const slug2 = typeof row.slug === "string" && /^[A-Za-z0-9_-]+$/.test(row.slug) && url.pathname === "/us/shows/" + row.slug + "/";
    if (row.sourceNamespace === "cms") return CMS.test(row.sourceId ?? "") && (url.pathname === "/us/shows/" + row.sourceId + "/" || slug2) ? value : "";
    const canonical = CMS.test(row.canonicalSourceId ?? "") && url.pathname === "/us/shows/" + row.canonicalSourceId + "/";
    return NATIVE.test(row.sourceId ?? "") && (canonical || slug2) ? value : "";
  }
  return "";
}
function resolvePluto(item, { signal } = {}) {
  signal?.throwIfAborted();
  const url = plutoOfficial(item);
  if (item?.provider !== "pluto" || item.freeGuestVerified !== true || item.isLocked === true || item.isContentAccessibleInCMS === false || !url || privateFields2.some((key2) => key2 in item)) throw Error("This Pluto title has no verified official player address.");
  return { kind: "external", url, notice: "Pluto\u2019s official player checks current free access, region, captions and advertising." };
}

// web/src/publishers.mjs
function publisherEmbedUrl(value) {
  const url = safeUrl(value);
  if (!url) return "";
  const u = new URL(url);
  if (u.search || u.hash) return "";
  if (u.hostname === "www.nfb.ca" && /^\/film\/[A-Za-z0-9][A-Za-z0-9_-]{0,199}\/embed\/player\/$/.test(u.pathname)) return url;
  if (u.hostname === "player.pbs.org" && /^\/viralplayer\/[1-9]\d{5,11}\/$/.test(u.pathname)) return url;
  if (u.hostname === "www.youtube-nocookie.com" && /^\/embed\/[A-Za-z0-9_-]{11}$/.test(u.pathname)) return url;
  if (u.hostname === "embed.france24.com" && u.pathname === "/en/live") return url;
  if (u.hostname === "www.euronews.com" && u.pathname === "/embed/live") return url;
  if (u.hostname === "www.redbull.tv" && /^\/en(?:_US)?\/embed\/rrn:content:films:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(u.pathname)) return url;
  return "";
}

// web/src/newson.mjs
var API2 = "https://newson-api.triple-it.nl/v5api/";
var numericId = (value) => /^[1-9]\d{0,17}$/.test(String(value ?? ""));
var deviceId = globalThis.crypto.randomUUID();
var lastCompletedAdSeconds = 0;
async function request(path, { signal } = {}) {
  if (!(path === "search?query=" || /^detail\/station\/[1-9]\d{0,17}$/.test(path) || /^item\/(?:program|clip|stream)\/[1-9]\d{0,17}$/.test(path))) {
    throw Error("Unsupported NewsON request.");
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 25e3);
  try {
    const response = await fetch(API2 + path + (path.includes("?") ? "&" : "?") + "platformType=website", {
      signal: controller.signal,
      credentials: "omit",
      cache: "no-store",
      headers: { "X-deviceId": deviceId, "X-advertiserId": "" }
    });
    if (!response.ok) throw Error(`NewsON returned HTTP ${response.status}.`);
    const text3 = await response.text();
    if (text3.length > 16e6) throw Error("The NewsON response is too large.");
    return JSON.parse(text3);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
function station(row) {
  if (row?.type !== "STATION" || !numericId(row.id) || !plainText(row.name)) return null;
  return {
    id: String(row.id),
    name: plainText(row.name),
    state: plainText(row.state),
    city: plainText(row.city),
    image: safeUrl(row.logoUrl) || "",
    tags: Array.isArray(row.tags) ? row.tags.filter((tag) => ["LIVE", "ALWAYSON"].includes(tag)) : []
  };
}
function detailStation(data, id) {
  const selected = station(data?.item?.station);
  if (!selected || selected.id !== String(id)) throw Error("NewsON returned another or unavailable station.");
  return selected;
}
function liveChoice(data) {
  for (const key2 of ["live", "alwayson"]) {
    const row = data?.item?.playables?.[key2];
    if (row && ["program", "stream"].includes(row.videoType) && numericId(row.id)) {
      return { type: row.videoType, id: String(row.id) };
    }
  }
  return null;
}
function latestChoice(data, stationId) {
  const currentLive = data?.item?.playables?.live;
  const rows = Array.isArray(data?.rows) ? data.rows : [];
  if (rows.length > 1e3) throw Error("NewsON returned an unexpected station directory.");
  return rows.filter((row) => row.type === "VOD_ROW").flatMap((row) => {
    if (!Array.isArray(row.items) || row.items.length > 1e4) throw Error("NewsON returned an unexpected video directory.");
    return row.items;
  }).filter((row) => row?.type === "VOD" && row.videoType === "program" && numericId(row.id) && String(row.station?.id) === String(stationId) && plainText(row.title) && !(currentLive?.videoType === "program" && String(currentLive.id) === String(row.id))).sort((a, b) => (Number(b.airDate) || 0) - (Number(a.airDate) || 0)).map((row) => ({ type: "program", id: String(row.id) }))[0] || null;
}
function offer(data, stationId, choice, live, lastAdEnded = 0) {
  const item = data?.item;
  if (String(item?.id) !== choice.id || item?.videoType !== choice.type || String(item?.station?.id) !== String(stationId) || data.isLive !== live) {
    throw Error("NewsON returned a different or unavailable media offer.");
  }
  if (data.adBreakCheck !== false) throw Error("This NewsON stream requires unsupported live ad-break negotiation.");
  const source = Array.isArray(data.sources) ? data.sources[0] : null;
  const url = safeUrl(source?.file);
  if (source?.type !== "HLS" || !url || source.drm || source.licenseUrl || source.keySystems || data.drm) {
    throw Error("NewsON did not offer supported guest HLS playback.");
  }
  if (!Number.isFinite(lastAdEnded) || lastAdEnded < 0 || lastAdEnded > 1e11) {
    throw Error("Invalid NewsON completed-ad time.");
  }
  const template = typeof data.ads?.default === "string" ? data.ads.default : "";
  const adTag = template.replaceAll("{date}", String(Math.floor(lastAdEnded)));
  if (adTag && (!safeUrl(adTag) || /\{[^}]*\}/.test(adTag))) throw Error("NewsON returned an unsupported advertising schedule.");
  return { kind: "hls", url, adTag, live, nowPlaying: plainText(item.title), tracks: [] };
}
async function resolveNewsOn(item, { signal, lastAdEnded = lastCompletedAdSeconds } = {}) {
  const id = String(item?.sourceId ?? "");
  if (!numericId(id) || !["newson-live", "newson-latest"].includes(item.mode)) throw Error("Invalid NewsON station.");
  const detail = await request("detail/station/" + id, { signal });
  detailStation(detail, id);
  const live = item.mode === "newson-live";
  const choice = live ? liveChoice(detail) : latestChoice(detail, id);
  if (!choice) throw Error(live ? "This NewsON station is not currently live." : "This station has no current guest newscast.");
  const data = await request("item/" + choice.type + "/" + choice.id, { signal });
  return {
    ...offer(data, id, choice, live, lastAdEnded),
    onAdComplete: () => {
      lastCompletedAdSeconds = Math.floor(Date.now() / 1e3);
    }
  };
}

// web/src/xumo.mjs
var SITE = "https://play.xumo.com/live-guide";
var API_ORIGIN = "https://valencia-app-mds.xumo.com";
var CONFIG_ORIGIN = "https://valencia-app.xumo.com";
var channelId = (value) => /^[1-9]\d{0,11}$/.test(String(value ?? ""));
var assetId = (value) => /^XM[A-Z0-9]{6,24}$/.test(String(value ?? ""));
async function request2(url, { signal, json = true } = {}) {
  const address = new URL(url);
  if (![new URL(SITE).origin, API_ORIGIN, CONFIG_ORIGIN].includes(address.origin)) throw Error("Unsupported Xumo metadata service.");
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 25e3);
  try {
    const response = await fetch(address.href, { signal: controller.signal, credentials: "omit", cache: "no-store" });
    if (!response.ok) throw Error(`Xumo returned HTTP ${response.status}.`);
    const text3 = await response.text();
    if (text3.length > 12e6) throw Error("The Xumo response is too large.");
    return json ? JSON.parse(text3) : text3;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
async function configuration({ signal } = {}) {
  const html = await request2(SITE, { signal, json: false });
  const raw = html.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/)?.[1];
  const config = raw ? JSON.parse(raw).runtimeConfig : null;
  if (!config || config.XUMO_API_URL !== "valencia-app-mds.xumo.com" || config.CHANNEL_LIST_PATH !== "/proxy/channels/list" || !/^\d{1,12}$/.test(String(config.CHANNEL_LIST_ID)) || !/^[A-Za-z0-9_-]{1,100}$/.test(config.CHANNEL_LIST_GEO_ID) || config.CONFIG_URL !== CONFIG_ORIGIN + "/config" || !/^[\w.-]{1,100}$/.test(config.APP_VERSION)) {
    throw Error("Xumo has changed its public website configuration.");
  }
  return config;
}
async function directory(config, { signal } = {}) {
  const url = new URL(API_ORIGIN + "/v2" + config.CHANNEL_LIST_PATH + "/" + config.CHANNEL_LIST_ID + ".json");
  url.searchParams.set("sort", "hybrid");
  url.searchParams.set("geoId", config.CHANNEL_LIST_GEO_ID);
  const data = await request2(url, { signal });
  const rows = data?.channel?.item;
  if (!Array.isArray(rows) || !rows.length || rows.length > 2e3) throw Error("Xumo did not return a current channel directory.");
  const liveRows = rows.filter((row) => row?.properties?.is_live === "true");
  if (liveRows.some((row) => !channelId(row.guid?.value) || !plainText(row.title))) throw Error("Xumo returned an invalid live channel.");
  const ids = liveRows.map((row) => String(row.guid.value));
  if (new Set(ids).size !== ids.length) throw Error("Xumo repeated a live channel identity.");
  return liveRows;
}
function activeAssets(broadcast) {
  const rows = Array.isArray(broadcast.assets) ? broadcast.assets : [];
  if (rows.length > 200) throw Error("Xumo returned an unexpected current program list.");
  const now = Date.now() / 1e3;
  return rows.filter((row) => Number(row.timestamps?.start) <= now && Number(row.timestamps?.end) > now && assetId(row.id)).slice(0, 4);
}
function explicitTracking(data) {
  return ["trackingUrl", "tracking_url", "adTrackingUrl", "ssaiTrackingUrl"].some((key2) => !!data?.[key2]);
}
function directOffer(broadcast) {
  if (broadcast.drm || broadcast.licenseUrl || explicitTracking(broadcast)) throw Error("Xumo returned an unsupported protected or client-tracked live offer.");
  if (Array.isArray(broadcast.ssaiStreamUrls)) {
    if (broadcast.ssaiStreamUrls.length > 100) throw Error("Xumo returned an unexpected source list.");
    const row = broadcast.ssaiStreamUrls.find((source) => /mpegurl/i.test(source?.mimeType ?? "") && safeUrl(source?.url));
    if (row) {
      if (row.drm || row.licenseUrl || explicitTracking(row)) throw Error("Xumo returned an unsupported protected or client-tracked source.");
      return row.url;
    }
  }
  return safeUrl(broadcast.ssaiStreamUrl) ? broadcast.ssaiStreamUrl : "";
}
function assetOffer(asset) {
  if (!Array.isArray(asset.providers) || asset.providers.length > 100) return "";
  for (const provider of asset.providers) {
    if (!Array.isArray(provider.sources) || provider.sources.length > 100) continue;
    for (const source of provider.sources) {
      if (!/mpegurl/i.test(source?.produces ?? "") || !safeUrl(source.uri)) continue;
      if (source.drm && Object.keys(source.drm).length || source.licenseUrl || source.keySystem || explicitTracking(source)) continue;
      return source.uri;
    }
  }
  return "";
}
function browserIdentity() {
  const agent = globalThis.navigator?.userAgent ?? "";
  const platform = globalThis.navigator?.userAgentData?.platform;
  const os = platform || (/Windows/.test(agent) ? "Windows" : /Android/.test(agent) ? "Android" : /iPhone|iPad/.test(agent) ? "iOS" : /Mac OS/.test(agent) ? "macOS" : /Linux/.test(agent) ? "Linux" : "");
  const version = /Windows NT ([\d.]+)/.exec(agent)?.[1] || /Android ([\d.]+)/.exec(agent)?.[1] || /(?:iPhone OS|CPU OS|Mac OS X) ([\d_]+)/.exec(agent)?.[1]?.replaceAll("_", ".") || "";
  return { os, version };
}
function replaceMacros(template, { row, config, players, iab, asset }) {
  const identity = browserIdentity();
  const genre = Array.isArray(row.genre) ? row.genre : [];
  const href = globalThis.location?.href || "https://sheepman90s.github.io/sheepbox-releases/watch/";
  const duration = Number(asset?.duration ?? asset?.runtime);
  const firstProvider = asset?.providers?.[0];
  const values = {
    PLATFORM: "desktopweb",
    // The current publisher web player uses this literal.
    PLATFORM_CHILD: players.platformChild || "desktop",
    DEVICETYPE: players.devicetype || "2-Personal_Computer",
    IFA_TYPE: players.ifa_type || "dpid",
    IFA: "",
    DEVICEID: "",
    PPID: "",
    PUID: "",
    AMZN_APP_ID: "",
    LAT: "",
    LON: "",
    DEVICE_MAKE: "",
    DEVICE_MODEL: "",
    OS: identity.os,
    OS_VERSION: identity.version,
    IS_LAT: "1",
    LMT: "1",
    LIMITED_AD_TRACKING: "1",
    CCPA_VALUE: "1YYN",
    GPP: "",
    GPP_SID: "",
    PUBLICA_SITE_ID: players.site_id || "",
    APP_VERSION: config.APP_VERSION,
    APP_BUNDLE: "",
    APP_STORE_URL: "",
    APP_NAME: "xumo",
    IAB_CONTENT_CATEGORY: iab[genre[0]?.genreId] || "",
    CONTENT_GENRE: genre.map((value) => plainText(value.value)).filter(Boolean).join(","),
    CONTENT_LANGUAGE: "en",
    CONTENT_RATING: "",
    CHANNEL_ID: String(row.guid.value),
    REFERRER_URL: href,
    DESCRIPTION_URL: href,
    TIMESTAMP: String(Date.now()),
    WIDTH: String(globalThis.innerWidth || Number(players.width) || 1280),
    HEIGHT: String(globalThis.innerHeight || Number(players.height) || 720),
    CBSN_CSID: "vcbs_xumo_desktop_web_live_cbsnews",
    DABL_CSID: "vcbs_xumo_desktop_web_live_dabl",
    ETONLINE_CSID: "vcbs_xumo_desktop_web_live_etonline",
    CBSSPORTS_CSID: "vcbs_xumo_desktop_web_live_cbssports"
  };
  if (assetId(asset?.id)) values.ASSET_ID = asset.id;
  if (plainText(asset?.title)) values.CONTENT_TITLE = plainText(asset.title);
  if (Number.isFinite(duration) && duration > 0) values.CONTENT_LENGTH = String(duration);
  if (firstProvider?.id) values.PROVIDER_ID = String(firstProvider.id);
  if (firstProvider?.title) values.PROVIDER_NAME = plainText(firstProvider.title);
  const unknown = /* @__PURE__ */ new Set();
  let resolved = template.replace(/\[([^\]]+)\]/g, (_, name) => {
    const key2 = name.toUpperCase();
    if (!(key2 in values)) unknown.add(key2);
    return encodeURIComponent(values[key2] ?? "");
  }).replace(/3-Connected_TV/gi, "2-Personal_Computer");
  if (unknown.size || /\[[^\]]+\]|%5B[^\s]*%5D/i.test(resolved)) throw Error("Xumo requires unsupported live advertising metadata.");
  if (!safeUrl(resolved)) throw Error("Xumo returned an invalid live stream.");
  if (typeof players.site_name !== "string" || typeof players.site_page !== "string") throw Error("Xumo advertising configuration is incomplete.");
  resolved += (resolved.includes("?") ? "&" : "?") + "ads.site_name=" + encodeURIComponent(players.site_name) + "&ads.site_page=" + encodeURIComponent(players.site_page);
  return resolved;
}
async function resolveXumo(item, { signal } = {}) {
  const id = String(item?.sourceId ?? "");
  if (item.mode !== "xumo-live" || !channelId(id)) throw Error("Invalid Xumo live channel.");
  const config = await configuration({ signal });
  const rows = await directory(config, { signal });
  const row = rows.find((value) => String(value.guid.value) === id);
  if (!row) throw Error("This Xumo channel is not currently available in your region.");
  const [broadcast, players, iab] = await Promise.all([
    request2(API_ORIGIN + "/v2/channels/channel/" + id + "/broadcast.json?hour=" + (/* @__PURE__ */ new Date()).getUTCHours(), { signal }),
    request2(config.CONFIG_URL + "/players.json", { signal }),
    request2(config.CONFIG_URL + "/iab-genre-mapping.json", { signal })
  ]);
  let template = directOffer(broadcast);
  let current;
  if (!template) {
    for (const active2 of activeAssets(broadcast)) {
      const asset = await request2(API_ORIGIN + "/v2/assets/asset/" + active2.id + ".json?f=providers&f=title", { signal });
      template = assetOffer(asset);
      if (template) {
        current = asset;
        break;
      }
    }
  }
  if (!template) throw Error("Xumo did not offer a current supported live stream.");
  if (!current && /\[(?:ASSET_ID|CONTENT_TITLE|CONTENT_LENGTH|PROVIDER_ID|PROVIDER_NAME)\]/i.test(template)) {
    const active2 = activeAssets(broadcast)[0];
    if (active2) current = await request2(API_ORIGIN + "/v2/assets/asset/" + active2.id + ".json?f=providers&f=title&f=duration&f=runtime", { signal });
  }
  const url = replaceMacros(template, { row, config, players, iab, asset: current });
  return { kind: "hls", url, adTag: "", live: true, tracks: [], nowPlaying: plainText(current?.title) };
}

// web/src/cw.mjs
var FEED = "https://data.cwtv.com/feed/app-2/landing/epg/";
var SITE2 = "https://www.cwtv.com/channels/";
var validSlug = (value) => /^[a-z0-9][a-z0-9_-]{0,199}$/.test(String(value ?? ""));
var guest2 = globalThis.crypto.randomUUID();
var flag = (value) => value === true || value === 1 || ["true", "1", "yes"].includes(String(value ?? "").toLowerCase());
async function request3(url, { signal, json = true } = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 25e3);
  try {
    const response = await fetch(url, { signal: controller.signal, credentials: "omit", cache: "no-store" });
    if (!response.ok) throw Error(`The CW returned HTTP ${response.status}.`);
    const text3 = await response.text();
    if (text3.length > 12e6) throw Error("The CW response is too large.");
    return json ? JSON.parse(text3) : text3;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
function eligible(row) {
  return validSlug(row?.slug) && !!plainText(row?.title) && row.stream_type === "hls" && !!safeUrl(row.stream_url) && !row.preplay_url && !row.preroll && !row.asset_key && !row.authentication_key && !flag(row.is_adobe_pass_gated) && !flag(row.requiresAuthentication) && !flag(row.isPremium) && !flag(row.is_drm) && !flag(row.has_drm) && !row.drm_media?.length && !row.drm_media_items?.length;
}
async function directory2({ signal } = {}) {
  const rows = [];
  let total;
  for (let page = 1; page <= 100; page++) {
    const data = await request3(FEED + `page_${page}/pagesize_75/device_web/apiversion_24/`, { signal });
    if (data.result !== "ok" || !Array.isArray(data.channels) || data.channels.length > 75 || data.page !== page || !Number.isInteger(data.channel_count) || data.channel_count < 0 || data.channel_count > 7500) {
      throw Error("The CW live directory has changed.");
    }
    if (total === void 0) total = data.channel_count;
    if (total !== data.channel_count) throw Error("The CW live directory changed during loading.");
    if (!data.channels.length) break;
    rows.push(...data.channels);
    if (rows.length >= total) break;
  }
  if (!rows.length || rows.length !== total || new Set(rows.map((row) => row.slug)).size !== rows.length) {
    throw Error("The CW live directory is incomplete or repeated.");
  }
  return rows;
}
function advertisingConfiguration(html) {
  const match = /"fast_params"\s*:/.exec(html);
  if (!match) throw Error("The CW publisher advertising configuration is unavailable.");
  const start = html.indexOf("{", match.index + match[0].length);
  if (start < 0) throw Error("The CW publisher advertising configuration is incomplete.");
  let depth = 0, quoted = false, escaped = false;
  for (let index = start; index < Math.min(html.length, start + 1e5); index++) {
    const character = html[index];
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') quoted = false;
    } else if (character === '"') quoted = true;
    else if (character === "{") depth++;
    else if (character === "}" && --depth === 0) {
      const params = JSON.parse(html.slice(start, index + 1));
      if (!params || Array.isArray(params) || Object.keys(params).length > 100 || !Object.keys(params).length) break;
      return params;
    }
  }
  throw Error("The CW publisher advertising configuration is incomplete.");
}
function currentProgramme(row) {
  const now = Date.now() / 1e3;
  if (!Array.isArray(row.programs) || row.programs.length > 5e3) return "";
  const current = row.programs.find((program) => Number(program.program_start_ts) <= now && Number(program.program_end_ts) > now);
  return current ? [plainText(current.title), plainText(current.subtitle)].filter(Boolean).join(" \u2014 ") : "";
}
async function resolveCw(item, { signal } = {}) {
  if (item?.mode !== "cw-live" || !validSlug(item.sourceId)) throw Error("Invalid CW live channel.");
  const [rows, html] = await Promise.all([directory2({ signal }), request3(SITE2, { signal, json: false })]);
  const row = rows.find((candidate) => candidate.slug === item.sourceId);
  if (!row || !eligible(row)) throw Error("The CW channel is unavailable or requires unsupported subscriber, advertising or protected playback.");
  const params = advertisingConfiguration(html);
  const userAgent = globalThis.navigator?.userAgent ?? "";
  const osVersion = /Windows NT ([\d.]+)/.exec(userAgent)?.[1] || /Android ([\d.]+)/.exec(userAgent)?.[1] || /(?:iPhone OS|CPU OS|Mac OS X) ([\d_]+)/.exec(userAgent)?.[1]?.replaceAll("_", ".") || "";
  const macros = {
    "{{app.rdid}}": guest2,
    "{{app.is_lat}}": "1",
    "{{app.us_privacy}}": "1YYN",
    "{{osver}}": osVersion,
    "{{UserOptOut}}": "1"
  };
  const url = new URL(row.stream_url);
  for (const [key2, raw] of Object.entries(params)) {
    if (typeof raw !== "string") throw Error("The CW returned an unsupported advertising parameter.");
    let value = raw;
    for (const [macro, replacement] of Object.entries(macros)) value = value.replaceAll(macro, replacement);
    if (value.includes("{{")) throw Error("The CW requires an unsupported advertising placeholder.");
    url.searchParams.append(key2, value);
  }
  if (/\{\{|%7B%7B/i.test(url.href)) throw Error("The CW requires unsupported live advertising metadata.");
  return { kind: "hls", url: url.href, adTag: "", live: true, tracks: [], nowPlaying: currentProgramme(row) };
}

// web/src/yupp.mjs
var API3 = "https://prod-api.yupptv.com/service/api/v1/";
var FILTER = "genreCode:all;langCode:SPO,HIN,TEL,TAM,MAL,KAN,BEN,MAR,PUN,GUJ,BAN,NEP,ORI,URD,BHO,ENG,ARA,ASM,SPA,FRE,MUS";
var CDN = [".cloudfront.net", ".vgcdn.net", ".yupptv.com", ".akamaized.net", ".yuppcdn.net", ".amagi.tv", ".sofast.tv", ".ottlive.co.in"];
var numeric = (value) => /^[1-9]\d{0,17}$/.test(String(value ?? ""));
var channelPath = (value) => typeof value === "string" && /^fast-tv\/[A-Za-z0-9_+-]{1,160}\/live$/.test(value);
var box = globalThis.crypto.randomUUID();
var guest3 = null;
var startingGuest = null;
var YUPP_COUNTRY_SOURCES = Object.freeze({
  "8": { country: "in", source: "https://www.yupptv.com/amp/channels/aajtak/live" },
  "11": { country: "in", source: "https://www.yupptv.com/amp/channels/india-today-news/live" },
  "195": { country: "in", source: "https://www.yupptv.com/amp/channels/ndtv-24x7/live" },
  "1501": { country: "in", source: "https://www.yupptv.com/amp/channels/zee-news/live" }
});
function clientDescription() {
  const ua = globalThis.navigator?.userAgent ?? "";
  const chrome = ua.match(/(?:Chrome|Chromium)\/([\d.]+)/);
  const firefox = ua.match(/Firefox\/([\d.]+)/);
  const safari = ua.match(/Version\/([\d.]+).*Safari\//);
  const node = ua.match(/Node\.js\/([\d.]+)/);
  const name = chrome ? "Chrome" : firefox ? "Firefox" : safari ? "Safari" : node ? "Node" : "SheepBox";
  const version = (chrome || firefox || safari || node)?.[1] ?? "";
  const os = /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : globalThis.process?.platform === "win32" ? "Windows" : globalThis.process?.platform === "linux" ? "Linux" : "Unknown";
  return `${name},${version},${os}`;
}
function aborted(signal) {
  if (signal?.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
}
async function request4(endpoint, query, { signal, session: session2 } = {}) {
  if (!["get/token", "tvguide/channels", "page/content", "page/stream"].includes(endpoint)) throw Error("Unsupported YuppTV request.");
  aborted(signal);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, 25e3);
  try {
    const headers = session2 ? { "box-id": box, "session-id": session2, "tenant-code": "yupptv" } : {};
    const response = await fetch(API3 + endpoint + "?" + new URLSearchParams(query), { signal: controller.signal, credentials: "omit", cache: "no-store", headers });
    if (!response.ok) {
      const error = Error(`YuppTV returned HTTP ${response.status}.`);
      error.httpStatus = response.status;
      throw error;
    }
    const text3 = await response.text();
    if (text3.length > 8e6) throw Error("The YuppTV response is too large.");
    let data;
    try {
      data = JSON.parse(text3);
    } catch {
      throw Error("YuppTV returned an unreadable response.");
    }
    if (data.status !== true || !data.response || typeof data.response !== "object") throw Error("YuppTV did not authorize this request.");
    return data;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}
async function session(signal) {
  aborted(signal);
  if (guest3 && guest3.expires > Date.now()) return guest3;
  if (!startingGuest) startingGuest = (async () => {
    const data = await request4("get/token", { tenant_code: "yupptv", box_id: box, product: "yupptv", device_id: "5", display_lang_code: "ENG", device_sub_type: clientDescription(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
    const id = data.response.sessionId;
    if (typeof id !== "string" || !id || id.length > 4096) throw Error("YuppTV did not provide a guest session.");
    guest3 = { id, expires: Date.now() + 6e5 };
    return guest3;
  })().finally(() => {
    startingGuest = null;
  });
  const current = await startingGuest;
  aborted(signal);
  return current;
}
async function withGuest(signal, action) {
  const current = await session(signal);
  try {
    return await action(current.id);
  } catch (error) {
    if (error.httpStatus !== 401) throw error;
    if (guest3 === current) guest3 = null;
    const renewed = await session(signal);
    return action(renewed.id);
  }
}
function imageUrl(value) {
  const absolute = safeUrl(value);
  if (absolute) return absolute;
  const match = String(value ?? "").match(/^([A-Za-z0-9_-]+),([A-Za-z0-9_./-]+\.(?:png|jpe?g|webp|svg))$/i);
  if (!match || match[2].split("/").includes("..")) return "";
  return `https://d229kpbsb5jevy.cloudfront.net/yupptvnew/content/${match[1]}/logos/${match[2]}`;
}
function parseYuppChannels(data) {
  const rows = data?.response?.data;
  if (data?.status !== true || !Array.isArray(rows) || rows.length > 5e3) throw Error("YuppTV did not return its free channel guide.");
  const channels = /* @__PURE__ */ new Map();
  for (const row of rows) {
    const attributes = row.target?.pageAttributes;
    if (attributes?.payType !== "F" || attributes.networkName !== "Yupp Fast" || !numeric(row.id) || !channelPath(row.target?.path)) continue;
    const id = String(row.id), title = plainText(row.display?.title).slice(0, 250);
    if (!title) continue;
    const existing = channels.get(id);
    if (existing && existing.path !== row.target.path) throw Error("YuppTV repeated a conflicting channel identity.");
    channels.set(id, { id, title, path: row.target.path, image: imageUrl(row.display?.imageUrl), language: plainText(attributes.language).slice(0, 80), genre: plainText(attributes.genre).slice(0, 100) });
  }
  return [...channels.values()];
}
function preroll(page, pageUrl) {
  const config = page?.response?.adUrlResponse;
  if (page?.status !== true || !config || !Array.isArray(config.adUrlTypes)) throw Error("YuppTV did not confirm its advertising schedule.");
  if (config.adUrlTypes.length > 1) throw Error("This YuppTV channel needs an unsupported advertising schedule.");
  if (!config.adUrlTypes.length) return "";
  const row = config.adUrlTypes[0];
  if (!["preUrl", "preRollUrl"].includes(row.urlType) || row.position?.adType !== "instream" || row.attributes?.adTag && row.attributes.adTag !== "googima") throw Error("This YuppTV channel needs an unsupported advertising format.");
  let supplied = row.url;
  if (typeof supplied === "string" && /(?:\[referrer_url\]|%5Breferrer_url%5D)/i.test(supplied)) {
    let current;
    try {
      current = new URL(pageUrl);
    } catch {
      throw Error("A browser page is required for this YuppTV advertising schedule.");
    }
    if (current.protocol !== "https:" && !(current.protocol === "http:" && ["localhost", "127.0.0.1"].includes(current.hostname))) throw Error("Unsupported YuppTV player-page context.");
    current.hash = "";
    supplied = supplied.replace(/\[referrer_url\]|%5Breferrer_url%5D/gi, encodeURIComponent(current.href));
  }
  const url = safeUrl(supplied);
  let decoded = "";
  try {
    decoded = decodeURIComponent(url);
  } catch {
    throw Error("YuppTV returned an unsupported advertising address.");
  }
  if (!url || new URL(url).hash || /[{}\[\]]/.test(decoded)) throw Error("YuppTV returned an unsupported advertising address.");
  return url;
}
function parseYuppOffer(data, channel, page, { pageUrl = globalThis.location?.href ?? "" } = {}) {
  const response = data?.response, status = response?.streamStatus, attributes = response?.pageAttributes;
  if (data?.status !== true || status?.hasAccess !== true || status.previewStreamStatus !== false || status.isParentControlled !== false || status.trailerStreamStatus === true) throw Error("YuppTV has not granted full free playback of this channel.");
  if (attributes?.payType !== "F" || attributes.networkName !== "Yupp Fast" || String(attributes.channelId) !== channel.id || !["true", true].includes(attributes.isLive)) throw Error("YuppTV returned a different, paid or non-live channel.");
  if (!Array.isArray(response.streams) || response.streams.length > 100) throw Error("YuppTV returned no supported stream.");
  const selected = response.streams.find((row) => {
    if (row.isTrailer !== false || row.keys?.licenseKey || row.keys?.certificate || row.drm || row.licenseUrl || row.keySystems || Object.keys(row.params ?? {}).length) return false;
    const url = safeUrl(row.url, CDN);
    if (!url) return false;
    const uri = new URL(url);
    return !uri.hash && uri.pathname.toLowerCase().endsWith(".m3u8");
  });
  if (!selected) throw Error("YuppTV did not offer supported clear guest HLS playback.");
  return { kind: "hls", url: selected.url, adTag: preroll(page, pageUrl), live: true, nowPlaying: plainText(attributes.liveProgramName).slice(0, 300), tracks: [] };
}
async function resolveYupp(item, { signal } = {}) {
  if (item?.mode !== "yupp-live" || !numeric(item.sourceId)) throw Error("Invalid YuppTV channel.");
  return withGuest(signal, async (session2) => {
    const channels = parseYuppChannels(await request4("tvguide/channels", { filter: FILTER }, { signal, session: session2 }));
    const channel = channels.find((row) => row.id === String(item.sourceId));
    if (!channel) throw Error("This free YuppTV channel is no longer available.");
    const [page, data] = await Promise.all([
      request4("page/content", { path: channel.path }, { signal, session: session2 }),
      request4("page/stream", { path: channel.path, device_supported_features: "HD,SD,adaptivedvr" }, { signal, session: session2 })
    ]);
    return parseYuppOffer(data, channel, page);
  });
}

// web/src/worldtv-extra.mjs
var SOURCES = Object.freeze([
  {
    key: "dw-en",
    title: "DW English",
    sourceName: "DW",
    country: "de",
    videoId: "LuKwFajn37U",
    owner: "DW News",
    ownerPath: "/@dwnews",
    official: "https://www.dw.com/en/live-tv/channel-english",
    channel: "https://www.youtube.com/dwnews/live",
    countrySource: "https://www.dw.com/en/live-tv/channel-english",
    checkedAt: "2026-11-17T11:31:06.520Z",
    observed: "active program"
  },
  {
    key: "abcnews-au",
    title: "ABC News Australia",
    sourceName: "ABC News (Australia)",
    country: "au",
    videoId: "vOTiJkg1voo",
    owner: "ABC News (Australia)",
    ownerPath: "/@abcnewsaustralia",
    official: "https://www.abc.net.au/news/newschannel",
    channel: "https://www.youtube.com/@abcnewsaustralia/live",
    countrySource: "https://www.abc.net.au/about",
    checkedAt: "2026-11-17T11:29:41.373Z",
    observed: "active program"
  },
  {
    key: "trtworld",
    title: "TRT World",
    sourceName: "TRT World",
    country: "tr",
    videoId: "JV5w1MhzcfQ",
    owner: "TRT World",
    ownerPath: "/@trtworld",
    official: "https://www.trtworld.com/",
    channel: "https://www.youtube.com/@TRTWorld/live",
    countrySource: "https://www.trtworld.com/contact",
    checkedAt: "2026-11-17T11:31:25.974Z",
    observed: "active program"
  },
  {
    key: "nhkworld",
    title: "NHK WORLD-JAPAN News",
    sourceName: "NHK WORLD-JAPAN",
    country: "jp",
    videoId: "IimtbuqYIE8",
    owner: "NHK WORLD-JAPAN",
    ownerPath: "/@nhkworldjapan",
    official: "https://www3.nhk.or.jp/nhkworld/en/live_tv/",
    channel: "https://www.youtube.com/@NHKWORLDJAPAN/live",
    countrySource: "https://www3.nhk.or.jp/nhkworld/en/about/",
    checkedAt: "2026-11-17T11:31:25.976Z",
    observed: "publisher standby between scheduled news bulletins"
  },
  {
    key: "euronews-en",
    title: "Euronews English",
    sourceName: "Euronews",
    country: "fr",
    official: "https://www.euronews.com/live",
    countrySource: "https://www.euronews.com/contact",
    embedSupport: "https://www.euronews.com/widgets",
    checkedAt: "2026-11-17T11:30:24.303Z",
    observed: "active program"
  }
]);
var definition = (key2) => SOURCES.find((source) => source.key === key2);
var EXTRA_WORLD_TV_KEYS = Object.freeze(SOURCES.map((source) => source.key));
function resolveExtraWorldTv(item) {
  const source = definition(item?.worldSource);
  if (!source || item?.provider !== "worldtv" || item?.mode !== "worldtv" || item.country !== source.country || item.sourceId !== (source.videoId ?? source.key)) throw Error("Unsupported extra World TV broadcaster.");
  return { kind: "embed", url: source.videoId ? `https://www.youtube-nocookie.com/embed/${source.videoId}` : "https://www.euronews.com/embed/live", live: true };
}

// web/src/worldtv.mjs
var SOURCES2 = Object.freeze([
  {
    key: "france24-en",
    title: "France 24 English",
    sourceName: "France 24",
    country: "fr",
    official: "https://www.france24.com/en/live",
    countrySource: "https://www.francemediasmonde.com/en/the-group/organisation/"
  },
  {
    key: "aljazeera-en",
    title: "Al Jazeera English",
    sourceName: "Al Jazeera",
    country: "qa",
    official: "https://www.aljazeera.com/video/live/",
    countrySource: "https://www.aljazeera.com/about-us"
  }
]);
var sourceFor = (key2) => SOURCES2.find((source) => source.key === key2);
var videoId = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{11}$/.test(value);
function resolveWorldTv(item) {
  if (EXTRA_WORLD_TV_KEYS.includes(item?.worldSource)) return resolveExtraWorldTv(item);
  const source = sourceFor(item?.worldSource);
  if (!source || item?.provider !== "worldtv" || item?.mode !== "worldtv" || item.country !== source.country) {
    throw Error("Unsupported World TV broadcaster.");
  }
  if (source.key === "france24-en") {
    if (item.sourceId !== "france24-en") throw Error("The France 24 source is invalid.");
    return { kind: "embed", url: "https://embed.france24.com/en/live", live: true };
  }
  if (!videoId(item.sourceId)) throw Error("This Al Jazeera live-player reference is invalid.");
  return { kind: "embed", url: `https://www.youtube-nocookie.com/embed/${item.sourceId}`, live: true };
}

// web/src/redbull.mjs
var UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
var FILM = new RegExp(`^rrn:content:films:${UUID}$`);
var PAGE = new RegExp(`^/[a-z]{2}(?:_[A-Z]{2,3})?/page/(rrn:content:films:${UUID})/[a-z0-9-]{1,240}$`);
var EMBED = new RegExp(`^/en(?:_US)?/embed/(rrn:content:films:${UUID})$`);
function redBullEmbedUrl(value, expectedId = "") {
  const url = safeUrl(value, ["www.redbull.tv"]);
  if (!url) return "";
  const u = new URL(url);
  const match = EMBED.exec(u.pathname);
  return !u.search && !u.hash && match && (!expectedId || match[1] === expectedId) ? url : "";
}
function filmPage(value) {
  const url = safeUrl(value, ["www.redbull.tv"]);
  if (!url) return null;
  const u = new URL(url);
  const match = PAGE.exec(u.pathname);
  return !u.search && !u.hash && match ? { url, id: match[1] } : null;
}
async function resolveRedBull(item, { signal } = {}) {
  signal?.throwIfAborted();
  const sourceId = String(item?.sourceId ?? "");
  const url = redBullEmbedUrl(item?.embedUrl, sourceId);
  const source = filmPage(item?.embedSource);
  if (item?.provider !== "redbull" || item?.mode !== "redbull" || item?.embedAllowed !== true || !FILM.test(sourceId) || !url || !source || source.id !== sourceId)
    throw Error("Red Bull has not supplied a supported embedded player for this film.");
  return { kind: "embed", url, official: source.url };
}

// web/src/revry.mjs
var API4 = "https://backstage-api.com";
var device = crypto.randomUUID();
var validId = (id) => typeof id === "string" && /^[A-Za-z0-9_!'-]{1,180}$/.test(id);
var free = (value) => value == null || typeof value === "number" && value === 0 || typeof value === "string" && value.trim() !== "" && Number(value) === 0;
var routes = { movie: "movies", episode: "episodes", clip: "clips", channel: "channels" };
var revryUnblocked = (row) => !!row && !row.isHidden && (row.blocked == null || Array.isArray(row.blocked) && !row.blocked.length) && free(row.minimumPrice);
function edition(rows) {
  return rows.find((row) => row.editionType === "full" && revryUnblocked(row) && free(row.price) && row.streams?.some((stream) => stream.type === "hls" && stream.drm === "unencrypted")) ?? rows.find((row) => row.editionType === "full" && revryUnblocked(row) && free(row.price) && row.streams?.some((stream) => stream.type === "dash" && stream.drm === "widevine"));
}
async function request5(url, { signal, json = true, api: api3 = true } = {}) {
  const response = await fetch(url, { credentials: "omit", cache: "no-store", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(25e3)]) : AbortSignal.timeout(25e3), headers: api3 ? { Accept: "application/json", "X-Service-ID": "0f7df5f0-d19e-11ef-8f78-d97d2702e67c", "X-Application-ID": "86ec0a90-d345-11ef-b549-c3f611f19132", "X-Device-ID": device, "X-Device-Type": "web", "Accept-Language": "en" } : { Accept: "text/plain" } });
  if (!response.ok) throw Error("Revry returned HTTP " + response.status + ".");
  const text3 = await response.text();
  if (text3.length > 12e6) throw Error("Revry returned too much data.");
  return json ? JSON.parse(text3) : text3.trim();
}
function clientUrl(raw) {
  const safe = safeUrl(raw, ["services.nimrod.24imedia.com"]);
  if (!safe) throw Error("Revry changed its advertising/stream resolver.");
  const url = new URL(safe), ua = globalThis.navigator?.userAgent ?? "";
  url.searchParams.set("clientData", JSON.stringify({ platform: "web", dataPrivacy: { regulation: "", consent: "", dnt: 1, lat: 1, gppString: "", gppSid: "" }, device: { id: "", maker: "", model: "", os: /Windows/.test(ua) ? "windows" : /Android/.test(ua) ? "android" : /Mac/.test(ua) ? "macos" : "", osVersion: "", language: "en" }, user: { pseudoId: device, sessionId: crypto.randomUUID() }, app: { name: "SheepBox", bundle: "", storeUrl: "https://github.com/sheepman90s/sheepbox-releases", language: "en" }, player: { width: globalThis.innerWidth ?? 1280, height: globalThis.innerHeight ?? 720, muted: 0, playbackId: crypto.randomUUID() }, media: { language: "en", adPodMaxDur: null } }));
  return url.href;
}
async function authorizeRevry(item, { signal, editionId } = {}) {
  const type = item?.sourceType, id = item?.sourceId;
  if (item?.mode !== "revry" || !routes[type] || !validId(id) || item.freeGuestVerified !== true) throw Error("Invalid Revry title.");
  const config = await request5(API4 + "/configurations/application", { signal });
  if (config.custom?.features?.guestMode?.enabled !== true || config.custom.features.guestMode.allowWatchContent !== true) throw Error("Revry guest viewing is unavailable.");
  const ads = config.features?.adInsertion;
  if (ads?.enabled !== true || ads.type !== "CSAI" || ads.SSAIProvider != null) throw Error("Revry changed its advertising protocol.");
  const path = API4 + "/media/" + routes[type] + "/" + encodeURIComponent(id), detail = await request5(path, { signal });
  if (String(detail.id) !== id || detail.type !== type || !revryUnblocked(detail)) throw Error("This Revry free title is unavailable in the current region.");
  if (type === "episode" && detail.series) {
    if (!validId(detail.series) || !revryUnblocked(await request5(API4 + "/media/series/" + encodeURIComponent(detail.series) + "?includeEpisodes=false", { signal }))) throw Error("This Revry show is unavailable.");
  }
  const editions = await request5(path + "/editions", { signal });
  if (!Array.isArray(editions)) throw Error("Revry editions changed.");
  const selected = editionId ? editions.find((row) => String(row.id) === editionId && row.editionType === "full" && revryUnblocked(row) && free(row.price) && row.streams?.some((stream2) => stream2.type === "dash" && stream2.drm === "widevine")) : edition(editions);
  if (!selected) throw Error("Revry did not authorize the same free full edition.");
  if (!validId(String(selected.id))) throw Error("Revry returned an invalid edition.");
  const protectedVideo = !!editionId || !selected.streams.some((stream2) => stream2.type === "hls" && stream2.drm === "unencrypted");
  const protocol = protectedVideo ? "dash" : "hls", encryption = protectedVideo ? "widevine" : "unencrypted";
  const stream = await request5(path + "/stream?" + new URLSearchParams({ editionId: selected.id, type: protocol, drm: encryption }), { signal });
  if (stream.type !== protocol || stream.drm !== encryption || !protectedVideo && stream.data?.licenseUrl) throw Error("Revry did not authorize the expected guest playback.");
  if (protectedVideo && (!safeUrl(stream.data?.licenseUrl) || new URL(stream.data.licenseUrl).protocol !== "https:")) throw Error("Revry did not authorize a playback licence.");
  return { stream, selected, type, protectedVideo };
}
async function resolveRevry(item, { signal } = {}) {
  const { stream, selected, type, protectedVideo } = await authorizeRevry(item, { signal });
  let url;
  if (stream.urlSrc) {
    if (stream.urlSrcService !== "parameterManager") throw Error("Revry changed its stream resolver.");
    url = await request5(clientUrl(stream.urlSrc), { signal, json: false, api: false });
  } else url = stream.url;
  url = safeUrl(url);
  if (!url) throw Error("Revry did not return a supported stream.");
  const tag = stream.data?.adsUrl || stream.advertisement || "";
  if (!tag && !["channel", "clip"].includes(type)) throw Error("Revry\u2019s advertising schedule is unavailable.");
  const tracks = (selected.subtitles ?? []).flatMap((track) => {
    const source = track.sources?.find((source2) => source2.type === "webvtt" && safeUrl(source2.src));
    return source ? [{ url: source.src, language: track.language || "und", label: plainText(track.label || track.language) || "Captions" }] : [];
  });
  return { kind: protectedVideo ? "dash" : "hls", url, adTag: tag ? clientUrl(tag) : "", live: type === "channel", tracks, ...protectedVideo ? { drm: { licenseUrl: stream.data.licenseUrl, refreshLicense: async ({ signal: signal2 } = {}) => (await authorizeRevry(item, { signal: signal2, editionId: String(selected.id) })).stream.data.licenseUrl } } : {} };
}

// web/src/filmzie.mjs
var SITE3 = "https://filmzie.com";
var API5 = SITE3 + "/api/v1";
var VMAP_NAMESPACE = "http://www.iab.net/videosuite/vmap";
var slug = (value) => /^[A-Za-z0-9_-]{1,240}$/.test(String(value ?? ""));
var videoId2 = (value) => /^[a-f0-9]{24}$/.test(String(value ?? ""));
var flag2 = (value) => value === true || value === 1 || ["true", "1"].includes(String(value ?? "").toLowerCase());
var unavailable = (row) => ["available", "isAvailable"].some((key2) => row?.[key2] === false || row?.[key2] === 0 || ["false", "0"].includes(String(row?.[key2] ?? "").toLowerCase()));
var active = (value) => value !== void 0 && value !== null && value !== "" && value !== false && value !== 0 && (typeof value !== "object" || Object.keys(value).length > 0);
async function request6(path, { signal, json = true } = {}) {
  if (!path.startsWith("/") || path.startsWith("//")) throw Error("Unsupported Filmzie request.");
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 25e3);
  try {
    const response = await fetch(API5 + path, { signal: controller.signal, credentials: "omit", cache: "no-store" });
    if (!response.ok) throw Error(`Filmzie returned HTTP ${response.status}.`);
    const text3 = await response.text();
    if (text3.length > (json ? 12e6 : 2e6)) throw Error("The Filmzie response is too large.");
    if (!json) return text3;
    const data = JSON.parse(text3);
    if (data.error) throw Error("Filmzie did not authorize this guest request.");
    return data;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}
function validateVmap(xml) {
  if (typeof xml !== "string" || !xml.length || xml.length > 2e6 || /<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw Error("Filmzie returned an unsupported advertising schedule.");
  }
  if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.querySelector("parsererror") || doc.documentElement.localName !== "VMAP" || doc.documentElement.namespaceURI !== VMAP_NAMESPACE) {
      throw Error("Filmzie did not supply its original VMAP advertising schedule.");
    }
    return;
  }
  const source = xml.replace(/^\s*<\?xml[^?]*\?>/, "").replace(/<!--[^]*?-->/g, "").trim();
  const root = /^<((?:[A-Za-z_][\w.-]*:)?VMAP)\b([^>]*?)(\/?)>/.exec(source);
  const prefix = root?.[1].includes(":") ? root[1].split(":")[0] : "";
  const attribute = prefix ? "xmlns:" + prefix : "xmlns";
  const namespace = root?.[2].match(new RegExp("(?:^|\\s)" + attribute + `\\s*=\\s*(["'])` + VMAP_NAMESPACE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\1"));
  if (!root || !namespace || !root[3] && !source.endsWith("</" + root[1] + ">")) {
    throw Error("Filmzie did not supply its original VMAP advertising schedule.");
  }
}
async function resolveFilmzie(item, { signal } = {}) {
  const episode = item?.mode === "filmzie-episode";
  if (!["filmzie-movie", "filmzie-episode"].includes(item?.mode) || !slug(item.sourceId) || episode && !videoId2(item.videoId)) throw Error("Invalid Filmzie movie.");
  const detail = (await request6("/content/" + encodeURIComponent(item.sourceId), { signal })).data;
  if (detail?.type !== (episode ? "TV_SHOW" : "MOVIE") || detail.sefName !== item.sourceId || flag2(detail.comingSoon) || unavailable(detail) || Object.hasOwn(detail, "status") && detail.status !== "APPROVED" || ["requiresAuthentication", "requiresLogin", "isPremium", "subscriptionRequired"].some((key2) => flag2(detail[key2]))) {
    throw Error("This Filmzie movie is not currently available to guests.");
  }
  if (!Array.isArray(detail.videos) || detail.videos.length > 1e3) throw Error("Filmzie did not supply its full movie video.");
  const expected = episode ? "EPISODE" : "PAID_CONTENT";
  const feature = detail.videos.find((video) => video?.type === expected && videoId2(video.id) && (!episode || video.id === item.videoId));
  if (!feature) throw Error("Filmzie did not supply its full movie video.");
  const stream = (await request6("/video/stream/" + feature.id, { signal })).data;
  if (stream?.id !== feature.id || stream.type !== expected || stream.licenseFee !== "CPM" || unavailable(stream) || ["isPreview", "preview", "isTrailer", "trailer", "subscriberOnly", "isSubscriberOnly", "requiresSubscription", "subscriptionRequired", "requiresPurchase", "requiresPayment", "requiresAuthentication", "requiresLogin"].some((key2) => flag2(stream[key2])) || ["drm", "drmInfo", "licenseUrl", "license_url"].some((key2) => active(stream[key2])) || ["drm", "drmInfo", "licenseUrl"].some((key2) => active(stream.source?.[key2]))) {
    throw Error("Filmzie did not authorize a supported free movie offer.");
  }
  const url = safeUrl(stream.source?.hlsV2);
  if (!url) throw Error("Filmzie did not offer supported movie playback.");
  const path = "/video/stream/" + feature.id + "/ad/vmap?platform=web&noAdBuffer=true&deviceType=web";
  validateVmap(await request6(path, { signal, json: false }));
  const tracks = (Array.isArray(stream.externalSubtitles) ? stream.externalSubtitles : []).filter((track) => safeUrl(track?.url)).map((track) => ({
    url: safeUrl(track.url),
    language: /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(track.lang ?? "") ? track.lang : "und",
    label: plainText(track.label || track.lang) || "Captions"
  }));
  return { kind: "hls", url, adTag: API5 + path, live: false, tracks };
}

// web/src/runtime.mjs
var SITE4 = "https://www.runtime.tv";
var API6 = "https://api-ott.runtime.tv";
var idPattern = /^[1-9][0-9]{0,11}$/;
var yes2 = (value) => ["1", "true"].includes(String(value).toLowerCase());
var no = (value) => ["0", "false"].includes(String(value).toLowerCase());
function runtimeEligible(row, country) {
  if (!row || !/^([A-Z]{2})$/.test(country) || !no(row.reg_users_only) || !no(row.premium_content)) return false;
  if (["premium_content", "is_premium", "drm"].some((key2) => key2 in row && !no(row[key2]))) return false;
  if ("required_permissions" in row && (!Array.isArray(row.required_permissions) || row.required_permissions.length)) return false;
  if ("has_geo_restrictions" in row && !yes2(row.has_geo_restrictions) && !no(row.has_geo_restrictions)) return false;
  if (yes2(row.has_geo_restrictions) && !row.allowed_countries?.some((value) => value.code === country)) return false;
  if (["allow_avod", "allow_avod_global", "allow_avod_countries"].some((key2) => key2 in row) && (!yes2(row.allow_avod) || !yes2(row.allow_avod_global) && !row.allow_avod_countries?.includes(country))) return false;
  return true;
}
async function text(url, { signal, headers } = {}) {
  const r = await fetch(url, { credentials: "omit", cache: "no-store", headers, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(3e4)]) : AbortSignal.timeout(3e4) });
  if (!r.ok) throw Error("Runtime returned HTTP " + r.status + ".");
  const value = await r.text();
  if (value.length > 8e6) throw Error("Runtime returned too much data.");
  return value;
}
var saved;
async function bootstrap(signal) {
  if (saved && Date.now() - saved.created < 6e5) return saved;
  const html = await text(SITE4 + "/", { signal }), raw = html.match(/<script[^>]*data-drupal-selector=["']drupal-settings-json["'][^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!raw) throw Error("Runtime guest configuration is unavailable.");
  const options = JSON.parse(raw).codesbasePublic?.options;
  if (options?.api !== API6 || options.version !== 13 || typeof options.cs_auth_token !== "string" || !options.cs_auth_token) throw Error("Runtime changed its guest protocol.");
  const session2 = { token: options.cs_auth_token, version: options.version, language: options.language, created: Date.now() };
  const config = await api("getconfiguration", session2, {}, signal);
  if (!/^[A-Z]{2}$/.test(config.country_code)) throw Error("Runtime could not detect the current region.");
  session2.country = config.country_code;
  return saved = session2;
}
async function api(action, session2, params, signal, { json = true } = {}) {
  const url = new URL("/" + action, API6);
  url.search = new URLSearchParams({ version: session2.version, device_type: "desktop", platform: "web", partner: "internal", language: session2.language, connection: "wifi", timestamp: String(Math.floor(Date.now() / 1e3)), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...params });
  const value = await text(url, { signal, headers: { "ottera-referrer": "runtime.tv", "ottera-cs-auth": session2.token } });
  return json ? JSON.parse(value) : value;
}
function officialUrl(raw) {
  const url = safeUrl(new URL(raw, SITE4).href, ["www.runtime.tv"]);
  if (!url || new URL(url).protocol !== "https:") throw Error("Runtime returned an invalid title page.");
  return url;
}
function parseRuntimeOffer(item, row, script, country) {
  if (String(row.id) !== item.sourceId || row.type !== "video" || !runtimeEligible(row, country)) throw Error("This Runtime title is unavailable for free guest playback in the current region.");
  const kind = "hls", url = script.match(/playerSources\.hls\s*=\s*\[\{\s*url:\s*'([^']+)'/)?.[1];
  if (!safeUrl(url) || new URL(url).protocol !== "https:") throw Error("Runtime did not supply a supported playback offer.");
  const rawAds = script.match(/\bads:\s*(\{[^\r\n]+\}),/)?.[1], ads = rawAds ? JSON.parse(rawAds) : null;
  const adTag = ads?.hasAds === true ? ads.url : "", live = ["linear", "live"].includes(row.video_type);
  if (adTag) {
    const safe = safeUrl(adTag, ["api-ott.runtime.tv"]);
    if (!safe || new URL(safe).pathname !== "/getVMAP" || new URL(safe).searchParams.get("id") !== item.sourceId) throw Error("Runtime changed its advertising protocol.");
  }
  if (!live && yes2(row.has_ads) && !adTag) throw Error("Runtime\u2019s advertising schedule is unavailable.");
  return { kind, url, adTag, live };
}
async function authorize(item, signal) {
  if (item?.mode !== "runtime" || !idPattern.test(item.sourceId) || item.freeGuestVerified !== true) throw Error("Invalid Runtime title.");
  const session2 = await bootstrap(signal), data = await api("search", session2, { id: item.sourceId }, signal), rows = data.objects?.filter((row2) => String(row2.id) === item.sourceId);
  if (rows?.length !== 1) throw Error("This Runtime title is unavailable.");
  const row = rows[0];
  if (!runtimeEligible(row, session2.country)) throw Error("This Runtime title is unavailable for free guest viewing in the current region.");
  const script = await api("embeddedVideoPlayer", session2, { id: item.sourceId, div_id: "video_player", content_page_url: encodeURIComponent(officialUrl(row.url)), image_width: String(globalThis.innerWidth || 1280), max_bitrate: "10000" }, signal, { json: false });
  return parseRuntimeOffer(item, row, script, session2.country);
}
async function resolveRuntime(item, { signal } = {}) {
  return authorize(item, signal);
}

// web/src/freetv.mjs
var SITE5 = "https://www.freetv.com";
var API7 = "https://api-ott.freetv.com";
var idPattern2 = /^[1-9][0-9]{0,11}$/;
var yes3 = (value) => ["1", "true"].includes(String(value).toLowerCase());
var no2 = (value) => ["0", "false"].includes(String(value).toLowerCase());
function freeTvEligible(row, country) {
  if (!row || !/^([A-Z]{2})$/.test(country) || !no2(row.reg_users_only) || !Array.isArray(row.required_permissions) || row.required_permissions.length) return false;
  if (["premium_content", "is_premium"].some((key2) => key2 in row && !no2(row[key2]))) return false;
  if (yes3(row.has_geo_restrictions) && !row.allowed_countries?.some((value) => value.code === country)) return false;
  return row.type !== "video" || no2(row.premium_content) && yes3(row.allow_avod) && (yes3(row.allow_avod_global) || row.allow_avod_countries?.includes(country));
}
async function text2(url, { signal, headers } = {}) {
  const r = await fetch(url, { credentials: "omit", cache: "no-store", headers, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(3e4)]) : AbortSignal.timeout(3e4) });
  if (!r.ok) throw Error("FreeTV returned HTTP " + r.status + ".");
  const value = await r.text();
  if (value.length > 8e6) throw Error("FreeTV returned too much data.");
  return value;
}
var saved2;
async function bootstrap2(signal) {
  if (saved2 && Date.now() - saved2.created < 6e5) return saved2;
  const html = await text2(SITE5 + "/", { signal }), raw = html.match(/<script[^>]*data-drupal-selector=["']drupal-settings-json["'][^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!raw) throw Error("FreeTV guest configuration is unavailable.");
  const options = JSON.parse(raw).codesbasePublic?.options;
  if (options?.api !== API7 || options.version !== "15.0" || typeof options.cs_auth_token !== "string" || !options.cs_auth_token) throw Error("FreeTV changed its guest protocol.");
  const session2 = { token: options.cs_auth_token, version: options.version, language: options.language, created: Date.now() };
  const config = await api2("getconfiguration", session2, {}, signal);
  if (!/^[A-Z]{2}$/.test(config.country_code)) throw Error("FreeTV could not detect the current region.");
  session2.country = config.country_code;
  return saved2 = session2;
}
async function api2(action, session2, params, signal, { json = true } = {}) {
  const url = new URL("/" + action, API7);
  url.search = new URLSearchParams({ version: session2.version, device_type: "desktop", platform: "web", partner: "internal", language: session2.language, connection: "wifi", timestamp: String(Math.floor(Date.now() / 1e3)), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...params });
  const value = await text2(url, { signal, headers: { "ottera-referrer": "freetv.com", "ottera-cs-auth": session2.token } });
  return json ? JSON.parse(value) : value;
}
function officialUrl2(raw) {
  const url = safeUrl(new URL(raw, SITE5).href, ["www.freetv.com"]);
  if (!url || new URL(url).protocol !== "https:") throw Error("FreeTV returned an invalid title page.");
  return url;
}
function parseFreeTvOffer(item, row, script, country) {
  if (String(row.id) !== item.sourceId || row.type !== "video" || !freeTvEligible(row, country)) throw Error("This FreeTV title is unavailable for free guest playback in the current region.");
  const protectedVideo = yes3(row.drm), kind = protectedVideo ? "dash" : "hls";
  const url = script.match(new RegExp("playerSources\\." + kind + "\\s*=\\s*\\[\\{\\s*url:\\s*'([^']+)'"))?.[1];
  if (!safeUrl(url) || new URL(url).protocol !== "https:") throw Error("FreeTV did not supply a supported playback offer.");
  const license = protectedVideo ? script.match(/licenseUrl:\s*'([^']+)'\s*,\s*scheme:\s*'com\.widevine\.alpha'/)?.[1] : "";
  if (protectedVideo && !safeUrl(license, ["udrmv3.kaltura.com"])) throw Error("FreeTV did not authorize Widevine playback.");
  const rawAds = script.match(/\bads:\s*(\{[^\r\n]+\}),/)?.[1], ads = rawAds ? JSON.parse(rawAds) : null;
  const adTag = ads?.hasAds === true ? ads.url : "", live = ["linear", "live"].includes(row.video_type);
  if (adTag) {
    const safe = safeUrl(adTag, ["api-ott.freetv.com"]);
    if (!safe || new URL(safe).pathname !== "/getVMAP" || new URL(safe).searchParams.get("id") !== item.sourceId) throw Error("FreeTV changed its advertising protocol.");
  }
  if (!live && yes3(row.has_ads) && !adTag) throw Error("FreeTV\u2019s advertising schedule is unavailable.");
  return { kind, url, adTag, live, ...protectedVideo ? { drm: { licenseUrl: license } } : {} };
}
async function authorize2(item, signal) {
  if (item?.mode !== "freetv" || !idPattern2.test(item.sourceId) || item.freeGuestVerified !== true) throw Error("Invalid FreeTV title.");
  const session2 = await bootstrap2(signal), data = await api2("search", session2, { id: item.sourceId }, signal), rows = data.objects?.filter((row2) => String(row2.id) === item.sourceId);
  if (rows?.length !== 1) throw Error("This FreeTV title is unavailable.");
  const row = rows[0];
  if (!freeTvEligible(row, session2.country)) throw Error("This FreeTV title is unavailable for free guest viewing in the current region.");
  const script = await api2("embeddedVideoPlayer", session2, { id: item.sourceId, div_id: "video_player", content_page_url: encodeURIComponent(officialUrl2(row.url)), image_width: String(globalThis.innerWidth || 1280), max_bitrate: "10000" }, signal, { json: false });
  return parseFreeTvOffer(item, row, script, session2.country);
}
async function resolveFreeTv(item, { signal } = {}) {
  const offer2 = await authorize2(item, signal);
  if (offer2.drm) offer2.drm.refreshLicense = async ({ signal: signal2 } = {}) => {
    const current = await authorize2(item, signal2);
    if (current.kind !== "dash" || !current.drm) throw Error("FreeTV changed this title\u2019s protected offer. Retry.");
    return current.drm.licenseUrl;
  };
  return offer2;
}

// web/src/provider-libraries.mjs
function resolveRegularPbs(item) {
  const official2 = safeUrl(item?.official, ["www.pbs.org"]);
  if (item?.provider !== "pbs" || item.freeGuestVerified !== true || !official2 || !/^\d{6,12}$/.test(item.sourceId)) throw Error("Invalid PBS title.");
  if (item.mode === "pbs" && item.embedAllowed === true && (!item.expiresAt || Date.parse(item.expiresAt) > Date.now())) return { kind: "embed", url: "https://player.pbs.org/viralplayer/" + item.sourceId + "/", official: official2 };
  return { kind: "external", url: official2, notice: "PBS has not enabled embedding for this video, or its saved free window has ended. Its official page checks current availability and regional access." };
}

// web/src/roku-ads.mjs
var AD_HOSTS = ["ravm.tv", ".ravm.tv"];
var SECTIONS = ["preRoll", "bumper", "sizzle", "midRoll"];
var validNumber = (value) => Number.isFinite(value) && value >= 0;
function rokuCues(policy, media) {
  const rows = policy.adBreaks ?? media ?? [];
  if (!Array.isArray(rows) || rows.length > 200) throw Error("Roku changed its advertising schedule.");
  return [...new Set(rows.map((raw) => {
    const m = typeof raw === "string" && /^(\d{1,3}):(\d{2}):(\d{2}(?:\.\d{1,3})?)$/.exec(raw);
    if (!m || Number(m[2]) >= 60 || Number(m[3]) >= 60) throw Error("Roku changed its advertising cue format.");
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  }).filter((n) => n > 0))].sort((a, b) => a - b);
}
function rokuAdTag(policy, section, pod, { targeting: t, content: c }, browser = {}) {
  const raw = policy[section]?.rokuExclusiveAdUrl;
  if (!safeUrl(raw, AD_HOSTS)) throw Error("Roku did not provide a supported advertising endpoint.");
  let id = c.contentId ?? "";
  if (id.startsWith("s-")) {
    try {
      const prefix = id.slice(2, id.indexOf("."));
      id = btoa(prefix + "-" + atob(id.slice(id.lastIndexOf(".") + 1))).replace(/=+$/, "");
    } catch {
      throw Error("Roku changed its advertising content identity.");
    }
  }
  const enc = encodeURIComponent, genre = enc((c.genres ?? []).join(",")), lat = t.lat ? "1" : "0";
  const table = { OTT_CONTENT_ID: id, OTT_ADS_APP_ID: "151908", OTT_ADS_LIMIT_TRACKING: lat, OTT_ADS_TRACKING_ID: t.duid, ROKU_ADS_3P_IFA: t.duid, OTT_CONTENT_GENRE: genre, OTT_IP: t.ip, OTT_CONTENT_TYPE: c.type, POD_NUM: String(pod), ROKU_ADS_PLATFORM_TYPE: "web", ROKU_ADS_TRACKING_ID: t.rida, ROKU_PAGE_ID: "", ROKU_ADS_IS_LAT: lat, ROKU_ADS_LIMIT_TRACKING: lat, ROKU_ADS_PROVIDER_ID: c.providerId, ROKU_ADS_APP_ID: "151908", ROKU_ADS_APP_VERSION: "SheepBox-web-preview", ROKU_ADS_LIB_VERSION: browser.imaVersion ?? "", ROKU_ADS_CONTENT_ID: id, ROKU_ADS_CONTENT_GENRE: genre, ROKU_ADS_CONTENT_LENGTH: String(c.lengthSec), ROKU_ADS_USER_AGENT: enc(browser.userAgent ?? ""), ROKU_ADS_EXTERNAL_IP: t.ip, ROKU_ADS_DISPLAY_WIDTH: String(browser.width ?? 0), ROKU_ADS_DISPLAY_HEIGHT: String(browser.height ?? 0), ROKU_ADS_TIMESTAMP: String(browser.now ?? Date.now()), ROKU_ADS_KIDS_CONTENT: c.kids ? "1" : "0", ROKU_ADS_SERIES_ID: c.seriesId, ROKU_ADS_SEASON_ID: c.season, ROKU_ADS_CONTENT_TYPE: c.type, ROKU_ADS_CONTENT_RATING: (c.ratings ?? []).join(","), ROKU_ADS_LOCALE: browser.locale ?? "en", ROKU_CONTENT_LANGUAGE: "", ROKU_CONTENT_SUBTITLE: "" };
  let tag = raw;
  for (const [key2, value] of Object.entries(table)) tag = tag.replaceAll(key2, String(value ?? ""));
  if (!safeUrl(tag, AD_HOSTS)) throw Error("Roku changed its advertising endpoint.");
  return tag;
}
var RokuAdState = class {
  constructor(policy, media, position = 0, saved3 = {}) {
    saved3 = saved3 && typeof saved3 === "object" && !Array.isArray(saved3) ? saved3 : {};
    this.policy = policy;
    this.cues = rokuCues(policy, media);
    this.done = /* @__PURE__ */ new Set();
    this.startup = [];
    if (policy.adViewRequiredPercent !== void 0 && (!validNumber(policy.adViewRequiredPercent) || policy.adViewRequiredPercent > 1)) throw Error("Roku changed its advertising measurement rules.");
    this.total = validNumber(saved3.total) ? saved3.total : 0;
    this.since = validNumber(saved3.since) ? saved3.since : 0;
    this.unfinished = saved3.unfinished === true;
    this.eligible("preRoll");
    this.eligible("midRoll");
    for (const section of SECTIONS) {
      const tag = policy[section]?.rokuExclusiveAdUrl;
      if (tag && !safeUrl(tag, AD_HOSTS)) throw Error("Roku changed its advertising endpoint.");
    }
    if (position === 0) {
      if (policy.preRoll?.rokuExclusiveAdUrl && this.eligible("preRoll")) this.startup.push("preRoll");
      for (const section of ["bumper", "sizzle"]) if (policy[section]?.rokuExclusiveAdUrl) this.startup.push(section);
    }
  }
  eligible(section) {
    const rule = this.policy[section] ?? {}, grace = rule.postInstallAdFreeSeconds ?? 0, minimum = rule.minimumAdFreeContentSeconds ?? 0;
    if (!validNumber(grace) || !validNumber(minimum)) throw Error("Roku changed its advertising eligibility rules.");
    return this.total >= grace && this.since >= minimum;
  }
  sample(position, clock, playing, advertising) {
    if (this.baseline) {
      const elapsed = clock - this.baseline.clock, delta = position - this.baseline.position;
      if (playing && !advertising && this.baseline.playing && elapsed > 0 && elapsed <= 2e3 && delta > 0 && delta <= elapsed / 1e3 * 1.25 + 0.15) {
        this.total += delta;
        this.since += delta;
      }
    }
    this.baseline = { position, clock, playing: playing && !advertising };
  }
  discontinuity() {
    this.baseline = null;
  }
  next(position) {
    if (this.pending) return this.pending;
    if (this.startup.length) return this.pending = { section: this.startup.shift(), pod: 0 };
    if (position <= 0 || !this.policy.midRoll?.rokuExclusiveAdUrl) return null;
    const cue = this.cues.findLast((c) => c <= position && !this.done.has(c));
    if (cue === void 0) return null;
    this.cues.filter((c) => c < cue).forEach((c) => this.done.add(c));
    if (!this.eligible("midRoll") && !this.unfinished) {
      this.done.add(cue);
      return null;
    }
    return this.pending = { section: "midRoll", pod: this.cues.indexOf(cue) + 1, cue };
  }
  started() {
    this.unfinished = true;
  }
  progress(current, duration) {
    if (Number.isFinite(current) && Number.isFinite(duration) && duration > 0 && Math.ceil(current / duration * 100) >= 100 * (this.policy.adViewRequiredPercent ?? 1)) this.unfinished = false;
  }
  finish(completed = false) {
    if (!this.pending) return;
    if (this.pending.cue !== void 0) this.done.add(this.pending.cue);
    if (completed) {
      this.unfinished = false;
      if (["preRoll", "midRoll"].includes(this.pending.section)) this.since = 0;
    }
    this.pending = null;
    this.discontinuity();
  }
  snapshot() {
    return { total: this.total, since: this.since, unfinished: this.unfinished };
  }
};
var RokuPublisherAds = class {
  constructor(ima, { container, video, onStatus = () => {
  }, onEnded = () => {
  }, onPlaybackBlocked = () => {
  }, offer: offer2, position = 0, storage = globalThis.localStorage }) {
    Object.assign(this, { ima, container, video, onStatus, onEnded, onPlaybackBlocked, offer: offer2, storage });
    this.key = "sheepbox-roku-ad-watch-v1";
    let saved3;
    try {
      saved3 = JSON.parse(storage.getItem(this.key) ?? "{}");
    } catch {
      saved3 = {};
    }
    this.state = new RokuAdState(offer2.adPolicy, offer2.adBreaks, position, saved3);
    this.blocking = true;
    this.started = false;
    this.generation = 0;
    this.controls = new AbortController();
    this.host = document.createElement("div");
    this.host.className = "publisher-ads";
    this.host.hidden = true;
    container.append(this.host);
    this.display = new ima.AdDisplayContainer(this.host, video);
    this.loader = new ima.AdsLoader(this.display);
    this.loader.addEventListener(ima.AdsManagerLoadedEvent.Type.ADS_MANAGER_LOADED, (e) => this.loaded(e));
    this.loader.addEventListener(ima.AdErrorEvent.Type.AD_ERROR, () => this.failed());
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    for (const type of ["seeking", "seeked", "pause"]) video.addEventListener(type, () => this.state.discontinuity(), { signal: this.controls.signal });
    this.timer = setInterval(() => {
      if (this.dead || !this.started) return;
      const playing = !video.paused && !document.hidden && !video.ended;
      this.state.sample(video.currentTime, performance.now(), playing, this.blocking);
      this.save();
      if (playing && !this.blocking && !this.state.pending && this.state.next(video.currentTime)) this.requestNext();
    }, 500);
  }
  save() {
    try {
      this.storage.setItem(this.key, JSON.stringify(this.state.snapshot()));
    } catch {
    }
  }
  event(type, code) {
    if (this.dead) return;
    this.container.dataset.adState = type;
    this.container.dispatchEvent(new CustomEvent("sheepbox:advertising", { detail: { type, ...code ? { code } : {} } }));
  }
  start({ autoplay = false } = {}) {
    if (this.dead || this.started) return;
    this.display.initialize();
    this.autoplay = autoplay;
    this.started = true;
    try {
      this.requestNext();
    } catch (error) {
      this.started = false;
      throw error;
    }
  }
  requestNext() {
    if (this.dead) return;
    const next = this.state.next(this.video.currentTime);
    if (!next) {
      this.resume();
      return;
    }
    this.generation++;
    this.manager?.destroy();
    this.manager = null;
    this.completed = false;
    this.contentPosition = this.video.currentTime;
    this.blocking = true;
    this.video.pause();
    this.video.controls = false;
    this.host.hidden = false;
    this.onStatus(next.section === "midRoll" ? "Advertisement" : "Connecting to Roku\u2019s player\u2026");
    this.event("REQUESTED");
    const box2 = this.container.getBoundingClientRect(), request7 = new this.ima.AdsRequest();
    request7.adTagUrl = rokuAdTag(this.offer.adPolicy, next.section, next.pod, this.offer, { userAgent: navigator.userAgent, locale: navigator.language, width: Math.round(box2.width), height: Math.round(box2.height), imaVersion: this.ima.VERSION });
    request7.linearAdSlotWidth = Math.round(box2.width);
    request7.linearAdSlotHeight = Math.round(box2.height);
    request7.nonLinearAdSlotWidth = Math.round(box2.width);
    request7.nonLinearAdSlotHeight = Math.round(box2.height / 3);
    request7.setAdWillAutoPlay?.(this.autoplay === true);
    request7.setAdWillPlayMuted?.(this.video.muted);
    this.loader.requestAds(request7);
  }
  loaded(event) {
    if (this.dead) return;
    const generation = this.generation;
    try {
      const settings = new this.ima.AdsRenderingSettings();
      settings.restoreCustomPlaybackStateOnAdBreakComplete = true;
      settings.bitrate = this.offer.adPolicy.adUpperBitrateLimitKbps ?? 6e3;
      const manager = event.getAdsManager(this.video, settings);
      this.manager = manager;
      const types = this.ima.AdEvent.Type;
      const listen = (type, fn) => {
        if (type) manager.addEventListener(type, (e) => {
          if (!this.dead && generation === this.generation) fn(e);
        });
      };
      manager.addEventListener(this.ima.AdErrorEvent.Type.AD_ERROR, () => {
        if (generation === this.generation) this.failed();
      });
      listen(types.CONTENT_PAUSE_REQUESTED, () => {
        this.blocking = true;
        this.video.pause();
        this.video.controls = false;
        this.host.hidden = false;
        this.event("CONTENT_PAUSE_REQUESTED");
      });
      listen(types.STARTED, (e) => {
        this.state.started();
        this.save();
        this.onStatus("Advertisement");
        this.event("STARTED");
        if (e.getAd()?.isLinear() === false) {
          this.blocking = false;
          this.video.controls = true;
          this.video.play().catch(() => this.onStatus("Ready \u2014 press Play to continue."));
        }
      });
      listen(types.AD_PROGRESS, (e) => {
        const p = e.getAdData();
        this.state.progress(p.currentTime, p.duration);
        this.save();
      });
      listen(types.COMPLETE, () => {
        this.completed = true;
        this.event("COMPLETED");
      });
      listen(types.CONTENT_RESUME_REQUESTED, () => {
        this.event("CONTENT_RESUME_REQUESTED");
        this.finishBreak(this.completed);
      });
      listen(types.ALL_ADS_COMPLETED, () => {
        this.event("ALL_ADS_COMPLETED");
        if (this.state.pending) this.finishBreak(this.completed);
      });
      const box2 = this.container.getBoundingClientRect();
      manager.init(Math.round(box2.width), Math.round(box2.height), this.ima.ViewMode.NORMAL);
      manager.start();
    } catch {
      this.failed();
    }
  }
  finishBreak(completed) {
    this.generation++;
    this.state.finish(completed);
    this.save();
    this.host.hidden = true;
    this.requestNext();
  }
  failed() {
    if (this.dead) return;
    this.event("AD_ERROR");
    this.manager?.destroy();
    this.manager = null;
    this.finishBreak(false);
  }
  resume() {
    if (this.dead) return;
    this.blocking = false;
    this.host.hidden = true;
    this.video.controls = true;
    this.state.discontinuity();
    this.video.play().catch(() => {
      this.onStatus("Ready \u2014 press Play to continue.");
      this.onPlaybackBlocked();
    });
  }
  ended() {
    if (this.dead || this.blocking) return;
    this.loader.contentComplete();
    this.onEnded();
  }
  resize() {
    if (this.dead || !this.manager) return;
    const box2 = this.container.getBoundingClientRect();
    this.manager.resize(Math.round(box2.width), Math.round(box2.height), document.fullscreenElement ? this.ima.ViewMode.FULLSCREEN : this.ima.ViewMode.NORMAL);
  }
  destroy() {
    if (this.dead) return;
    this.dead = true;
    this.save();
    clearInterval(this.timer);
    this.controls.abort();
    this.observer.disconnect();
    this.manager?.destroy();
    this.loader.destroy();
    this.display.destroy();
    this.host.remove();
  }
};

// web/src/roku.mjs
var BACKEND = "https://sheepbox-roku-guest-preview.aj-2e2.workers.dev";
var ID2 = /^[a-f0-9]{32}$/;
function rokuVodOffer(data, item, { storage = globalThis.localStorage, position = 0, continuePlayback = false } = {}) {
  if (data?.schema !== 1 || data.sourceId !== item.sourceId || data.content?.type !== (item.kind === "film" ? "movie" : "episode") || !safeUrl(data.url, ["vod-playlist.sr.roku.com"]) || !safeUrl(data.licenseUrl, ["wv-license.sr.roku.com"]) || !data.adPolicy || !data.targeting || !data.content) throw Error("Roku did not provide a complete protected playback offer.");
  const ads = new RokuAdState(data.adPolicy, data.adBreaks, position);
  if (data.adPolicy.noAds !== true && (["preRoll", "bumper", "sizzle", "midRoll"].some((section) => data.adPolicy[section]?.rokuSharedAdUrl && !data.adPolicy[section]?.rokuExclusiveAdUrl) || ads.cues.length && !data.adPolicy.midRoll?.rokuExclusiveAdUrl)) throw Error("This Roku video needs an advertising format this player cannot retain. Use Publisher website.");
  return { kind: "dash", url: data.url, continuePlayback, drm: { licenseUrl: data.licenseUrl, refreshLicense: async ({ signal } = {}) => {
    signal?.throwIfAborted();
    return data.licenseUrl;
  } }, createAds: (ima, options) => new RokuPublisherAds(ima, { ...options, offer: data, position, storage }) };
}
function resolveRoku(item, { signal, fetcher = globalThis.fetch, storage = globalThis.localStorage, position = 0, continuePlayback = false } = {}) {
  signal?.throwIfAborted();
  const identity = ID2.test(item?.sourceId ?? "") && item?.freeGuestVerified === true && item?.provider === "roku";
  const video = ["film", "episode"].includes(item?.kind) && item?.mode === "roku-link" && item?.id === "roku-" + item.sourceId;
  const series = item?.kind === "series" && item?.mode === "series" && item?.id === "roku-series-" + item.sourceId && (item.externalOnly === true && item.parentFreeOptionVerified === true || Number.isInteger(item.episodeCount) && item.episodeCount > 0);
  if (!identity || !(video || series)) throw Error("This item has no verified official Roku watch link.");
  if (series) return { kind: "external", url: "https://app.roku.com/details/" + item.sourceId };
  return resolveRokuVideo(item.sourceId, item.kind, { signal, fetcher, storage, position, continuePlayback });
}
async function resolveRokuVideo(sourceId, kind, { signal, fetcher = globalThis.fetch, storage = globalThis.localStorage, position = 0, continuePlayback = false } = {}) {
  signal?.throwIfAborted();
  if (!ID2.test(sourceId ?? "") || !["film", "episode"].includes(kind)) throw Error("Invalid Roku video reference.");
  const response = await fetcher(BACKEND + "/v1/roku/playback", { method: "POST", credentials: "omit", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contentId: sourceId, kind }), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(45e3)]) : AbortSignal.timeout(45e3) });
  signal?.throwIfAborted();
  if (!response.ok) throw Error(response.status === 451 ? "This Roku offer is unavailable in your current region." : response.status === 429 ? "Please wait a minute and retry Roku." : "Roku could not prepare this video. Retry or use Publisher website.");
  return rokuVodOffer(await response.json(), { sourceId, kind }, { storage, position, continuePlayback });
}

// web/src/byutv.mjs
var UUID2 = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
var CONFIG = "https://sheepbox-roku-guest-preview.aj-2e2.workers.dev/v1/byutv/config";
function validateByuConfig(value) {
  if (value?.schema !== 1 || !/^byutv-web-[A-Za-z0-9]{4,80}$/.test(value.client ?? "") || !/^\d+\.\d+\.\d+$/.test(value.version ?? "") || !["us", "global"].includes(value.region)) throw Error("BYUtv did not provide a current public web configuration.");
  return value;
}
function byuDuration(value) {
  const m = /^(?:(\d+)[.:])?(\d{1,2}):(\d{2}):(\d{2})(?:\.(\d{1,7}))?$/.exec(String(value ?? ""));
  if (!m) return null;
  const [days, hours, minutes, seconds] = [Number(m[1] ?? 0), Number(m[2]), Number(m[3]), Number(m[4])];
  if (days > 365 || hours > 23 || minutes > 59 || seconds > 59) return null;
  return ((days * 24 + hours) * 60 + minutes) * 60 + seconds + Number("0." + (m[5] ?? "0"));
}
function byuGuest(media, now = Date.now()) {
  return ["previewDuration", "loginRequiredAt", "mustWaitToPlayUntil"].every((k) => k in media) && media.previewDuration === null && media.loginRequiredAt === null && (media.mustWaitToPlayUntil === null || Number.isFinite(Date.parse(media.mustWaitToPlayUntil)) && Date.parse(media.mustWaitToPlayUntil) <= now);
}
function byuMediaTargets(value, id) {
  const targets = /* @__PURE__ */ new Map();
  function visit(v, depth) {
    if (!v || typeof v !== "object") return;
    if (depth > 100) throw Error("BYUtv changed its content structure.");
    if (v.type === "media" && UUID2.test(v.id ?? "") && v.contentId === id && v.modifiers?.queryParams?.preferLivestream !== true) targets.set(JSON.stringify([v.id, v.start, v.stop, v.modifiers]), v);
    for (const child of Object.values(v)) visit(child, depth + 1);
  }
  visit(value, 0);
  return [...targets.values()];
}
var publisher = (value) => {
  if (!safeUrl(value, ["uplynk.com", ".uplynk.com"]) || new URL(value).hash) throw Error("BYUtv did not provide a supported publisher asset.");
  return value;
};
var official = (item) => "https://www.byutv.org/?player-open=true&content-id=" + item.sourceId;
var ByuGuest = class {
  constructor({ fetcher = globalThis.fetch, configFetcher, device: device2 = () => crypto.randomUUID(), timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone, offset = () => (/* @__PURE__ */ new Date()).getTimezoneOffset() } = {}) {
    Object.assign(this, { fetcher, configFetcher, device: device2, timezone, offset });
  }
  async json(url, { signal, headers } = {}) {
    signal?.throwIfAborted();
    const r = await this.fetcher(url, { credentials: "omit", headers, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(3e4)]) : AbortSignal.timeout(3e4) });
    if (!r.ok) throw Error("BYUtv returned HTTP " + r.status + ".");
    const text3 = await r.text();
    if (text3.length > 4e6) throw Error("Oversized BYUtv response.");
    return JSON.parse(text3);
  }
  async config(signal) {
    if (this.saved && Date.now() - this.saved.at < 6e5) return this.saved.value;
    const value = validateByuConfig(await (this.configFetcher ? this.configFetcher({ signal }) : this.json(CONFIG, { signal })));
    this.saved = { value, at: Date.now() };
    return value;
  }
  async playback(item, { signal } = {}) {
    if (item?.provider !== "byutv" || item.mode !== "apk-publisher" || item.freeGuestVerified !== true || !UUID2.test(item.sourceId ?? "") || item.id !== "byutv-" + item.sourceId || !["film", "episode", "video"].includes(item.kind)) throw Error("This title has no verified BYUtv video identity.");
    const cfg = await this.config(signal), headers = { "x-byub-client": cfg.client, "x-byub-clientversion": cfg.version, "x-byub-device": this.device(), "x-byub-session": this.device(), "x-byub-isauthenticated": "false", "x-byub-location": cfg.region, "x-byub-offset": String(this.offset()), "x-byub-timezone": this.timezone(), "Accept-Language": "en" };
    const detail = await this.json("https://api.byub.org/views/v2/public/content/" + item.sourceId, { signal, headers });
    if (detail.sourceId !== item.sourceId || !["oneoff", "episode", "bonus", "segment", "trailer"].includes(detail.sourceType) || detail.content?.property !== "byutv") throw Error("BYUtv returned a different video.");
    const targets = byuMediaTargets(detail, item.sourceId);
    if (targets.length !== 1) throw Error("BYUtv did not provide one current guest video.");
    const target = targets[0], params = target.modifiers?.queryParams ?? {};
    if (Object.keys(params).some((k) => !["channel", "preferLivestream"].includes(k))) throw Error("BYUtv changed its playback requirements.");
    const media = await this.json("https://api.byub.org/media/v1/public/media/" + target.id + "?" + new URLSearchParams(params), { signal, headers });
    if (media.id !== target.id || !byuGuest(media)) throw Error("This BYUtv video requires sign-in or is not currently available.");
    const start = byuDuration(target.start), stop = byuDuration(target.stop), length = byuDuration(media.length);
    if ([start, stop, length].some((v) => v === null)) throw Error("BYUtv changed its video timing.");
    const clipped = start > 0 || stop > 0 && length > 0 && stop < length;
    if (clipped) return { kind: "external", url: official(item), notice: "This clipped video currently uses BYUtv\u2019s own player to preserve its exact start and end." };
    const asset = media.assets?.find((a) => a.assetType === "dash1" && a.multimediaType === "video");
    if (!asset) throw Error("BYUtv did not provide a supported guest video.");
    const url = publisher(asset.url);
    const preplay = await this.json(publisher(asset.preplayUrl), { signal }), ads = preplay.ad_info;
    if (!ads || !["ads", "slots", "offsets"].every((k) => Array.isArray(ads[k]) && !ads[k].length) || !Number.isFinite(ads.duration) || ads.duration > 0) throw Error("This BYUtv video needs an advertising format this player cannot retain. Use Publisher website.");
    const license = publisher(preplay.drm?.widevineLicenseURL);
    if (!Array.isArray(ads.videoView) || ads.videoView.some((u) => !safeUrl(u, ["uplynk.com", ".uplynk.com"]))) throw Error("BYUtv changed its view measurement.");
    if (typeof preplay.sid !== "string" || !preplay.sid) throw Error("BYUtv guest session unavailable.");
    await this.json("https://content.uplynk.com/player/assetinfo/ext/b82f6b1017f64c7b872b8d80b276b280/" + item.sourceId + ".json?pbs=" + encodeURIComponent(preplay.sid), { signal }).catch((error) => {
      signal?.throwIfAborted();
    });
    let first = true;
    return { kind: "dash", url, editionId: target.id, drm: { licenseUrl: license, refreshLicense: async ({ signal: signal2 } = {}) => {
      signal2?.throwIfAborted();
      if (first) {
        first = false;
        return license;
      }
      const fresh = await this.playback(item, { signal: signal2 });
      if (fresh.kind !== "dash" || fresh.editionId !== target.id) throw Error("BYUtv changed this media edition. Choose Retry.");
      return fresh.drm.licenseUrl;
    } }, onStarted: () => Promise.allSettled(ads.videoView.map((u) => this.fetcher(u, { credentials: "omit", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15e3)]) : AbortSignal.timeout(15e3) }))) };
  }
};
var guest4 = new ByuGuest();
var resolveByu = (item, options) => guest4.playback(item, options);

// web/src/world-content.mjs
function countryCode(value) {
  const code = typeof value === "string" ? value.trim().toLowerCase() : "";
  return code === "gb" ? "uk" : /^[a-z]{2}$/.test(code) ? code : "";
}

// web/src/cdnlive.mjs
var CDN_LIVE_CATALOG = "https://api.cdnlivetv.tv/api/v1/channels/?user=cdnlivetv&plan=free";
var CDN_LIVE_SPORTS = "https://api.cdnlivetv.tv/api/v1/events/sports/?user=cdnlivetv&plan=free";
var HASH = /^[a-f0-9]{64}$/;
function cdnLivePlayerUrl(raw) {
  if (!safeUrl(raw, ["cdnlivetv.tv"])) return "";
  const u = new URL(raw), keys = [...u.searchParams.keys()];
  return !u.hash && u.pathname === "/api/v1/channels/player/" && keys.sort().join(",") === "code,name,plan,user" && keys.every((k) => u.searchParams.getAll(k).length === 1) && u.searchParams.get("user") === "cdnlivetv" && u.searchParams.get("plan") === "free" && u.searchParams.get("name") ? raw : "";
}
function cdnLiveMediaUrl(raw) {
  if (!safeUrl(raw, ["cdnlivetv.tv"])) return "";
  const u = new URL(raw), token = u.searchParams.get("token");
  return !u.hash && /^\/secure\/api\/v1\/[a-f0-9]{24}\/playlist\.m3u8$/.test(u.pathname) && [...u.searchParams.keys()].join(",") === "token" && token?.length > 0 && token.length <= 8192 ? raw : "";
}
function parseCdnLiveMedia(html) {
  if (typeof html !== "string" || html.length > 1048576) throw Error("CDNLive changed its player response.");
  const source = /source\s*:\s*\{\s*src\s*:\s*([A-Za-z_$][\w$]*)/.exec(html)?.[1];
  if (!source) throw Error("CDNLive did not supply a guest media declaration.");
  const declarations = [...html.matchAll(new RegExp("\\bvar\\s+" + source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*=\\s*([^;]+);", "g"))];
  if (declarations.length !== 1 || declarations[0][1].length > 16384) throw Error("CDNLive changed its media declaration.");
  const pieces = declarations[0][1].split("+").map((s) => /^[A-Za-z_$][\w$]*\(\s*([A-Za-z_$][\w$]*)\s*\)$/.exec(s.trim())?.[1]);
  if (!pieces.length || pieces.length > 128 || pieces.some((p) => !p)) throw Error("CDNLive changed its media format.");
  const constants = /* @__PURE__ */ new Map();
  for (const m of html.matchAll(/\bvar\s+([A-Za-z_$][\w$]*)\s*=\s*'([\w-]+)'/g)) {
    if (!constants.has(m[1])) constants.set(m[1], []);
    constants.get(m[1]).push(m[2]);
  }
  let url = "";
  for (const key2 of pieces) {
    const values = constants.get(key2);
    if (values?.length !== 1) throw Error("CDNLive media declaration is ambiguous.");
    try {
      const bytes = Uint8Array.from(atob(values[0].replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
      url += new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw Error("CDNLive changed its media encoding.");
    }
  }
  if (!cdnLiveMediaUrl(url)) throw Error("CDNLive did not provide its expected signed guest stream.");
  return url;
}
function terminal(value) {
  for (const key2 of ["next", "next_page", "next_cursor"]) if (value?.[key2] !== void 0 && value[key2] !== null && String(value[key2]).trim() && value[key2] !== "null") throw Error("CDNLive pagination changed; the catalogue is incomplete.");
}
async function normalize(row, countries) {
  const name = String(row.name ?? ""), code = String(row.code ?? "");
  if (!name.trim() || name.length > 2048 || !cdnLivePlayerUrl(row.url)) throw Error("CDNLive changed a public channel identity.");
  const u = new URL(row.url);
  if (u.searchParams.get("name") !== name || u.searchParams.get("code") !== code) throw Error("CDNLive player/channel identities differ.");
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(name.toLowerCase() + "\0" + code.toLowerCase())), id = [...new Uint8Array(bytes)].map((n) => n.toString(16).padStart(2, "0")).join("");
  const explicit = countryCode(code), suffix = countryCode(/\s([A-Z]{2})$/.exec(name)?.[1]), country = Object.hasOwn(countries, explicit) ? explicit : Object.hasOwn(countries, suffix) ? suffix : "";
  return { id: "cdnlive-" + id, sourceId: id, sourceName: name, sourceCode: code, provider: "cdnlive", providerName: "CDNLive", title: plainText(name), kind: "live", mode: "cdnlive-live", image: safeUrl(row.image) || "", country, categories: ["Live TV"], playerUrl: row.url, official: row.url, online: row.status === "online" ? true : row.status === "offline" ? false : null, sports: [] };
}
async function parseCdnLiveCatalog(directory3, sports, { countries = {} } = {}) {
  if (!Array.isArray(directory3?.channels) || !directory3.channels.length || directory3.total_channels !== directory3.channels.length) throw Error("CDNLive channel totals do not reconcile.");
  terminal(directory3);
  const channels = /* @__PURE__ */ new Map();
  for (const row of directory3.channels) {
    const item = await normalize(row, countries);
    if (channels.has(item.id)) throw Error("CDNLive repeated a channel identity.");
    channels.set(item.id, item);
  }
  const root = sports?.["cdn-live-tv"] ?? sports?.["cdnlivetv.tv"];
  if (!root || typeof root !== "object") throw Error("CDNLive sports directory unavailable.");
  terminal(sports);
  terminal(root);
  const groups = Object.entries(root).filter(([, rows]) => Array.isArray(rows));
  if (!groups.length) throw Error("CDNLive sports groups are incomplete.");
  const key2 = (name) => "total_events_" + name.toLowerCase().replaceAll(" ", "_");
  if (Object.keys(root).some((k) => k.startsWith("total_events_") && !groups.some(([name]) => key2(name) === k))) throw Error("CDNLive omitted a sports group.");
  let events = 0, references = 0;
  for (const [name, rows] of groups) {
    if (root[key2(name)] !== rows.length) throw Error("CDNLive event totals do not reconcile.");
    events += rows.length;
    const seen = /* @__PURE__ */ new Set();
    for (const event of rows) {
      if (typeof event.gameID !== "string" || !event.gameID || seen.has(event.gameID) || !Array.isArray(event.channels)) throw Error("CDNLive returned inconsistent event metadata.");
      seen.add(event.gameID);
      for (const ref of event.channels) {
        const item = await normalize({ name: ref.channel_name, code: ref.channel_code ?? "", url: ref.url, image: ref.image }, countries), previous = channels.get(item.id), selected = previous ?? item;
        selected.sports = [.../* @__PURE__ */ new Set([...selected.sports, name])];
        selected.categories = ["Live TV", ...selected.sports.map((s) => "Sports: " + s)];
        channels.set(item.id, selected);
        references++;
      }
    }
  }
  if (Number.isInteger(root.total_events) && root.total_events !== events) throw Error("CDNLive overall event totals do not reconcile.");
  return validateCdnLiveLibrary({ schema: 1, provider: "cdnlive", items: [], providerSeries: [], live: [...channels.values()], report: { complete: true, generatedAt: (/* @__PURE__ */ new Date()).toISOString(), source: "Complete normal public free channel directory and every published sports group/reference.", scope: "All published free-plan live channels and sports references. Naive event times are not used as a fabricated program guide. Original signed streams and in-stream advertising are resolved fresh at playback. Source availability can change.", channels: directory3.channels.length, sportsGroups: groups.length, sportsEvents: events, sportsReferences: references, counts: { videos: 0, shows: 0, live: channels.size } } });
}
function validateCdnLiveLibrary(value) {
  if (value?.schema !== 1 || value.provider !== "cdnlive" || value.report?.complete !== true || !Array.isArray(value.live) || !value.live.length || new Set(value.live.map((i) => i.id)).size !== value.live.length || value.live.length !== value.report.counts?.live || value.items?.length !== 0 || value.providerSeries?.length !== 0) throw Error("The complete CDNLive library could not be verified.");
  for (const i of value.live) {
    if (i.provider !== "cdnlive" || i.kind !== "live" || i.mode !== "cdnlive-live" || !HASH.test(i.sourceId ?? "") || i.id !== "cdnlive-" + i.sourceId || !i.title || !cdnLivePlayerUrl(i.playerUrl) || i.official !== i.playerUrl || ["url", "cookies", "headers", "token", "sessionId", "streams", "adTag", "license"].some((k) => k in i)) throw Error("CDNLive metadata contains an inconsistent or private playback offer.");
    const u = new URL(i.playerUrl);
    if (u.searchParams.get("name") !== i.sourceName || u.searchParams.get("code") !== i.sourceCode) throw Error("CDNLive source ownership changed.");
  }
  return value;
}
var CdnLiveGuest = class {
  constructor({ fetcher = globalThis.fetch, countries } = {}) {
    Object.assign(this, { fetcher, countries });
  }
  async request(url, { signal, json = true } = {}) {
    signal?.throwIfAborted();
    const r = await this.fetcher(url, { credentials: "omit", redirect: "error", cache: "no-store", signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(3e4)]) : AbortSignal.timeout(3e4) });
    if (!r.ok) throw Error("CDNLive returned HTTP " + r.status + ". Retry or use its website.");
    const text3 = await r.text();
    if (text3.length > (json ? 16e6 : 1048576)) throw Error("CDNLive response is too large to verify.");
    return json ? JSON.parse(text3) : text3;
  }
  async catalog({ signal, force = false } = {}) {
    if (!force && this.saved && Date.now() - this.saved.at < 6e4) return this.saved.value;
    const [directory3, sports, countries] = await Promise.all([this.request(CDN_LIVE_CATALOG, { signal }), this.request(CDN_LIVE_SPORTS, { signal }), this.countries ?? this.request(new URL("../data/world-countries.json", import.meta.url), { signal })]);
    const value = await parseCdnLiveCatalog(directory3, sports, { countries });
    signal?.throwIfAborted();
    this.saved = { at: Date.now(), value };
    return value;
  }
  async playback(item, { signal } = {}) {
    if (item?.provider !== "cdnlive" || item.mode !== "cdnlive-live" || item.id !== "cdnlive-" + item.sourceId || !HASH.test(item.sourceId ?? "")) throw Error("Invalid CDNLive channel.");
    const catalog = await this.catalog({ signal }), current = catalog.live.find((i) => i.id === item.id);
    if (!current || current.sourceName !== item.sourceName || current.sourceCode !== item.sourceCode) throw Error("This CDNLive channel is not in the current public guest directory.");
    const html = await this.request(current.playerUrl, { signal, json: false });
    return { kind: "hls", live: true, url: parseCdnLiveMedia(html) };
  }
};
var guest5 = new CdnLiveGuest();
var resolveCdnLive = (item, options) => guest5.playback(item, options);

// web/src/apk-library.mjs
var uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function philoId(id, type) {
  try {
    return /^[A-Za-z0-9_-]+$/.test(id) && new RegExp("^" + type + ":[1-9][0-9]{0,24}$").test(atob(id.replaceAll("-", "+").replaceAll("_", "/")));
  } catch {
    return false;
  }
}
function apkPublisherUrl(item) {
  if (item?.mode !== "apk-publisher" || item.freeGuestVerified !== true) return "";
  if (item.provider === "byutv" && uuid.test(item.sourceId) && item.id === "byutv-" + item.sourceId) return "https://www.byutv.org/?player-open=true&content-id=" + item.sourceId;
  if (item.provider === "philo" && philoId(item.showId, "Show")) {
    if (item.kind === "episode" && (!philoId(item.sourceId, "Episode") || item.id !== "philo-episode-" + item.sourceId)) return "";
    if (item.kind !== "episode" && (item.sourceId !== item.showId || item.id !== "philo-vod-" + item.showId)) return "";
    if (item.presentationId && !philoId(item.presentationId, "VOD")) return "";
    return item.presentationId ? "https://www.philo.com/player/presentation/" + item.presentationId : "https://www.philo.com/player/show/" + item.showId;
  }
  return "";
}

// web/src/publisher-links.mjs
var numeric2 = /^[1-9][0-9]{0,14}$/;
var privateFields3 = ["url", "video_url", "video_hls_url", "stream_url", "token", "headers", "cookies", "csrf", "streams", "adTag", "license", "session", "sessionId"];
function philoIdentity(id) {
  if (!/^Q2hhbm5lbDo[A-Za-z0-9_-]{10,64}$/.test(id ?? "")) return false;
  try {
    return /^Channel:[1-9][0-9]{0,24}$/.test(atob(id.replaceAll("-", "+").replaceAll("_", "/")));
  } catch {
    return false;
  }
}
function publisherLinkUrl(item) {
  if (item?.mode !== "publisher-link" || item.freeGuestVerified !== true || privateFields3.some((key2) => key2 in item) || ["isPaid", "subscriptionRequired", "isPreview", "isTrailer"].some((key2) => item[key2] === true)) return "";
  const url = safeUrl(item.official);
  if (!url) return "";
  const u = new URL(url);
  if (u.search || u.hash) return "";
  if (item.provider === "fawesome" && item.kind === "film" && numeric2.test(item.sourceId ?? "") && item.id === "fawesome-" + item.sourceId && u.hostname === "fawesome.tv" && new RegExp("^/movies/" + item.sourceId + "/[a-z0-9-]+/?$").test(u.pathname)) return url;
  if (item.provider === "philo" && item.kind === "live" && philoIdentity(item.sourceId) && item.id === "philo-" + item.sourceId && item.publisherFreeGroupVerified === true && u.hostname === "www.philo.com" && u.pathname === "/player/channel/" + item.sourceId) return url;
  return "";
}
function resolvePublisherLink(item, { signal } = {}) {
  signal?.throwIfAborted();
  const url = publisherLinkUrl(item);
  if (!url) throw Error("This title has no verified official publisher player link.");
  return { kind: "external", url };
}

// web/src/sources.mjs
async function loadRokuSeriesFile(series, { signal } = {}) {
  if (!isRokuSeriesReference(series)) throw Error("This series has no saved episode list.");
  const { data } = await fetchJson(new URL("../data/" + series.episodeFile, import.meta.url), { signal, timeout: 45e3, maxLength: 32e6 });
  return parseRokuEpisodeFile(series, data);
}
async function resolvePlayback(item, catalog, { signal, position = 0, continuePlayback = false } = {}) {
  if (item.provider === "plex") return resolvePlex(item, { signal, continuePlayback });
  if (item.provider === "pluto") return resolvePluto(item, { signal });
  if (item.provider === "pbs") return resolveRegularPbs(item);
  if (item.mode === "runtime") return resolveRuntime(item, { signal });
  if (item.mode === "freetv") return resolveFreeTv(item, { signal });
  if (item.provider === "byutv" && item.mode === "apk-publisher") return resolveByu(item, { signal });
  if (item.mode === "cdnlive-live") return resolveCdnLive(item, { signal });
  if (item.mode === "apk-publisher") {
    const url = apkPublisherUrl(item);
    if (!url) throw Error("This title has no verified official publisher player link.");
    return { kind: "external", url };
  }
  if (item.mode === "publisher-link") return resolvePublisherLink(item, { signal });
  if (["newson-live", "newson-latest"].includes(item.mode)) return resolveNewsOn(item, { signal });
  if (item.mode === "xumo-live") return resolveXumo(item, { signal });
  if (item.mode === "cw-live") return resolveCw(item, { signal });
  if (item.mode === "yupp-live") return resolveYupp(item, { signal });
  if (item.mode === "worldtv") return resolveWorldTv(item);
  if (item.mode === "redbull") return resolveRedBull(item, { signal });
  if (item.mode === "revry") return resolveRevry(item, { signal });
  if (["filmzie-movie", "filmzie-episode"].includes(item.mode)) return resolveFilmzie(item, { signal });
  if (item.provider === "roku" && (item.mode === "roku-link" || item.kind === "series")) return resolveRoku(item, { signal, position, continuePlayback });
  if (["pbs", "youtube"].includes(item.mode)) {
    let url = "";
    if (item.mode === "pbs" && item.embedAllowed === true) url = `https://player.pbs.org/viralplayer/${item.sourceId}/`;
    if (item.mode === "youtube") url = `https://www.youtube-nocookie.com/embed/${item.sourceId}`;
    if (!publisherEmbedUrl(url)) throw Error("The publisher has not supplied a supported embedded player for this title.");
    return { kind: "embed", url, official: item.official };
  }
  if (item.mode === "nfb") {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(item.slug)) throw Error("This film has an invalid publisher address.");
    return { kind: "embed", url: `https://www.nfb.ca/film/${item.slug}/embed/player/`, official: item.official };
  }
  if (item.mode === "nasa" || item.mode === "nasa-live") return nasaVideo(item.sourceId, { live: item.mode === "nasa-live", signal });
  if (item.mode === "hls") {
    const url = safeUrl(item.url, ["30a-tv.com"]);
    if (!url || !new URL(url).pathname.endsWith(".m3u8")) throw Error("The publisher stream is unavailable.");
    return { kind: "hls", url, live: true };
  }
  let selected = item;
  let offset = 0;
  let next;
  if (item.mode === "archive-linear") {
    const schedule = archiveSchedule(catalog.items, item.lineupCategory);
    if (!schedule) throw Error("This collection does not have a current lineup.");
    selected = schedule.item;
    offset = schedule.offset;
    next = schedule.next;
  }
  if (selected.mode === "archive") {
    const offer2 = await archiveVideo(selected.sourceId, { file: selected.file, signal });
    return { ...offer2, offset, nowPlaying: item.mode === "archive-linear" ? selected.title : "", next: next?.title, live: item.kind === "live" };
  }
  throw Error("This provider currently opens on its own website.");
}

// web/src/roku-episodes.mjs
var API8 = "https://sheepbox-roku-guest-preview.aj-2e2.workers.dev/v1/roku/episodes";
var ID3 = /^[a-f0-9]{32}$/;
var privateFields4 = ["url", "streams", "cookies", "headers", "token", "csrf", "adTag", "license"];
function validateRokuEpisodes(show, data) {
  if (!(isRokuExternalSeries(show) || isRokuDynamicSeries(show)) || data?.schema !== 1 || data.provider !== "roku" || data.complete !== true || data.seriesId !== show.id || !Number.isFinite(Date.parse(data.checkedAt)) || !Array.isArray(data.items) || new Set(data.items.map((i) => i.id)).size !== data.items.length) throw Error("The complete Roku episode list could not be verified.");
  for (const i of data.items) if (!ID3.test(i.sourceId ?? "") || i.id !== "roku-" + i.sourceId || i.kind !== "episode" || i.provider !== "roku" || i.mode !== "roku-link" || i.seriesId !== show.id || i.episodeOf !== show.id || i.freeGuestVerified !== true || !i.title || privateFields4.some((key2) => key2 in i)) throw Error("Roku returned inconsistent episode metadata.");
  return data;
}
var cacheName = "sheepbox-library-data-v1";
var key = (id) => new URL("../data/roku/guest-series/" + id + ".json", import.meta.url).href;
async function loadRokuSeries(show, { signal, fetcher = globalThis.fetch, cacheStorage = globalThis.caches, force = false } = {}) {
  signal?.throwIfAborted();
  if (!(isRokuExternalSeries(show) || isRokuDynamicSeries(show))) throw Error("This show has no verified Roku identity.");
  let previous, cache;
  try {
    cache = await cacheStorage.open(cacheName);
    const saved3 = await cache.match(key(show.sourceId));
    if (saved3) previous = validateRokuEpisodes(show, await saved3.json());
  } catch {
  }
  signal?.throwIfAborted();
  const age = previous ? Date.now() - Date.parse(previous.checkedAt) : Infinity;
  if (!force && previous && age >= 0 && age < 216e5) return previous;
  try {
    const r = await fetcher(API8, { method: "POST", credentials: "omit", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ seriesId: show.sourceId }), signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(9e4)]) : AbortSignal.timeout(9e4) });
    if (!r.ok) throw Error("Roku\u2019s episode list could not load. Retry or use its website.");
    const value = validateRokuEpisodes(show, await r.json());
    signal?.throwIfAborted();
    try {
      await cache?.put(key(show.sourceId), Response.json(value));
    } catch {
    }
    return value;
  } catch (error) {
    signal?.throwIfAborted();
    if (previous) return { ...previous, retained: true };
    throw error;
  }
}

// web/src/channel-provider.mjs
var rokuId = /^[a-f0-9]{32}$/;
var textKey = (text3) => fold(text3).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
function matchesSelection(item, selection) {
  if (selection === "channel") return item.kind === "live";
  if (selection === "series") return item.kind === "series";
  if (selection === "episode") return item.kind === "episode";
  return ["film", "movie", "video"].includes(item.kind);
}
function selections(catalog) {
  const series = (catalog.providerSeries ?? []).map((row) => ({ ...row, kind: "series" }));
  return [...catalog.items ?? [], ...catalog.live ?? [], ...series];
}
function unique(items) {
  const itemsById = new Map(items.map((item) => [item.id, item]));
  return itemsById.size === 1 ? itemsById.values().next().value : void 0;
}
function sourceIdentity(program) {
  const id = program.sourceId ?? "";
  return id.startsWith(program.provider + ":") ? id.slice(program.provider.length + 1) : id;
}
function findChannelTitle(program, catalog) {
  const rows = selections(catalog).filter((row) => row.provider === program.provider && matchesSelection(row, program.selection));
  const sourceId = sourceIdentity(program);
  const unwrappedId = sourceId.replace(/^(?:movie|video|episode|series|channel):/, "");
  for (const id of new Set([sourceId, unwrappedId].filter(Boolean))) {
    const matching = rows.filter((item) => [item.id, item.sourceId, item.videoId].includes(id) || item.id === program.provider + "-" + id);
    if (matching.length) return unique(matching);
  }
  const title = textKey(program.title);
  return title ? unique(rows.filter((item) => textKey(item.title) === title)) : void 0;
}
async function rokuEpisodes(show, options) {
  if (isRokuSeriesReference(show)) return loadRokuSeriesFile(show, options);
  if (isRokuExternalSeries(show)) return (await loadRokuSeries(show, options)).items;
  return [];
}
async function firstEpisode(series, catalog, options) {
  if (series.provider === "roku") return (await rokuEpisodes(series, options))[0];
  if (series.provider === "plex" && isPlexSeries(series)) {
    const result = await loadPlexSeries(series, options);
    return result.items[0];
  }
  for (const id of series.episodes ?? []) {
    const episode = catalog.items?.find((item) => item.id === id && item.provider === series.provider);
    if (episode) return episode;
  }
}
async function resolveChannelProvider(program, { signal } = {}) {
  if (!validChannelProgram(program)) return null;
  const sourceId = sourceIdentity(program).replace(/^(?:roku-|movie:|episode:)/, "");
  if (program.provider === "roku" && rokuId.test(sourceId) && ["movie", "episode"].includes(program.selection)) {
    return resolveRokuVideo(sourceId, program.selection === "movie" ? "film" : "episode", { signal, continuePlayback: true });
  }
  const { data: catalog } = await fetchJson(
    new URL("../data/" + channelCatalog(program), import.meta.url),
    { signal, timeout: 45e3, maxLength: 64e6 }
  );
  if (catalog.schema !== 1 || !Array.isArray(catalog.items)) return null;
  let item = findChannelTitle(program, catalog);
  if (item?.kind === "series") item = await firstEpisode(item, catalog, { signal });
  if (!item) return null;
  const offer2 = await resolvePlayback(item, catalog, { signal, continuePlayback: true });
  return offer2.kind === "external" ? null : offer2;
}

// web/src/dash.mjs
var library;
var retirement = Promise.resolve();
function retireDash(player2) {
  if (!player2) return retirement;
  let closing;
  try {
    closing = player2.destroy();
  } catch {
    closing = Promise.resolve();
  }
  retirement = Promise.allSettled([retirement, closing]).then(() => {
  });
  return retirement;
}
async function loadDash() {
  if (globalThis.shaka) return globalThis.shaka;
  library ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL("../vendor/shaka-player-5.3.4.compiled.js", import.meta.url).href;
    script.onload = () => resolve(globalThis.shaka);
    script.onerror = () => {
      library = null;
      script.remove();
      reject(Error("The protected video player could not load. Please retry."));
    };
    document.head.append(script);
  });
  return library;
}
function licenseFilter(shaka, offer2, signal) {
  return async (type, request7) => {
    if (type !== shaka.net.NetworkingEngine.RequestType.LICENSE) return;
    signal.throwIfAborted();
    request7.allowCrossSiteCredentials = false;
    const body = request7.body, bytes = ArrayBuffer.isView(body) ? new Uint8Array(body.buffer, body.byteOffset, body.byteLength) : body instanceof ArrayBuffer ? new Uint8Array(body) : null;
    const certificate = (!request7.licenseRequestType || request7.licenseRequestType === "license-request") && bytes?.length === 2 && bytes[0] === 8 && bytes[1] === 4;
    if (certificate || ["individualization-request", "license-release"].includes(request7.licenseRequestType)) return;
    const url = await offer2.drm.refreshLicense({ signal });
    signal.throwIfAborted();
    if (!safeUrl(url) || new URL(url).protocol !== "https:") throw Error("The publisher did not authorize a secure playback licence.");
    request7.uris = [url];
  };
}
async function openDash(video, offer2, { signal, onError, onTracks, onPlayer = () => {
} } = {}) {
  const shaka = await loadDash();
  await retirement;
  signal.throwIfAborted();
  shaka.polyfill.installAll();
  if (!shaka.Player.isBrowserSupported() || offer2.clear !== true && !navigator.requestMediaKeySystemAccess) throw Error("Protected playback needs a browser with Widevine enabled, such as Chrome or Edge. You can also use the publisher\u2019s website.");
  if (offer2.clear !== true && (!safeUrl(offer2.drm?.licenseUrl) || typeof offer2.drm.refreshLicense !== "function")) throw Error("The publisher did not authorize protected playback.");
  const player2 = new shaka.Player();
  onPlayer(player2);
  let fatalError;
  player2.addEventListener("error", (event) => {
    if (event.detail?.severity === shaka.util.Error.Severity.CRITICAL) {
      fatalError = event.detail;
      onError?.(event.detail);
    }
  });
  player2.addEventListener("trackschanged", () => onTracks?.(player2));
  player2.configure({ ...offer2.clear === true ? {} : { drm: { servers: { "com.widevine.alpha": offer2.drm.licenseUrl }, preferredKeySystems: ["com.widevine.alpha"] } }, streaming: { bufferingGoal: 30, bufferBehind: 30 }, preferredTextLanguage: "en" });
  if (offer2.clear !== true) player2.getNetworkingEngine().registerRequestFilter(licenseFilter(shaka, offer2, signal));
  if (typeof offer2.beforeRequest === "function") player2.getNetworkingEngine().registerRequestFilter(async (type, request7) => {
    signal.throwIfAborted();
    await offer2.beforeRequest(type, request7, { signal });
    signal.throwIfAborted();
  });
  await player2.attach(video);
  signal.throwIfAborted();
  let timer;
  try {
    await Promise.race([player2.load(offer2.url, null, "application/dash+xml"), new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error("Protected playback took too long to start. Retry, or open the publisher\u2019s website.")), 6e4);
    })]);
    const deadline = Date.now() + 3e4;
    while (offer2.clear !== true && !Object.values(player2.getKeyStatuses()).some((status) => ["usable", "output-downscaled"].includes(status))) {
      signal.throwIfAborted();
      if (fatalError) throw fatalError;
      if (Date.now() > deadline) throw Error("The publisher did not finish authorizing protected playback.");
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  } catch (error) {
    signal.throwIfAborted();
    throw Error([6001, 6002].includes(error.code) ? "Protected playback needs Widevine enabled in a supported browser, such as Chrome or Edge. You can also use the publisher\u2019s website." : "The publisher\u2019s protected video could not start. Retry, or open its website.");
  } finally {
    clearTimeout(timer);
  }
  signal.throwIfAborted();
  return player2;
}

// web/src/autoplay.mjs
async function checkUnmutedAutoplay(video, { signal, isCurrent = () => true, timeoutMs = 8e3 } = {}) {
  signal?.throwIfAborted();
  if (!isCurrent()) return false;
  const position = video.currentTime;
  let timer, abort, expired = false;
  const playing = (async () => video.play())();
  playing.then(() => {
    if (expired || signal?.aborted || !isCurrent()) video.pause();
  }, () => {
  });
  try {
    await Promise.race([playing, new Promise((_, reject) => {
      timer = setTimeout(() => {
        expired = true;
        reject(Error("Autoplay check timed out."));
      }, timeoutMs);
    }), new Promise((_, reject) => {
      abort = () => reject(signal.reason);
      signal?.addEventListener("abort", abort, { once: true });
    })]);
    signal?.throwIfAborted();
    return isCurrent();
  } catch (error) {
    signal?.throwIfAborted();
    if (!isCurrent()) return false;
    if (error?.name === "NotAllowedError" || expired) return false;
    throw error;
  } finally {
    clearTimeout(timer);
    if (abort) signal?.removeEventListener("abort", abort);
    video.pause();
    if (isCurrent() && !signal?.aborted && Number.isFinite(position)) video.currentTime = position;
  }
}

// web/src/player.mjs
var hlsLibrary;
async function loadHls() {
  if (globalThis.Hls) return globalThis.Hls;
  hlsLibrary ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = new URL("../vendor/hls-1.7.4.min.js", import.meta.url).href;
    script.onload = () => resolve(globalThis.Hls);
    script.onerror = () => {
      hlsLibrary = null;
      reject(Error("The video player could not load. Please retry."));
    };
    document.head.append(script);
  });
  return hlsLibrary;
}
var WebPlayer = class {
  constructor(container, { onStatus = () => {
  }, onProgress = () => {
  }, onEnded = () => {
  }, onCaptions = () => {
  } } = {}) {
    Object.assign(this, { container, onStatus, onProgress, onEnded, onCaptions });
    this.generation = 0;
  }
  stop() {
    this.generation++;
    this.autoplayChecking = false;
    const wasAdBlocking = this.ads?.blocking;
    this.drmController?.abort();
    this.drmController = null;
    retireDash(this.dash);
    this.dash = null;
    this.ads?.destroy();
    this.ads = null;
    this.trackController?.abort();
    this.trackController = null;
    for (const url of this.trackUrls ?? []) URL.revokeObjectURL(url);
    this.trackUrls = [];
    this.externalTracks = [];
    if (this.video) {
      if (!wasAdBlocking) this.onProgress(this.video.currentTime, this.video.duration);
      this.video.pause();
      this.video.removeAttribute("src");
      this.video.load();
    }
    this.hls?.destroy();
    this.hls = null;
    this.video = null;
    this.container.replaceChildren();
  }
  async open(offer2, { position = 0, captions = false, title = "Video", controls = true } = {}) {
    this.stop();
    const generation = this.generation;
    if (offer2.kind === "embed") {
      const url = publisherEmbedUrl(offer2.url);
      if (!url) throw Error("Unsupported publisher player.");
      const frame = document.createElement("iframe");
      frame.src = url;
      frame.title = `${title} \u2014 publisher player`;
      frame.allow = "autoplay; fullscreen; picture-in-picture; encrypted-media";
      frame.allowFullscreen = true;
      frame.referrerPolicy = "strict-origin-when-cross-origin";
      frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-presentation allow-popups allow-forms allow-popups-to-escape-sandbox");
      this.container.append(frame);
      this.onStatus("Use the publisher\u2019s player controls.");
      return;
    }
    if (!safeUrl(offer2.url)) throw Error("Unsupported video address.");
    const hasAds = !!(offer2.adTag || offer2.createAds);
    const video = document.createElement("video");
    this.video = video;
    this.preferCaptions = captions;
    video.controls = controls && !hasAds;
    video.playsInline = true;
    video.preload = "metadata";
    if (["hls", "dash"].includes(offer2.kind)) video.crossOrigin = "anonymous";
    video.setAttribute("aria-label", title);
    this.container.append(video);
    let failed = false;
    const failure = () => {
      if (!failed && generation === this.generation) {
        failed = true;
        this.onStatus("This video could not start. Retry, or open the publisher\u2019s website.", "error");
      }
    };
    video.addEventListener("error", failure);
    video.addEventListener("waiting", () => {
      if (!this.ads?.blocking) this.onStatus("Buffering\u2026");
    });
    let started = false;
    video.addEventListener("playing", () => {
      if (!this.ads?.blocking) {
        this.onStatus(offer2.live ? "Live now" : "Playing");
        if (!started && generation === this.generation) {
          started = true;
          Promise.resolve().then(() => offer2.onStarted?.()).catch(() => {
          });
        }
      }
    });
    video.addEventListener("pause", () => {
      if (!this.ads?.blocking && !video.ended && video.readyState) this.onStatus("Paused");
    });
    video.textTracks.addEventListener("addtrack", () => {
      if (generation === this.generation) {
        this.captions(this.preferCaptions);
        this.onCaptions(this.hasCaptions());
      }
    });
    video.addEventListener("loadedmetadata", () => {
      const offset = Number(offer2.offset) || position;
      if (offset > 0 && Number.isFinite(video.duration)) video.currentTime = Math.min(offset, Math.max(0, video.duration - 1));
      if (!this.ads?.started && controls) this.onStatus(offer2.kind === "dash" ? "Preparing protected playback\u2026" : "Ready \u2014 press Play to watch.");
      this.captions(this.preferCaptions);
      this.onCaptions(this.hasCaptions());
    });
    let stamp = 0;
    video.addEventListener("timeupdate", () => {
      if (!this.ads?.blocking && Date.now() - stamp > 5e3) {
        stamp = Date.now();
        this.onProgress(video.currentTime, video.duration);
      }
    });
    video.addEventListener("ended", () => {
      if (this.autoplayChecking) return;
      if (this.ads) this.ads.ended();
      else this.onEnded();
    });
    let startButton;
    if (hasAds) {
      video.disablePictureInPicture = true;
      video.controlsList?.add("nofullscreen");
      const ima = await loadAdvertising();
      if (generation !== this.generation) return;
      const showPlay = () => {
        if (generation !== this.generation) return;
        if (startButton) {
          startButton.hidden = false;
          startButton.disabled = false;
        }
        this.onStatus("Ready \u2014 press Play to watch.");
      };
      const options = { container: this.container, video, adTag: offer2.adTag, onStatus: this.onStatus, onComplete: offer2.onAdComplete, onEnded: this.onEnded, onPlaybackBlocked: showPlay };
      this.ads = offer2.createAds ? offer2.createAds(ima, options) : new PublisherAds(ima, options);
      const play = document.createElement("button");
      startButton = play;
      play.type = "button";
      play.className = "button publisher-start";
      play.textContent = "\u25B6 Play";
      play.setAttribute("aria-label", "Play video");
      play.disabled = offer2.kind === "dash";
      play.hidden = !!(offer2.autoplay || offer2.continuePlayback);
      play.addEventListener("click", () => {
        if (generation !== this.generation) return;
        try {
          if (this.ads.started && !this.ads.blocking) video.play().then(() => {
            play.hidden = true;
          }).catch(showPlay);
          else {
            this.ads.start({ autoplay: false, continuous: offer2.continuePlayback === true });
            play.hidden = true;
          }
        } catch {
          showPlay();
        }
      });
      this.container.append(play);
      video.addEventListener("play", () => {
        if (this.ads && !this.ads.started && !this.autoplayChecking) video.pause();
      });
    }
    if (offer2.tracks?.length) {
      const controller = new AbortController();
      this.trackController = controller;
      const timer = setTimeout(() => controller.abort(), 15e3);
      Promise.allSettled(offer2.tracks.map(async (supplied) => {
        const response = await fetch(supplied.url, { signal: controller.signal, credentials: "omit" });
        if (!response.ok) return;
        const text3 = await response.text();
        if (text3.length > 1e6 || !text3.trimStart().startsWith("WEBVTT") || generation !== this.generation) return;
        const url = URL.createObjectURL(new Blob([text3], { type: "text/vtt" }));
        (this.trackUrls ??= []).push(url);
        const track = document.createElement("track");
        track.kind = "subtitles";
        track.label = supplied.label;
        track.srclang = supplied.language;
        track.src = url;
        track.default = this.preferCaptions;
        track.addEventListener("load", () => {
          if (generation === this.generation) {
            this.captions(this.preferCaptions);
            this.onCaptions(true);
          }
        });
        this.externalTracks.push(track);
        video.append(track);
        track.track.mode = this.preferCaptions ? "showing" : "hidden";
      })).finally(() => clearTimeout(timer));
    }
    if (offer2.kind === "dash") {
      const controller = new AbortController();
      this.drmController = controller;
      try {
        await openDash(video, offer2, { signal: controller.signal, onPlayer: (player2) => {
          if (generation === this.generation) this.dash = player2;
          else retireDash(player2);
        }, onError: failure, onTracks: () => {
          if (generation === this.generation) {
            this.captions(this.preferCaptions);
            this.onCaptions(this.hasCaptions());
          }
        } });
        if (failed) throw Error("The publisher\u2019s protected video could not start. Retry, or open its website.");
        if (generation !== this.generation) return;
        if (startButton) startButton.disabled = false;
        if (startButton && (offer2.autoplay || offer2.continuePlayback)) {
          this.autoplayChecking = true;
          let allowed;
          try {
            allowed = await checkUnmutedAutoplay(video, { signal: controller.signal, isCurrent: () => generation === this.generation });
          } finally {
            this.autoplayChecking = false;
          }
          if (generation !== this.generation) return;
          if (allowed) {
            try {
              this.ads.start({ autoplay: true, continuous: offer2.continuePlayback === true });
              startButton.hidden = true;
            } catch {
              startButton.hidden = false;
              this.onStatus("Ready \u2014 press Play to watch.");
            }
          } else {
            startButton.hidden = false;
            this.onStatus("Ready \u2014 press Play to watch.");
          }
        } else if (video.paused && !this.ads?.started) this.onStatus("Ready \u2014 press Play to watch.");
      } catch (error) {
        if (generation === this.generation) {
          controller.abort();
          retireDash(this.dash);
          this.dash = null;
          this.onStatus(error.message || "Protected playback is unavailable in this browser. Use the publisher\u2019s website.", "error");
          throw error;
        }
      }
    } else if (offer2.kind === "hls" && offer2.nativeHlsPreferred && video.canPlayType("application/vnd.apple.mpegurl")) {
      video.removeAttribute("crossorigin");
      video.src = offer2.url;
    } else if (offer2.kind === "hls") {
      const Hls = await loadHls();
      if (generation !== this.generation) return;
      if (Hls?.isSupported()) {
        const hls = new Hls({ maxBufferLength: 30, backBufferLength: 30, enableWorker: true });
        this.hls = hls;
        hls.on(Hls.Events.ERROR, (_, data) => {
          if (data.fatal) failure();
        });
        hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, () => {
          if (generation === this.generation) {
            this.onCaptions(this.hasCaptions());
            this.captions(this.preferCaptions);
          }
        });
        hls.loadSource(offer2.url);
        hls.attachMedia(video);
      } else if (video.canPlayType("application/vnd.apple.mpegurl")) video.src = offer2.url;
      else throw Error("This browser does not support this stream. Try a current browser or the publisher\u2019s website.");
    } else video.src = offer2.url;
  }
  hasCaptions() {
    return !!this.dash?.getTextTracks().length || !!this.hls?.subtitleTracks.length || !!this.video && [...this.video.textTracks].some((track) => ["subtitles", "captions"].includes(track.kind));
  }
  captions(enabled) {
    this.preferCaptions = enabled;
    if (this.dash) {
      const tracks = this.dash.getTextTracks(), chosen = tracks.find((track) => /^en\b|^eng$/i.test(track.language)) ?? tracks[0];
      if (enabled && chosen && !chosen.active) this.dash.selectTextTrack(chosen);
      else if (!enabled && tracks.some((track) => track.active)) this.dash.selectTextTrack(null);
      if (tracks.length) {
        for (const element of this.externalTracks ?? []) element.track.mode = "disabled";
        return;
      }
    }
    if (this.hls) {
      this.hls.subtitleDisplay = enabled;
      this.hls.subtitleTrack = enabled && this.hls.subtitleTracks.length ? 0 : -1;
    }
    if (this.video) {
      const tracks = [...this.video.textTracks].filter((track) => ["subtitles", "captions"].includes(track.kind));
      const chosen = tracks.find((track) => track.kind === "subtitles" && (/^en\b|^eng$/i.test(track.language) || /english/i.test(track.label))) ?? tracks.find((track) => track.cues?.length) ?? tracks[0];
      for (const track of tracks) track.mode = enabled && track === chosen ? "showing" : "disabled";
    }
  }
  async fullscreen() {
    const video = this.video;
    if (this.container.requestFullscreen) await this.container.requestFullscreen();
    else if (video?.webkitEnterFullscreen) video.webkitEnterFullscreen();
  }
  async pictureInPicture() {
    if (!this.video || !document.pictureInPictureEnabled) return false;
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else await this.video.requestPictureInPicture();
    return true;
  }
};

// web/src/channel-player.mjs
var send = (type, values = {}) => parent.postMessage({ channelPlayer: type, ...values }, WATCH_ORIGIN);
var surface = document.getElementById("player");
var player;
var task;
var close = () => {
  task?.abort();
  player?.stop();
  player = null;
};
async function open(program) {
  close();
  const own = new AbortController();
  task = own;
  try {
    const offer2 = await resolveChannelProvider(program, { signal: own.signal });
    if (own.signal.aborted) return;
    if (!offer2) {
      send("unavailable");
      return;
    }
    let failed = false;
    const unavailable2 = () => {
      if (own.signal.aborted || failed) return;
      failed = true;
      send("unavailable");
    };
    player = new WebPlayer(surface, {
      onStatus(message, kind) {
        if (own.signal.aborted) return;
        if (kind === "error") unavailable2();
        else {
          send("status", { message });
          if (offer2.live && message === "Live now") send("live");
        }
      },
      onEnded() {
        if (!own.signal.aborted) send("ended");
      }
    });
    await player.open(offer2, { title: program.title });
    if (own.signal.aborted || failed) return;
    send("opened");
    const video = player.video;
    if (!video) {
      if (program.selection === "channel") send("live");
      return;
    }
    if (offer2.adTag || offer2.createAds) return;
    try {
      await video.play();
    } catch {
      if (!own.signal.aborted) send("status", { message: "Press Play in the player to watch." });
    }
  } catch {
    if (!own.signal.aborted) send("unavailable");
  }
}
if (parent !== window) {
  window.addEventListener("message", (event) => {
    if (event.origin === WATCH_ORIGIN && event.source === parent && event.data?.channelPlayer === "play" && validChannelProgram(event.data.program)) void open(event.data.program);
  });
  window.addEventListener("pagehide", close);
  send("ready");
}
