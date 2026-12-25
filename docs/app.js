import { T, CATS, PRIVACY } from "./i18n.js";
import { SUPABASE_URL, SUPABASE_KEY, SUPPORT_WHATSAPP } from "./config.js";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const $ = (s) => document.querySelector(s);
let lang = localStorage.lang === "en" ? 0 : 1;
let me = null, areas = [], region = null, regions = [];
const t = (k) => T[k][lang];
const loc = (o) => (lang ? o.name_kn : o.name_en);

// Tagged template that escapes every value unless it is already markup.
class Html { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = (v) => v instanceof Html ? v.s : Array.isArray(v) ? v.map(esc).join("") : v == null || v === false ? "" :
  String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const h = (s, ...v) => new Html(s.reduce((a, x, i) => a + esc(v[i - 1]) + x));

const icon = (d) => h`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const NAV = [["home", "M3 11l9-7 9 7v9H3zM9 20v-6h6v6"], ["search", "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4"],
  ["community", "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c.5-3.5 3.2-6 6.5-6s6 2.5 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14c2 .8 3.3 3 3.5 6"],
  ["requests", "M12 4v16M4 12h16"], ["profile", "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c.8-4 4-6.5 8-6.5s7.2 2.5 8 6.5"]];

function toast(m) { $("#toast").textContent = m; clearTimeout(toast.t); toast.t = setTimeout(() => ($("#toast").textContent = ""), 3500); }
const CODES = ["phone_taken", "too_many", "bad_login", "bad_password", "bad_place", "event_date", "no_member", "visitor_only", "trip_date", "emptyPost", "badPhoto"];
function say(e) {
  const m = String(e?.message ?? e), code = CODES.find((c) => m.includes(c));
  if (code) return t(code);
  console.error(e);
  return /fetch|network/i.test(m) ? t("xnet") : t("xfail");
}
async function q(p) { const { data, error } = await p; if (error) throw error; return data; }
async function account(body) {
  const { data, error } = await db.functions.invoke("account", { body });
  if (error) { const j = await error.context?.json?.().catch(() => null); throw new Error(j?.error ?? error.message); }
  return data;
}

// ---------- small pieces ----------
const when = (d, o = { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) =>
  new Intl.DateTimeFormat(lang ? "kn-IN" : "en-IN", { timeZone: "Asia/Kolkata", ...o }).format(new Date(d));
const area = (id) => { const a = areas.find((x) => x.id === id); return a ? loc(a) : ""; };
const place = (x) => [area(x.area_id), cityName(x.region_id)].filter(Boolean).join(", ");
const homes = (p) => p.hometown_region_id ? h`${t("homeBase")}: ${area(p.hometown_area_id)}, ${cityName(p.hometown_region_id)}<br>${t("livesIn")}: ${place(p)}` : place(p);
const cities = () => regions.filter((r) => r.live);
// Businesses can be listed only in areas marked for listings; residents can pick any area.
const areaOpts = (v, city, biz) => areas.filter((a) => a.region_id === city && (!biz || a.listings || a.id === v)).map((a) => h`<option value="${a.id}" ${a.id === v && h`selected`}>${loc(a)}</option>`);
// Areas of every open city, with the city being viewed first.
const allAreaOpts = (v, biz) => [region, ...cities().filter((r) => r.id !== region.id)].map((r) => h`<optgroup label="${loc(r)}">${areaOpts(v, r.id, biz)}</optgroup>`);
const cityName = (id) => { const r = regions.find((x) => x.id === id); return r ? loc(r) : ""; };
const visiting = () => !lives(me, region.id);
// Toggle between cities, with what the viewer is in the city now showing.
const cityPick = () => cities().length > 1 && h`<div class="stack tight"><div class="toggle" role="group" aria-label="${t("city")}">${cities().map((r) => h`<button type="button" data-act="city" data-id="${r.id}" aria-pressed="${r.id === region.id}">${loc(r)}</button>`)}</div>
  ${me && h`<p class="mute">${visiting() ? h`<span class="badge grey">${t("visitorL")}</span> ${t("visitNote")}` : me.verified && h`<span class="badge">${t("verifiedR")}</span>`}</p>`}</div>`;
const visitorStop = () => h`${cityPick()}<div class="empty"><p>${t("visitor_only")}</p><a class="btn alt" href="#/profile">${t("addHome")}</a></div>`;
const catOpts = (v, noTrips) => Object.entries(CATS).filter(([k]) => !noTrips || !isTrip(k)).map(([k, c]) => h`<option value="${k}" ${k === v && h`selected`}>${c[lang]}</option>`);
const stars = (n) => h`<span class="stars" role="img" aria-label="${n}/5">${"★".repeat(n)}${"☆".repeat(5 - n)}</span>`;
// The same person is a resident in their own city's pages and a visitor in another city's pages.
const lives = (p, city) => !!p && (p.region_id === city || p.hometown_region_id === city);
const okR = (p, city) => p && (!lives(p, city) ? h`<span class="badge grey">${t("visitorL")}</span>` : p.verified && h`<span class="badge">${t("verifiedR")}</span>`);
const WHO = "profiles!author_id(id,name,verified,region_id,hometown_region_id)";
const empty = (m, more) => h`<div class="empty"><p>${m}</p>${more}</div>`;
const field = (label, input, hint) => h`<label>${label}${hint && h`<span class="hint">${hint}</span>`}${input}</label>`;
const submit = (label) => h`<p class="err" role="alert"></p><button class="btn full">${label}</button>`;
const act = (label, name, data = {}, cls = "btn alt sm") =>
  h`<button type="button" class="${cls}" data-act="${name}" ${Object.entries(data).map(([k, v]) => h` data-${k}="${v}"`)}>${label}</button>`;
const adminBtn = (label, kind, id, a, sure) => act(label, "admin", { kind, id, do: a, ...(sure && { sure: 1 }) });
const canAsk = (k, id) => me && h`<a class="link" href="#/report/${k}/${id}">${t("report")}</a>`;
const joinCard = () => h`<div class="empty"><p>${t("needJoin")}</p><div class="row"><a class="btn" href="#/join">${t("join")}</a><a class="btn alt" href="#/login">${t("login")}</a></div></div>`;

async function photos(rows) {
  const paths = [...new Set(rows.map((r) => r.photo_path).filter(Boolean))];
  if (!paths.length) return {};
  const { data } = await db.storage.from("photos").createSignedUrls(paths, 3600);
  return Object.fromEntries((data ?? []).map((x) => [x.path, x.signedUrl]));
}
// Re-drawing the photo makes it small and drops hidden details such as GPS location.
async function upload(file) {
  let img;
  try { img = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { throw new Error("badPhoto"); }
  const k = Math.min(1, 1280 / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.8));
  if (!blob) throw new Error("badPhoto");
  const path = `${me.id}/${crypto.randomUUID()}.jpg`;
  await q(db.storage.from("photos").upload(path, blob, { contentType: "image/jpeg" }));
  return path;
}
const dropPhoto = (p) => p && db.storage.from("photos").remove([p]);

const bizCard = (b, pic) => h`<a class="card biz" href="#/b/${b.id}">
  ${pic[b.photo_path] ? h`<img class="tile" src="${pic[b.photo_path]}" alt="" loading="lazy">` : h`<span class="tile c-${b.category}">${icon(CATS[b.category][2])}</span>`}
  <span class="grow"><b>${b.name}</b><br><span class="mute">${CATS[b.category][lang]} · ${area(b.area_id)}</span><br>
  ${b.rating_count > 0 && h`<span class="mute">★ ${(b.rating_sum / b.rating_count).toFixed(1)} (${b.rating_count})</span> `}
  ${b.verified && h`<span class="badge">${t("verifiedB")}</span>`}${b.status !== "approved" && h`<span class="badge grey">${t(b.status)}</span>`}</span></a>`;
const eventCard = (e) => h`<a class="card" href="#/e/${e.id}"><span class="mute">${when(e.starts_at)}</span><h3>${e.title}</h3><span class="mute">${e.place}${e.going_count > 0 && h` · ${e.going_count} ${t("goingN")}`}</span></a>`;
const isTrip = (c) => c === "cabs" || c === "trucks";
const reqCard = (r) => h`<a class="card" href="#/r/${r.id}"><span class="row"><span class="badge gold">${r.trip_at ? when(r.trip_at) : t(r.needed)}</span><span class="mute">${CATS[r.category]?.[lang]} · ${area(r.area_id)} · ${when(r.created_at)}</span>${r.closed && h`<span class="badge grey">${t(r.chosen_reply ? "booked" : "closed")}</span>`}</span>${r.trip_at && h`<b>${r.trip_from} → ${r.trip_to}</b>`}<span class="body">${r.body}</span></a>`;

const POST = "*, author:" + WHO + ", business:businesses!business_id(id,name,verified)";
function postCard(p, pic, liked) {
  const biz = p.business, mine = me?.id === p.author_id, boosted = p.boosted_until && new Date(p.boosted_until) > new Date();
  return h`<article class="card" data-post="${p.id}">
    <div class="row between"><span class="grow"><a href="${biz ? `#/b/${biz.id}` : `#/u/${p.author_id}`}"><b>${biz ? biz.name : p.author?.name}</b></a> ${biz ? biz.verified && h`<span class="badge">${t("verifiedB")}</span>` : okR(p.author, p.region_id)}<br><span class="mute">${when(p.created_at)}</span></span>
    ${boosted && h`<span class="badge gold">${t("boosted")}</span>`}${p.hidden && h`<span class="badge grey">${t("hiddenL")}</span>`}</div>
    ${p.body && h`<p class="body">${p.body}</p>`}${pic[p.photo_path] && h`<img class="photo" src="${pic[p.photo_path]}" alt="" loading="lazy">`}
    <div class="row"><button type="button" class="btn alt sm" data-act="like" data-id="${p.id}" aria-pressed="${liked.has(p.id)}"><span>${liked.has(p.id) ? "♥" : "♡"}</span> ${t("like")} <span>${p.like_count}</span></button>
    <a class="btn alt sm" href="#/p/${p.id}">${t("comments")} ${p.comment_count}</a>
    ${mine ? act(t("del"), "del", { table: "posts", id: p.id, photo: p.photo_path ?? "", sure: 1 }, "link red") : canAsk("post", p.id)}
    ${me?.is_admin && [adminBtn(t(p.hidden ? "unhide" : "hide"), "post", p.id, "hide"), biz && adminBtn(t("boost"), "post", p.id, "boost", 1)]}</div></article>`;
}
async function postList(rows) {
  const pic = await photos(rows);
  const liked = new Set(me && rows.length ? (await q(db.from("post_likes").select("post_id").in("post_id", rows.map((r) => r.id)))).map((x) => x.post_id) : []);
  return rows.map((p) => postCard(p, pic, liked));
}
// One page of a city's posts, newest first. The main feed is the city's residents and businesses;
// visitors' posts have a tab of their own. Paid posts lead the first page.
const PAGE = 20;
async function feed(tab = "", before) {
  const posts = () => db.from("posts").select(POST).eq("region_id", region.id).eq("hidden", false);
  let x = posts().order("created_at", { ascending: false }).limit(PAGE);
  if (tab === "following") x = x.in("author_id", (await q(db.from("follows").select("followee_id").eq("follower_id", me.id).eq("accepted", true))).map((f) => f.followee_id));
  else x = x.eq("by_visitor", tab === "visitors");
  if (before) x = x.lt("created_at", before);
  const [rows, top] = await Promise.all([q(x), tab || before ? [] : q(posts().gt("boosted_until", new Date().toISOString()).limit(3))]);
  const list = [...top, ...rows.filter((r) => !top.some((y) => y.id === r.id))];
  return h`${list.length ? await postList(list) : !before && empty(t(tab === "following" ? "noFollowPosts" : "noPosts"))}
    ${rows.length === PAGE && act(t("more"), "more", { tab, before: rows[PAGE - 1].created_at }, "btn alt")}`;
}
const upcoming = (n) => q(db.from("events").select("*").eq("region_id", region.id).eq("hidden", false)
  .gt("starts_at", new Date(Date.now() - 3 * 36e5).toISOString()).order("starts_at").limit(n));
const myBiz = () => q(db.from("businesses").select("*").eq("owner_id", me.id).order("created_at"));

// ---------- screens ----------
const S = {
  async home() {
    const [ev, posts] = await Promise.all([upcoming(6), feed()]);
    return h`<div class="cols home"><div class="stack wide"><section class="hero stack wide">${cityPick()}<h1>${t("hi")}${me && h`, ${me.name}`}!</h1><p class="mute">${t("tag")}</p>
      ${!me && h`<div class="note stack"><p>${t("visitor")}</p><div class="row"><a class="btn dark sm" href="#/join">${t("join")}</a><a class="btn alt sm" href="#/login">${t("login")}</a></div></div>`}
      <form data-form="search" class="row" role="search"><input class="grow" name="q" type="search" placeholder="${t("searchPh")}" aria-label="${t("search")}"><button class="btn">${t("search")}</button></form>
      <div class="row two"><a class="btn dark" href="#/ride/cabs">${t("bookCab")}</a><a class="btn dark" href="#/ride/trucks">${t("bookTruck")}</a></div></section>
      <section class="sheet stack wide"><h2>${t("cats")}</h2><div class="cats">${Object.entries(CATS).map(([k, c]) => h`<a href="#/search?cat=${k}"><span class="tile c-${k}">${icon(c[2])}</span>${c[lang]}</a>`)}</div></section></div>
      <div class="stack wide side"><div class="panel"><h2>${t("helpT")}</h2><p>${t("helpS")}</p><a class="btn" href="#/newrequest">${t("newReq")}</a></div>
      <div class="row between"><h2>${t("events")}</h2>${!(me && visiting()) && h`<a class="link" href="#/newevent">${t("newEvent")}</a>`}</div>
      ${ev.length ? h`<div class="strip">${ev.map(eventCard)}</div>` : h`<p class="mute">${t("noEvents")}</p>`}
      <h2>${t("emergency")}</h2><div class="nums">${["112", "108", "101", "100", "181", "1098"].map((n) => h`<a href="tel:${n}"><b>${n}</b>${t("e" + n)}</a>`)}</div>
      <a class="link" href="#/privacy">${t("privacy")}</a></div>
      <section class="stack wide"><div class="row between"><h2>${t("community")}</h2><a class="btn sm" href="#/newpost">${t("newPost")}</a></div>${posts}</section></div>`;
  },
  async search(_, p) {
    const cat = CATS[p.get("cat")] ? p.get("cat") : "", ar = p.get("area") ?? "", words = (p.get("q") ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    let x = db.from("businesses").select("*").eq("region_id", region.id).eq("status", "approved");
    if (cat) x = x.eq("category", cat);
    if (/^\d+$/.test(ar)) x = x.eq("area_id", +ar);
    // Words are matched here so that Kannada and English category and area names both work.
    const rows = (await q(x.order("verified", { ascending: false }).order("name").limit(1000))).filter((b) => {
      const a = areas.find((y) => y.id === b.area_id), hay = [b.name, b.keywords, b.about, b.address, ...CATS[b.category].slice(0, 2), a?.name_en, a?.name_kn].join(" ").toLowerCase();
      return words.every((w) => hay.includes(w));
    }).slice(0, 100);
    const pic = await photos(rows), link = (c) => "#/search?" + new URLSearchParams({ cat: c, area: ar, q: p.get("q") ?? "" });
    return h`${cityPick()}<h1>${t("search")}</h1><div class="cols left"><div class="stack wide filters"><form data-form="search" role="search"><input type="hidden" name="cat" value="${cat}">
      <div class="row"><input class="grow" name="q" type="search" value="${p.get("q")}" placeholder="${t("searchPh")}" aria-label="${t("search")}"><button class="btn">${t("search")}</button></div>
      <select name="area" data-auto aria-label="${t("area")}"><option value="">${t("allAreas")}</option>${areaOpts(+ar, region.id, true)}</select></form>
      <div class="chips"><a href="${link("")}" ${!cat && h`aria-current="true"`}>${t("all")}</a>${Object.entries(CATS).map(([k, c]) => h`<a href="${link(k)}" ${k === cat && h`aria-current="true"`}>${c[lang]}</a>`)}</div></div>
      <div class="stack wide">${rows.length ? h`<div class="grid">${rows.map((b) => bizCard(b, pic))}</div>` : empty(t("noBiz"), h`<a class="btn" href="#/newrequest">${t("newReq")}</a>`)}
      <a class="btn alt" href="#/bizform">${t("addBiz")}</a></div></div>`;
  },
  async b([id]) {
    const b = await q(db.from("businesses").select("*").eq("id", id).maybeSingle());
    if (!b) return empty(t("gone"));
    const [revs, posts] = await Promise.all([
      q(db.from("reviews").select("*, author:" + WHO).eq("business_id", id).order("created_at", { ascending: false }).limit(50)),
      q(db.from("posts").select(POST).eq("business_id", id).order("created_at", { ascending: false }).limit(10))]);
    const pic = await photos([b]), own = me && b.owner_id === me.id, mine = revs.find((r) => r.author_id === me?.id);
    const map = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(`${b.name}, ${b.address}, ${areas.find((a) => a.id === b.area_id)?.name_en ?? ""}, ${regions.find((x) => x.id === b.region_id)?.name_en}`);
    return h`${pic[b.photo_path] && h`<img class="photo" src="${pic[b.photo_path]}" alt="${b.name}">`}
      <div><h1>${b.name}</h1><p class="mute">${CATS[b.category][lang]} · ${place(b)}</p>${b.verified && h`<span class="badge">${t("verifiedB")}</span>`}</div>
      ${b.status !== "approved" && h`<p class="note"><b>${t(b.status)}.</b> ${t("pendingT")}</p>`}
      <div class="row"><a class="btn" href="tel:${b.phone}">${t("call")}</a>${b.whatsapp && h`<a class="btn alt" target="_blank" rel="noopener" href="https://wa.me/${b.phone.length === 10 ? "91" + b.phone : b.phone}">${t("whatsapp")}</a>`}
      <a class="btn alt" target="_blank" rel="noopener" href="${map}">${t("dir")}</a>${act(t("share"), "share", { title: b.name }, "btn alt")}</div>
      ${b.about && h`<p class="body">${b.about}</p>`}
      ${b.hours && h`<p><b>${t("hours")}</b><br>${b.hours}</p>`}${b.address && h`<p><b>${t("address")}</b><br>${b.address}</p>`}
      <div class="row">${(own || me?.is_admin) && h`<a class="btn alt sm" href="#/bizform/${b.id}">${t("editBiz")}</a>${act(t("del"), "del", { table: "businesses", id: b.id, sure: 1 }, "link red")}`}${!own && canAsk("business", b.id)}</div>
      ${me?.is_admin && h`<div class="card"><h3>${t("admin")}</h3><div class="row">${b.status !== "approved" && adminBtn(t("approve"), "business", b.id, "approve")}${b.status !== "rejected" && adminBtn(t("reject"), "business", b.id, "reject", 1)}${adminBtn(t(b.verified ? "unverify" : "verify"), "business", b.id, "verify")}</div>
        <form data-form="assign" data-id="${b.id}">${field(t("assign"), h`<input name="phone" inputmode="numeric" pattern="[6-9][0-9]{9}" maxlength="10" required>`)}${submit(t("assignB"))}</form></div>`}
      <h2>${t("reviews")}${b.rating_count > 0 && h` · ★ ${(b.rating_sum / b.rating_count).toFixed(1)} (${b.rating_count})`}</h2>
      ${me && !own && !mine && b.status === "approved" && h`<form class="card" data-form="review" data-id="${b.id}">${field(t("stars"), h`<select name="stars">${[5, 4, 3, 2, 1].map((n) => h`<option value="${n}">${"★".repeat(n)}</option>`)}</select>`)}${field(t("writeRev"), h`<textarea name="body" maxlength="600"></textarea>`)}${submit(t("post"))}</form>`}
      ${revs.length ? revs.map((r) => h`<div class="card"><div class="row between"><a href="#/u/${r.author_id}"><b>${r.author?.name}</b></a>${stars(r.stars)}</div>${okR(r.author, b.region_id)}${r.body && h`<p class="body">${r.body}</p>`}${r.author_id === me?.id ? act(t("del"), "delreview", { id: b.id, sure: 1 }, "link red") : canAsk("review", b.id)}</div>`) : h`<p class="mute">${t("noReviews")}</p>`}
      ${await postList(posts)}`;
  },
  async bizform([id]) {
    if (!me) return joinCard();
    const b = id ? await q(db.from("businesses").select("*").eq("id", id).maybeSingle()) : {};
    if (!b || (id && b.owner_id !== me.id && !me.is_admin)) return empty(t("gone"));
    return h`<h1>${t(id ? "editBiz" : "addBiz")}</h1>${!me.is_admin && h`<p class="note">${t("pendingT")}</p>`}
      <form data-form="biz" data-id="${id}" data-photo="${b.photo_path}">
      ${me.is_admin && !id && h`<label class="tick"><input type="checkbox" name="other" checked> ${t("forSomeone")}</label>`}
      ${field(t("bizName"), h`<input name="name" required minlength="2" maxlength="80" value="${b.name}">`)}
      ${field(t("category"), h`<select name="category" required><option value="">${t("choose")}</option>${catOpts(b.category)}</select>`)}
      ${field(t("keywords"), h`<input name="keywords" maxlength="120" placeholder="${t("keywordsPh")}" value="${b.keywords}">`)}
      ${field(t("phoneB"), h`<input name="phone" type="tel" inputmode="numeric" required pattern="[0-9]{3,12}" maxlength="12" value="${b.phone}">`, t("phoneBH"))}
      <label class="tick"><input type="checkbox" name="whatsapp" ${b.whatsapp && h`checked`}> ${t("waOn")}</label>
      ${field(t("area"), h`<select name="area_id" required><option value="">${t("choose")}</option>${allAreaOpts(b.area_id, true)}</select>`)}
      ${field(t("address"), h`<input name="address" maxlength="200" value="${b.address}">`)}
      ${field(t("hours"), h`<input name="hours" maxlength="80" placeholder="${t("hoursPh")}" value="${b.hours}">`)}
      ${field(t("about"), h`<textarea name="about" maxlength="600">${b.about}</textarea>`)}
      ${field(t("photo"), h`<input name="photo" type="file" accept="image/*">`)}${submit(t("save"))}</form>`;
  },
  async community(_, p) {
    const fol = p.get("tab") === "following" && me;
    const tabs = h`<div class="chips">${[["", "residents"], ["visitors", "visitors"], ["following", "following"], ["people", "people"]].filter(([k]) => me || !k || k === "visitors").map(([k, l]) => h`<a href="#/community${k && "?tab=" + k}" ${(p.get("tab") ?? "") === k && h`aria-current="true"`}>${t(l)}</a>`)}</div>`;
    if (p.get("tab") === "people" && me) {
      const find = (p.get("q") ?? "").replace(/[%_\\]/g, "");
      const who = await q(db.from("profiles").select("*").or(`region_id.eq.${region.id},hometown_region_id.eq.${region.id}`).neq("id", me.id).ilike("name", `%${find}%`).order("created_at", { ascending: false }).limit(50));
      return h`${cityPick()}<h1>${t("community")}</h1>${tabs}<form data-form="people" class="row" role="search"><input class="grow" name="q" type="search" value="${find}" placeholder="${t("name1")}" aria-label="${t("name1")}"><button class="btn">${t("search")}</button></form>
        ${who.length ? h`<div class="grid">${who.map((u) => h`<a class="card" href="#/u/${u.id}"><b>${u.name}</b><span class="mute">${homes(u)}</span></a>`)}</div>` : empty(t("noPeople"))}`;
    }
    const [ev, posts] = await Promise.all([upcoming(10), feed(fol ? "following" : p.get("tab") === "visitors" ? "visitors" : "")]);
    return h`${cityPick()}<div class="row between"><h1>${t("community")}</h1><a class="btn sm" href="#/newpost">${t("newPost")}</a></div>
      <div class="cols"><div class="stack wide aside"><div class="row between"><h2>${t("events")}</h2>${!(me && visiting()) && h`<a class="link" href="#/newevent">${t("newEvent")}</a>`}</div>
      ${ev.length ? h`<div class="strip">${ev.map(eventCard)}</div>` : h`<p class="mute">${t("noEvents")}</p>`}</div>
      <div class="stack wide">${tabs}
      ${posts}</div></div>`;
  },
  async p([id]) {
    const p = await q(db.from("posts").select(POST).eq("id", id).maybeSingle());
    if (!p) return empty(t("gone"));
    const cs = await q(db.from("comments").select("*, author:" + WHO).eq("post_id", id).order("created_at").limit(200));
    return h`${await postList([p])}<h2>${t("comments")}</h2>
      ${cs.map((c) => h`<div class="card"><div><a href="#/u/${c.author_id}"><b>${c.author?.name}</b></a> ${okR(c.author, p.region_id)} <span class="mute">${when(c.created_at)}</span> ${c.hidden && h`<span class="badge grey">${t("hiddenL")}</span>`}</div><p class="body">${c.body}</p>
        <div class="row">${c.author_id === me?.id ? act(t("del"), "del", { table: "comments", id: c.id, sure: 1, stay: 1 }, "link red") : canAsk("comment", c.id)}${me?.is_admin && adminBtn(t(c.hidden ? "unhide" : "hide"), "comment", c.id, "hide")}</div></div>`)}
      ${me ? h`<form data-form="comment" data-id="${id}">${field(t("addComment"), h`<textarea name="body" required maxlength="400"></textarea>`)}${submit(t("send"))}</form>` : joinCard()}`;
  },
  async newpost() {
    if (!me) return joinCard();
    const bs = (await myBiz()).filter((b) => b.status === "approved" && b.region_id === region.id);
    return h`<h1>${t("newPost")} · ${loc(region)}</h1><form data-form="post">
      ${bs.length > 0 && field(t("as"), h`<select name="business_id"><option value="">${me.name}</option>${bs.map((b) => h`<option value="${b.id}">${b.name}</option>`)}</select>`, t("audBiz"))}
      ${visiting() && h`<p class="note"><span class="badge grey">${t("visitorL")}</span> ${t("visitPost")}</p>`}<p class="note">${t(me.is_private ? "audPriv" : "audPub")}</p>
      ${field(t("text"), h`<textarea name="body" maxlength="1000"></textarea>`)}${field(t("photo"), h`<input name="photo" type="file" accept="image/*">`)}${submit(t("post"))}</form>`;
  },
  async newevent() {
    if (!me) return joinCard();
    if (visiting() && !me.is_admin) return visitorStop();
    return h`<h1>${t("newEvent")} · ${loc(region)}</h1><p class="note">${t("evPublic")}</p><form data-form="event">
      ${field(t("evName"), h`<input name="title" required minlength="3" maxlength="100">`)}${field(t("evWhen"), h`<input name="starts_at" type="datetime-local" required>`)}
      ${field(t("evPlace"), h`<input name="place" required minlength="2" maxlength="120">`)}${field(t("about"), h`<textarea name="about" maxlength="1000"></textarea>`)}${submit(t("newEvent"))}</form>`;
  },
  async e([id]) {
    const e = await q(db.from("events").select("*, author:" + WHO).eq("id", id).maybeSingle());
    if (!e) return empty(t("gone"));
    const going = me && (await q(db.from("event_rsvps").select("event_id").eq("event_id", id).eq("author_id", me.id))).length > 0;
    return h`<h1>${e.title}</h1>${e.hidden && h`<span class="badge grey">${t("hiddenL")}</span>`}<p><b>${when(e.starts_at, { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })}</b><br>${e.place}</p>
      <p>${t("by")} <a href="#/u/${e.author_id}">${e.author?.name}</a> ${okR(e.author, e.region_id)}</p>${e.about && h`<p class="body">${e.about}</p>`}<p>${e.going_count} ${t("goingN")}</p>
      <div class="row">${act(t(going ? "goingY" : "going"), "going", { id, on: going ? 1 : "" }, "btn")}${act(t("share"), "share", { title: e.title }, "btn alt")}</div>
      <div class="row">${e.author_id === me?.id ? act(t("del"), "del", { table: "events", id, sure: 1 }, "link red") : canAsk("event", id)}${me?.is_admin && adminBtn(t(e.hidden ? "unhide" : "hide"), "event", id, "hide")}</div>`;
  },
  async requests(_, p) {
    if (!me) return h`<h1>${t("requests")}</h1><p>${t("helpS")}</p>${joinCard()}`;
    const mine = p.get("tab") === "mine";
    let x = db.from("requests").select("*").eq("hidden", false).order("created_at", { ascending: false }).limit(50);
    // "Mine" also holds requests I answered, so a business sees when it is chosen.
    const answered = mine ? (await q(db.from("replies").select("request_id").eq("author_id", me.id).order("created_at", { ascending: false }).limit(50))).map((y) => y.request_id) : [];
    x = mine ? x.or(`author_id.eq.${me.id}${answered.length ? `,id.in.(${answered})` : ""}`) : x.eq("region_id", region.id).eq("closed", false).gt("created_at", new Date(Date.now() - 14 * 864e5).toISOString());
    const rows = await q(x);
    return h`${cityPick()}<div class="row between"><h1>${t("requests")}</h1><a class="btn sm" href="#/newrequest">${t("newReq")}</a></div>
      <div class="chips"><a href="#/requests" ${!mine && h`aria-current="true"`}>${t("open")}</a><a href="#/requests?tab=mine" ${mine && h`aria-current="true"`}>${t("mine")}</a></div>
      ${rows.length ? h`<div class="grid">${rows.map(reqCard)}</div>` : empty(t("noReq"))}`;
  },
  async newrequest() {
    if (!me) return joinCard();
    return h`<h1>${t("newReq")}</h1><p class="note">${t("reqIntro")}</p><form data-form="request">
      ${field(t("reqText"), h`<textarea name="body" required minlength="5" maxlength="500" placeholder="${t("reqPh")}"></textarea>`)}
      ${field(t("category"), h`<select name="category" required><option value="">${t("choose")}</option>${catOpts("", true)}</select>`)}
      ${field(t("area"), h`<select name="area_id" required><option value="">${t("choose")}</option>${allAreaOpts(region.id === me.region_id && me.area_id)}</select>`)}
      <fieldset><legend>${t("when")}</legend><div class="opts">${["today", "tomorrow", "week"].map((w, i) => h`<label><input type="radio" name="needed" value="${w}" ${!i && h`checked`}><span>${t(w)}</span></label>`)}</div></fieldset>${submit(t("send"))}</form>`;
  },
  async ride([cat]) {
    if (!isTrip(cat)) return empty(t("gone"));
    if (!me) return h`<h1>${t(cat === "cabs" ? "bookCab" : "bookTruck")}</h1><p>${t("rideNote")}</p>${joinCard()}`;
    const from = lives(me, region.id) && (me.region_id === region.id ? me.area_id : me.hometown_area_id);
    return h`${cityPick()}<h1>${t(cat === "cabs" ? "bookCab" : "bookTruck")}</h1><p class="note">${t("rideNote")}</p><a class="link" href="#/search?cat=${cat}">${t("callDriver")}</a>
      <form data-form="ride" data-cat="${cat}">${field(t("pickArea"), h`<select name="area_id" required><option value="">${t("choose")}</option>${areaOpts(from, region.id)}</select>`)}
      ${field(t("tripFrom"), h`<input name="trip_from" required minlength="2" maxlength="120">`)}${field(t("tripTo"), h`<input name="trip_to" required minlength="2" maxlength="120">`)}
      ${field(t("evWhen"), h`<input name="trip_at" type="datetime-local" required>`)}
      ${field(t(cat === "cabs" ? "tripCab" : "tripTruck"), h`<textarea name="body" required minlength="5" maxlength="500"></textarea>`)}${submit(t("sendDrivers"))}</form>`;
  },
  async r([id]) {
    if (!me) return joinCard();
    const r = await q(db.from("requests").select("*, author:" + WHO).eq("id", id).maybeSingle());
    if (!r) return empty(t("gone"));
    const own = r.author_id === me.id;
    const [reps, bs] = await Promise.all([q(db.from("replies").select("*, business:businesses!business_id(*)").eq("request_id", id).order("created_at")), own ? [] : myBiz()]);
    const ok = bs.filter((b) => b.status === "approved" && (!r.trip_at || b.category === r.category)), mineR = reps.length > 0;
    return h`<h1>${t("requests")}</h1>${reqCard(r)}<p><a href="#/u/${r.author_id}">${r.author?.name}</a> ${okR(r.author, r.region_id)}</p>
      <div class="row">${own ? [!r.closed && act(t("close"), "close", { id }), act(t("del"), "del", { table: "requests", id, sure: 1 }, "link red")] : canAsk("request", id)}${me.is_admin && adminBtn(t(r.hidden ? "unhide" : "hide"), "request", id, "hide")}</div>
      ${(own || mineR) && h`<h2>${t("replies")}</h2>`}
      ${reps.map((x) => h`<div class="card"><a href="#/b/${x.business_id}"><b>${x.business?.name}</b></a><p class="body">${x.body}</p>${own && x.business && h`<div class="row"><a class="btn sm" href="tel:${x.business.phone}">${t("call")}</a>${!r.closed && act(t("chooseB"), "choose", { id, reply: x.id, sure: 1 })}</div>`}${r.chosen_reply === x.id && h`<span class="badge">${t(own ? "chosen" : "chosenYou")}</span>`}</div>`)}
      ${own && !mineR && h`<p class="mute">${t("noReplies")}</p>`}
      ${!own && !r.closed && (ok.length ? h`<form data-form="reply" data-id="${id}"><p class="note">${t("replyH")}</p>${field(t("replyAs"), h`<select name="business_id">${ok.map((b) => h`<option value="${b.id}">${b.name}</option>`)}</select>`)}${field(t("reply"), h`<textarea name="body" required minlength="2" maxlength="400"></textarea>`)}${submit(t("send"))}</form>` : h`<div class="note stack"><p>${t("onlyBiz")}</p><a class="btn alt sm" href="#/bizform">${t("addBiz")}</a></div>`)}`;
  },
  async u([id]) {
    const u = await q(db.from("profiles").select("*").eq("id", id).maybeSingle());
    if (!u) return empty(t("gone"));
    const self = me?.id === id;
    const f = me && !self ? await q(db.from("follows").select("accepted").eq("follower_id", me.id).eq("followee_id", id).maybeSingle()) : null;
    const [posts, bs] = await Promise.all([q(db.from("posts").select(POST).eq("author_id", id).is("business_id", null).eq("hidden", false).order("created_at", { ascending: false }).limit(30)),
      q(db.from("businesses").select("*").eq("owner_id", id).eq("status", "approved"))]);
    const locked = u.is_private && !self && !f?.accepted;
    return h`<div><h1>${u.name}</h1><p class="mute">${homes(u)} · ${t(u.is_private ? "priv" : "pub")}</p>${okR(u, lives(u, region.id) ? region.id : "")}</div>${u.bio && h`<p class="body">${u.bio}</p>`}
      ${!self && h`<div class="row">${act(t(!f ? "follow" : f.accepted ? "unfollow" : "requested"), "follow", { id, on: f ? 1 : "" }, f ? "btn alt" : "btn")}${canAsk("profile", id)}</div>`}
      ${me?.is_admin && !u.is_admin && h`<div class="row">${adminBtn(t(u.verified ? "unverify" : "verify"), "profile", id, "verify")}${adminBtn(t(u.suspended ? "unsuspend" : "suspend"), "profile", id, "suspend", 1)}</div>`}
      ${bs.map((b) => bizCard(b, {}))}${locked && !posts.length ? empty(t("locked")) : posts.length ? await postList(posts) : h`<p class="mute">${t("noPosts")}</p>`}`;
  },
  async profile() {
    if (!me) return h`<h1>${t("profile")}</h1>${joinCard()}`;
    const [bs, fs] = await Promise.all([myBiz(), q(db.from("follows").select("accepted, who:profiles!follower_id(id,name,verified)").eq("followee_id", me.id).order("created_at"))]);
    const person = (f, b) => f.who && h`<div class="card"><a href="#/u/${f.who.id}"><b>${f.who.name}</b></a><div class="row">${b && act(t("accept"), "accept", { id: f.who.id }, "btn sm")}${act(t("remove"), "unfollower", { id: f.who.id }, "link red")}</div></div>`;
    const wait = fs.filter((f) => !f.accepted), have = fs.filter((f) => f.accepted);
    return h`<div class="row between"><div><h1>${me.name}</h1><p class="mute">${homes(me)} · ${t(me.is_private ? "priv" : "pub")}</p>${okR(me, me.region_id)}</div><a class="btn alt sm" href="#/u/${me.id}">${t("viewProfile")}</a></div>
      ${me.suspended && h`<p class="note">${t("suspended")}</p>`}${me.is_admin && h`<a class="btn dark" href="#/admin">${t("admin")}</a>`}
      ${wait.length > 0 && h`<h2>${t("followReq")}</h2>${wait.map((f) => person(f, 1))}`}
      <h2>${t("myBiz")}</h2>${bs.map((b) => bizCard(b, {}))}<a class="btn alt" href="#/bizform">${t("addBiz")}</a>
      <h2>${t("settings")}</h2><form data-form="me">${field(t("name"), h`<input name="name" required minlength="2" maxlength="60" value="${me.name}">`)}
      ${field(t("area"), h`<select name="area_id">${areaOpts(me.area_id, me.region_id)}</select>`)}${field(t("bio"), h`<textarea name="bio" maxlength="200">${me.bio}</textarea>`)}${privacyPick(me.is_private)}${submit(t("save"))}</form>
      <h2>${t("myCities")}</h2><p>${homes(me)}</p>
      ${me.hometown_region_id ? act(t("noHome"), "nohome", { sure: 1 }, "link red") : h`<details><summary><b>${t("addHome")}</b></summary><form data-form="city2"><fieldset><legend>${t("cityIs")}</legend><div class="opts">
        <label><input type="radio" name="living" value="" checked><span>${t("isHome")}</span></label><label><input type="radio" name="living" value="1"><span>${t("isLiving")}</span></label></div></fieldset>${pin2()}${submit(t("save"))}</form></details>`}
      ${have.length > 0 && h`<details><summary><b>${t("followers")} (${have.length})</b></summary><div class="stack">${have.map((f) => person(f))}</div></details>`}
      <details><summary><b>${t("changePass")}</b></summary><form data-form="pass">${field(t("newPass"), h`<input name="password" type="password" autocomplete="new-password" required minlength="8" maxlength="72">`, t("passwordH"))}${submit(t("save"))}</form></details>
      <a class="link" href="#/privacy">${t("privacy")}</a>${helpLink()}${act(t("logout"), "logout", {}, "btn alt")}
      <details><summary class="err">${t("delAcc")}</summary><form data-form="delacc"><p class="note">${t("delWarn")}</p>${field(t("password"), h`<input name="password" type="password" autocomplete="current-password" required>`)}<p class="err" role="alert"></p><button class="btn alt red">${t("delAcc")}</button></form></details>`;
  },
  async join() {
    if (me) return S.profile();
    return h`<h1>${t("joinT")}</h1><p class="mute">${t("tag")}</p><a class="link" href="#/login">${t("have")}</a><form data-form="join">
      ${field(t("name"), h`<input name="name" autocomplete="name" required minlength="2" maxlength="60">`)}
      ${field(t("mobile"), h`<input name="phone" type="tel" inputmode="numeric" autocomplete="tel-national" required pattern="[6-9][0-9]{9}" maxlength="10">`, t("mobileH"))}
      ${field(t("password"), h`<input name="password" type="password" autocomplete="new-password" required minlength="8" maxlength="72">`, t("passwordH"))}
      ${field(t("pin"), h`<input name="pin" inputmode="numeric" autocomplete="postal-code" required pattern="[0-9]{6}" maxlength="6">`)}
      <div id="outside" class="note stack" hidden><p>${t("outside")} ${cities().map(loc).join(", ")}</p>${act(t("waitB"), "waitlist")}</div>
      ${field(t("area"), h`<select name="area_id" required disabled><option value="">${t("pinFirst")}</option></select>`)}
      <details><summary><b>${t("joinHome")}</b></summary><p class="mute">${t("joinHomeH")}</p>${pin2(false)}</details>${privacyPick(true)}
      <label class="tick"><input type="checkbox" name="consent" required><span>${t("consent")} <a href="#/privacy" target="_blank">${t("privacy")}</a></span></label>${submit(t("create"))}</form>`;
  },
  async login() {
    if (me) return S.profile();
    return h`<h1>${t("login")}</h1><form data-form="login">${field(t("mobile"), h`<input name="phone" type="tel" inputmode="numeric" autocomplete="username" required pattern="[6-9][0-9]{9}" maxlength="10">`)}
      ${field(t("password"), h`<input name="password" type="password" autocomplete="current-password" required>`)}${submit(t("login"))}</form>
      <p class="mute">${t("forgot")}</p>${helpLink()}<a class="btn alt" href="#/join">${t("join")}</a>`;
  },
  async privacy() { return h`<h1>${t("privacy")}</h1>${PRIVACY[lang].map(([a, b]) => h`<div><h2>${a}</h2><p>${b}</p></div>`)}${helpLink()}`; },
  async report([kind, id]) {
    if (!me) return joinCard();
    return h`<h1>${t("report")}</h1><form data-form="report" data-kind="${kind}" data-id="${id}">${field(t("reportWhy"), h`<textarea name="reason" required minlength="2" maxlength="300"></textarea>`)}${submit(t("send"))}</form>`;
  },
  async admin(_, p) {
    if (!me?.is_admin) return empty(t("gone"));
    const find = (p.get("q") ?? "").toLowerCase();
    const [pend, reps, mem, wait] = await Promise.all([q(db.from("businesses").select("*").eq("status", "pending").order("created_at")),
      q(db.from("reports").select("*").eq("done", false).order("created_at")),
      q(db.from("member_contacts").select("phone, pin, who:profiles!id(*)").order("consented_at", { ascending: false }).limit(1000)),
      q(db.from("waitlist").select("*").order("created_at", { ascending: false }).limit(1000))]);
    // A comment has no page of its own, so its report links to the post it is on.
    const ids = reps.filter((r) => r.kind === "comment").map((r) => r.target_id);
    const cs = ids.length ? await q(db.from("comments").select("id, post_id").in("id", ids)) : [];
    const open = (r) => ({ post: "p", event: "e", business: "b", request: "r", profile: "u", review: "b" })[r.kind] ? `#/${{ post: "p", event: "e", business: "b", request: "r", profile: "u", review: "b" }[r.kind]}/${r.target_id}` : `#/p/${cs.find((c) => c.id === r.target_id)?.post_id}`;
    const shown = mem.filter((m) => !find || m.phone.includes(find) || m.who.name.toLowerCase().includes(find));
    return h`<h1>${t("admin")}</h1><a class="btn" href="#/bizform">${t("addBiz")}</a>
      <h2>${t("adPending")} (${pend.length})</h2>${pend.length ? pend.map((b) => bizCard(b, {})) : h`<p class="mute">${t("nothing")}</p>`}
      <h2>${t("adReports")} (${reps.length})</h2>${reps.length ? reps.map((r) => h`<div class="card"><span class="mute">${r.kind} · ${when(r.created_at)}</span><p class="body">${r.reason}</p><div class="row"><a class="btn alt sm" href="${open(r)}">${t("openIt")}</a>${adminBtn(t("done"), "report", r.id, "done")}</div></div>`) : h`<p class="mute">${t("nothing")}</p>`}
      <h2>${t("adMembers")} (${mem.length})</h2><form data-form="findmember" class="row"><input class="grow" name="q" type="search" value="${find}" aria-label="${t("findMember")}" placeholder="${t("findMember")}"><button class="btn">${t("search")}</button></form>
      ${shown.slice(0, 50).map((m) => h`<div class="card"><div><a href="#/u/${m.who.id}"><b>${m.who.name}</b></a> ${okR(m.who, m.who.region_id)}<br><span class="mute">${m.phone} · ${m.pin} · ${place(m.who)}</span></div>
        <div class="row"><a class="btn alt sm" href="tel:${m.phone}">${t("call")}</a>${adminBtn(t(m.who.verified ? "unverify" : "verify"), "profile", m.who.id, "verify")}${!m.who.is_admin && act(t("resetPw"), "resetpw", { id: m.who.id, sure: 1 })}</div><p class="body" data-out></p></div>`)}
      <h2>${t("adWait")} (${wait.length})</h2>${wait.slice(0, 50).map((w) => h`<p>${w.phone} · ${w.pin}</p>`)}`;
  },
};
const privacyPick = (v) => h`<fieldset><legend>${t("whoSees")}</legend><div class="opts">
  <label><input type="radio" name="is_private" value="1" ${v && h`checked`}><span><b>${t("priv")}</b>${t("privH")}</span></label>
  <label><input type="radio" name="is_private" value="" ${!v && h`checked`}><span><b>${t("pub")}</b>${t("pubH")}</span></label></div></fieldset>`;
const pin2 = (need = true) => h`${field(t("pin2"), h`<input name="pin2" inputmode="numeric" ${need && h`required`} pattern="[0-9]{6}" maxlength="6">`)}${field(t("area"), h`<select name="area2" required disabled><option value="">${t("pinFirst")}</option></select>`)}`;
const helpLink = () => SUPPORT_WHATSAPP && h`<a class="btn alt" target="_blank" rel="noopener" href="https://wa.me/${SUPPORT_WHATSAPP}">${t("help")}</a>`;

// ---------- routing ----------
const TAB = { search: "search", b: "search", bizform: "search", community: "community", p: "community", newpost: "community", newevent: "community", e: "community", u: "community", requests: "requests", r: "requests", newrequest: "requests", ride: "home", profile: "profile", join: "profile", login: "profile", admin: "profile" };
// The app carries the name of the city being viewed.
function brand(r) {
  const name = lang ? r.brand_kn : r.brand_en;
  $("#brand").textContent = name; document.title = `${name} ${t("connect")}`;
}
// Older posts load by themselves as the reader nears the end; the button stays for keyboards and retries.
const nearEnd = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { nearEnd.unobserve(e.target); e.target.click(); } }), { rootMargin: "600px" });
function watchMore() { nearEnd.disconnect(); const b = $("[data-act=more]"); if (b) nearEnd.observe(b); }
// Opening a post, profile, business or event from a feed keeps the feed, so going back returns to the same place.
let shown = null, kept = null;
const FEEDS = ["home", "community"], INSIDE = ["p", "u", "b", "e"];
let turn = 0;
async function render(keep) {
  const mine = ++turn, [path, qs] = location.hash.replace(/^#\/?/, "").split("?"), [name, ...args] = path.split("/");
  const key = Object.hasOwn(S, name) ? name : "home", root = NAV.some((n) => n[0] === key);
  document.documentElement.lang = lang ? "kn" : "en";
  $("#top").innerHTML = h`${!root && h`<a class="back" href="#/${TAB[key] ?? "home"}" data-act="back" aria-label="${t("back")}">←</a>`}<a class="brand" href="#/home"><img src="icon.svg" width="36" height="36" alt=""><span><b id="brand"></b><small>${t("connect")}</small></span></a><button type="button" data-act="lang" lang="${lang ? "en" : "kn"}">${t("other")}</button>`;
  $("#nav").innerHTML = h`${NAV.map(([n, d]) => h`<a href="#/${n}" ${(TAB[key] ?? key) === n && h`aria-current="page"`}>${icon(d)}${t(n)}</a>`)}`;
  if (region) brand(region);
  if (!keep) {
    if (shown !== null && INSIDE.includes(key)) kept = { hash: shown, nodes: [...$("#main").childNodes], y: scrollY };
    else if (!INSIDE.includes(key) && kept?.hash !== location.hash) kept = null;
  }
  shown = null;
  $("#main").dataset.screen = key;
  if (!keep && kept && !INSIDE.includes(key)) {
    $("#main").replaceChildren(...kept.nodes); scrollTo(0, kept.y); shown = kept.hash; kept = null;
    return watchMore();
  }
  if (!keep) $("#main").innerHTML = '<div class="wait"></div><div class="wait"></div>';
  let out;
  try {
    if (!region) await start();
    out = await S[key](args, new URLSearchParams(qs));
  } catch (e) { out = h`<div class="empty" role="alert"><p>${say(e)}</p>${act(t("retry"), "retry")}</div>`; }
  if (mine !== turn) return;
  if (region) brand(region);
  $("#main").innerHTML = out; watchMore();
  if (FEEDS.includes(key)) shown = location.hash;
  if (!keep) { scrollTo(0, 0); $("#main").focus({ preventScroll: true }); }
}
const go = (to) => (location.hash === to ? render() : (location.hash = to));

async function loadMe() {
  const { data: { session } } = await db.auth.getSession();
  me = session ? await q(db.from("profiles").select("*").eq("id", session.user.id).maybeSingle()) : null;
  if (session && !me) await db.auth.signOut({ scope: "local" });
}
async function start() {
  const rs = await q(db.from("regions").select("*").order("sort"));
  await loadMe();
  regions = rs;
  areas = await q(db.from("areas").select("*").order("sort"));
  // Members start in their own city. Two-city members start in the one they last looked at.
  // Visitors start in the city of the link they opened, or the one they last chose.
  const want = me ? [me.hometown_region_id && lives(me, localStorage.city) && localStorage.city, me.region_id] : [document.documentElement.dataset.city, localStorage.city];
  region = want.map((id) => rs.find((x) => x.id === id && (x.live || id === me?.region_id))).find(Boolean) ?? rs.find((x) => x.live);
}

// ---------- actions ----------
const signIn = async (phone, password) => {
  const { error } = await db.auth.signInWithPassword({ email: `${phone}@members.nammatumakuru.invalid`, password });
  if (error) throw new Error(error.code === "invalid_credentials" ? "bad_login" : error.message);
  region = null;
};
const A = {
  async city(d) {
    region = regions.find((r) => r.id === d.id);
    if (!me || me.hometown_region_id) localStorage.city = region.id;
    // Filters and pages belong to the old city, so start the screen again without them.
    const path = location.hash.split("?")[0]; location.hash === path ? await render(true) : (location.hash = path);
  },
  async nohome() { await q(db.rpc("remove_hometown")); await loadMe(); region = regions.find((r) => r.id === me.region_id); toast(t("saved")); await render(true); },
  async choose(d) { await q(db.from("requests").update({ chosen_reply: d.reply, closed: true }).eq("id", d.id)); toast(t("chosenT")); await render(true); },
  async lang() { lang = lang ? 0 : 1; localStorage.lang = lang ? "kn" : "en"; await render(true); },
  async back() { history.length > 1 ? history.back() : go("#/home"); },
  async retry() { await render(); },
  async logout() { await db.auth.signOut({ scope: "local" }); region = null; me = null; go("#/home"); },
  async more(d, b) {
    const out = document.createElement("template");
    out.innerHTML = await feed(d.tab, d.before);
    if (!b.isConnected) return; // The page changed while the posts were loading.
    // A paid post shown at the top comes round again at its own date.
    out.content.querySelectorAll("[data-post]").forEach((c) => $(`[data-post="${c.dataset.post}"]`) && c.remove());
    b.replaceWith(out.content); watchMore();
  },
  async like(d, b) {
    if (!me) return toast(t("needJoin"));
    const on = b.getAttribute("aria-pressed") === "true", [mark, n] = b.querySelectorAll("span");
    await q(on ? db.from("post_likes").delete().eq("post_id", d.id).eq("author_id", me.id) : db.from("post_likes").insert({ post_id: d.id }));
    b.setAttribute("aria-pressed", !on); mark.textContent = on ? "♡" : "♥"; n.textContent = +n.textContent + (on ? -1 : 1);
  },
  async del(d) {
    await q(db.from(d.table).delete().eq("id", d.id)); await dropPhoto(d.photo); toast(t("saved"));
    // Leave a page whose subject was just deleted; otherwise refresh the list in place.
    d.stay || !location.hash.includes(d.id) ? await render(true) : go({ posts: "#/community", events: "#/community", requests: "#/requests" }[d.table] ?? "#/profile");
  },
  async delreview(d) { await q(db.from("reviews").delete().eq("business_id", d.id).eq("author_id", me.id)); await render(true); },
  async share(d) {
    if (navigator.share) return navigator.share({ title: d.title, url: location.href }).catch(() => {});
    await navigator.clipboard.writeText(location.href); toast(t("copied"));
  },
  async going(d) {
    if (!me) return toast(t("needJoin"));
    await q(d.on ? db.from("event_rsvps").delete().eq("event_id", d.id).eq("author_id", me.id) : db.from("event_rsvps").insert({ event_id: d.id })); await render(true);
  },
  async follow(d) {
    if (!me) return toast(t("needJoin"));
    await q(d.on ? db.from("follows").delete().eq("follower_id", me.id).eq("followee_id", d.id) : db.from("follows").insert({ followee_id: d.id })); await render(true);
  },
  async accept(d) { await q(db.from("follows").update({ accepted: true }).eq("follower_id", d.id).eq("followee_id", me.id)); await render(true); },
  async unfollower(d) { await q(db.from("follows").delete().eq("follower_id", d.id).eq("followee_id", me.id)); await render(true); },
  async close(d) { await q(db.from("requests").update({ closed: true }).eq("id", d.id)); await render(true); },
  async admin(d) { await q(db.rpc("admin_act", { kind: d.kind, target: d.id, act: d.do })); toast(t("saved")); await render(true); },
  async resetpw(d, b) { const { password } = await account({ action: "reset_password", member: d.id }); b.closest(".card").querySelector("[data-out]").textContent = `${t("newPwIs")} ${password}`; },
  async waitlist(_, b) {
    const f = b.closest("form"), phone = f.phone;
    if (!phone.reportValidity()) return;
    await account({ action: "waitlist", phone: phone.value, pin: f.pin.value }); $("#outside").textContent = t("waitOk");
  },
};
const F = {
  async search(v) { go("#/search?" + new URLSearchParams(v)); },
  async findmember(v) { go("#/admin?" + new URLSearchParams(v)); },
  async login(v) { await signIn(v.phone, v.password); go("#/home"); },
  async join(v) {
    const { pin2, area2, ...one } = v;
    await account({ action: "signup", ...one, area_id: +v.area_id, is_private: !!v.is_private, consent: v.consent === "on" });
    await signIn(v.phone, v.password);
    if (pin2 && area2) await q(db.rpc("add_city", { p_pin: pin2, p_area: +area2, living: false }));
    toast(t("welcome")); go("#/home");
  },
  async me(v) { await q(db.from("profiles").update({ name: v.name, bio: v.bio, area_id: +v.area_id, is_private: !!v.is_private }).eq("id", me.id)); await loadMe(); toast(t("saved")); await render(true); },
  async city2(v) { await q(db.rpc("add_city", { p_pin: v.pin2, p_area: +v.area2, living: !!v.living })); await loadMe(); toast(t("saved")); await render(true); },
  async people(v) { go("#/community?" + new URLSearchParams({ tab: "people", ...v })); },
  async ride(v, d) {
    const r = await q(db.from("requests").insert({ category: d.cat, area_id: +v.area_id, trip_from: v.trip_from, trip_to: v.trip_to, trip_at: v.trip_at + ":00+05:30", body: v.body }).select("id").single());
    toast(t("posted")); go(`#/r/${r.id}`);
  },
  async pass(v) { await q(db.auth.updateUser({ password: v.password })); toast(t("saved")); await render(true); },
  async delacc(v) { await account({ action: "delete", password: v.password }); await db.auth.signOut({ scope: "local" }); region = null; me = null; toast(t("deleted")); go("#/home"); },
  async biz(v, d) {
    const row = { name: v.name, category: v.category, keywords: v.keywords, phone: v.phone, whatsapp: v.whatsapp === "on", area_id: +v.area_id, address: v.address, hours: v.hours, about: v.about };
    if (v.photo?.size) row.photo_path = await upload(v.photo);
    if (!d.id) row.owner_id = v.other ? null : me.id;
    const b = await q((d.id ? db.from("businesses").update(row).eq("id", d.id) : db.from("businesses").insert(row)).select("id").single());
    if (row.photo_path) await dropPhoto(d.photo);
    toast(t("saved")); go(`#/b/${b.id}`);
  },
  async review(v, d) { await q(db.from("reviews").insert({ business_id: d.id, stars: +v.stars, body: v.body })); toast(t("posted")); await render(true); },
  async assign(v, d) { await q(db.rpc("admin_act", { kind: "business", target: d.id, act: "assign", arg: v.phone })); toast(t("saved")); await render(true); },
  async post(v) {
    if (!v.body.trim() && !v.photo?.size) throw new Error("emptyPost");
    const photo_path = v.photo?.size ? await upload(v.photo) : null;
    try { await q(db.from("posts").insert({ body: v.body, business_id: v.business_id || null, region_id: region.id, photo_path })); } catch (e) { await dropPhoto(photo_path); throw e; }
    toast(t("posted")); go("#/community" + (visiting() && !v.business_id ? "?tab=visitors" : ""));
  },
  // Times are typed and shown as India time, whatever the phone is set to.
  async event(v) { const e = await q(db.from("events").insert({ title: v.title, place: v.place, about: v.about, region_id: region.id, starts_at: v.starts_at + ":00+05:30" }).select("id").single()); toast(t("posted")); go(`#/e/${e.id}`); },
  async comment(v, d) { await q(db.from("comments").insert({ post_id: d.id, body: v.body })); await render(true); },
  async request(v) { const r = await q(db.from("requests").insert({ ...v, area_id: +v.area_id }).select("id").single()); toast(t("posted")); go(`#/r/${r.id}`); },
  async reply(v, d) { await q(db.from("replies").insert({ request_id: d.id, business_id: v.business_id, body: v.body })); toast(t("posted")); await render(true); },
  async report(v, d) { await q(db.from("reports").insert({ kind: d.kind, target_id: d.id, reason: v.reason })); toast(t("reported")); history.back(); },
};
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b || b.disabled) return;
  e.preventDefault();
  if (b.dataset.sure && !b.dataset.armed) {
    const old = b.textContent; b.dataset.armed = 1; b.textContent = t("sure");
    return setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = old; } }, 4000);
  }
  if (!["back", "share", "more"].includes(b.dataset.act)) kept = null; // The kept feed would now be out of date.
  b.disabled = true;
  try { await A[b.dataset.act](b.dataset, b); } catch (x) { toast(say(x)); } finally { b.disabled = false; }
});
document.addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target, b = f.querySelector("button:not([type=button])"), err = f.querySelector(".err");
  if (err) err.textContent = "";
  kept = null; b.disabled = true;
  try { await F[f.dataset.form](Object.fromEntries(new FormData(f)), f.dataset); }
  catch (x) { err ? (err.textContent = say(x)) : toast(say(x)); } finally { b.disabled = false; }
});
document.addEventListener("change", (e) => {
  if (e.target.matches("[data-auto]")) e.target.form.requestSubmit();
});
// The PIN code decides the city, so the form then offers that city's areas.
document.addEventListener("input", (e) => {
  const f = e.target.form, second = e.target.name === "pin2";
  if (!second && !(e.target.name === "pin" && $("#outside"))) return;
  const pin = e.target.value, sel = second ? f.area2 : f.area_id, taken = second && (me?.region_id ?? areas.find((x) => x.id === +f.area_id.value)?.region_id);
  const r = pin.length === 6 && cities().find((x) => x.id !== taken && new RegExp(x.pin_regex).test(pin));
  sel.disabled = !r;
  sel.innerHTML = r ? h`<option value="">${t("choose")}</option>${areaOpts(0, r.id)}` : h`<option value="">${t("pinFirst")}</option>`;
  e.target.setCustomValidity(second && pin.length === 6 && !r ? t("otherPin") : "");
  if (!second) { $("#outside").hidden = pin.length !== 6 || !!r; brand(r || region); }
});
addEventListener("hashchange", () => render());
render();
