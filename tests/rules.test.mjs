// Checks the database rules and the account function against a local Supabase stack.
// Usage: API_URL=... KEY=... DB_URL=... node --test tests/
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createClient } from "@supabase/supabase-js";

const { API_URL, KEY, DB_URL } = process.env;
const client = () => createClient(API_URL, KEY, { auth: { persistSession: false } });
const sql = (s) => execFileSync("psql", [DB_URL, "-qtA", "-c", s]).toString().trim();
const fn = async (c, body) => { const { data, error } = await c.functions.invoke("account", { body }); return error ? await error.context.json() : data; };
const ok = async (p) => { const { data, error } = await p; assert.equal(error, null, JSON.stringify(error)); return data; };
const denied = async (p) => { const { data, error } = await p; assert.ok(error || !data?.length, "should be refused, got " + JSON.stringify(data)); };
const run = String(Date.now()).slice(-7);
let seq = 0;
async function member(name, isPrivate = false) {
  const c = client(), phone = "90" + run + seq++;
  const area = +sql("select id from areas order by id limit 1");
  assert.deepEqual(await fn(c, { action: "signup", name, phone, password: "test-pass-1", pin: "572101", area_id: area, is_private: isPrivate, consent: true }), { ok: true });
  const { data, error } = await c.auth.signInWithPassword({ email: `${phone}@members.nammatumakuru.invalid`, password: "test-pass-1" });
  assert.equal(error, null);
  return { c, id: data.user.id, phone, area };
}
const anon = client();
const [ann, bob, cat, adm] = [await member("Ann", true), await member("Bob"), await member("Cat"), await member("Admin")];
sql(`update profiles set is_admin = true where id = '${adm.id}'`);
const biz = (m, x = {}) => ({ owner_id: m.id, area_id: m.area, name: "Test shop", category: "food", phone: "9000000000", ...x });

test("sign-up refuses bad input", async () => {
  const base = { action: "signup", name: "Zed", phone: "9111111111", password: "test-pass-1", pin: "572101", area_id: ann.area, consent: true };
  assert.equal((await fn(anon, { ...base, phone: ann.phone })).error, "phone_taken");
  assert.equal((await fn(anon, { ...base, pin: "560001" })).error, "bad_place");
  assert.equal((await fn(anon, { ...base, consent: false })).error, "bad_request");
  assert.equal((await fn(anon, { ...base, password: "short" })).error, "bad_request");
  assert.equal(sql("select count(*) from auth.users where email like '9111111111%'"), "0");
});
test("phone and PIN stay private", async () => {
  await denied(anon.from("member_contacts").select("*"));
  assert.deepEqual((await ok(bob.c.from("member_contacts").select("id"))).map((x) => x.id), [bob.id]);
  assert.ok((await ok(adm.c.from("member_contacts").select("id"))).length >= 4);
});
test("members cannot give themselves powers", async () => {
  for (const x of [{ is_admin: true }, { verified: true }, { suspended: false }]) await denied(bob.c.from("profiles").update(x).eq("id", bob.id).select());
  await denied(bob.c.from("profiles").update({ name: "Hacked" }).eq("id", ann.id).select());
  await denied(bob.c.rpc("admin_act", { kind: "profile", target: bob.id, act: "verify" }));
  await denied(bob.c.rpc("create_member", { member: bob.id, p_name: "x", p_phone: "9", p_pin: "1", p_area: 1, p_private: true }));
  await denied(bob.c.from("posts").insert({ body: "x", boosted_until: "2030-01-01" }).select());
  await denied(bob.c.from("posts").insert({ body: "x", author_id: ann.id }).select());
  assert.equal((await fn(bob.c, { action: "reset_password", member: ann.id })).error, "not_admin");
  assert.equal((await fn(anon, { action: "delete", password: "x" })).error, "sign_in");
});
test("private posts and photos reach only accepted followers", async () => {
  const path = `${ann.id}/a${run}.jpg`;
  await ok(ann.c.storage.from("photos").upload(path, new Blob([new Uint8Array([255, 216, 255, 217])], { type: "image/jpeg" }), { contentType: "image/jpeg" }));
  const [p] = await ok(ann.c.from("posts").insert({ body: "secret", photo_path: path }).select());
  const sees = async (c) => [(await ok(c.from("posts").select("id").eq("id", p.id))).length, (await c.storage.from("photos").createSignedUrl(path, 60)).error ? 0 : 1];
  assert.deepEqual(await sees(anon), [0, 0]); assert.deepEqual(await sees(bob.c), [0, 0]); assert.deepEqual(await sees(ann.c), [1, 1]);
  await ok(bob.c.from("follows").insert({ followee_id: ann.id }));
  await denied(bob.c.from("follows").update({ accepted: true }).eq("followee_id", ann.id).select());
  assert.deepEqual(await sees(bob.c), [0, 0]);
  await denied(bob.c.from("comments").insert({ post_id: p.id, body: "hi" }).select());
  await ok(ann.c.from("follows").update({ accepted: true }).eq("follower_id", bob.id));
  assert.deepEqual(await sees(bob.c), [1, 1]); assert.deepEqual(await sees(cat.c), [0, 0]);
  await denied(cat.c.storage.from("photos").upload(`${ann.id}/evil.jpg`, new Blob(["x"], { type: "image/jpeg" }), { contentType: "image/jpeg" }));
});
test("businesses need approval, and again after key edits", async () => {
  const [b] = await ok(bob.c.from("businesses").insert(biz(bob)).select());
  assert.equal(b.status, "pending");
  assert.equal((await ok(anon.from("businesses").select("id").eq("id", b.id))).length, 0);
  await denied(bob.c.from("businesses").update({ status: "approved" }).eq("id", b.id).select());
  await denied(bob.c.from("posts").insert({ body: "ad", business_id: b.id }).select());
  await ok(adm.c.rpc("admin_act", { kind: "business", target: b.id, act: "approve" }));
  assert.equal((await ok(anon.from("businesses").select("id").eq("id", b.id))).length, 1);
  await ok(bob.c.from("posts").insert({ body: "ad", business_id: b.id }));
  await denied(cat.c.from("posts").insert({ body: "ad", business_id: b.id }).select());
  await denied(bob.c.from("reviews").insert({ business_id: b.id, stars: 5 }).select());
  await ok(cat.c.from("reviews").insert({ business_id: b.id, stars: 4 }));
  await denied(cat.c.from("reviews").insert({ business_id: b.id, stars: 5 }).select());
  const [r] = await ok(anon.from("businesses").select("rating_sum, rating_count, status").eq("id", b.id));
  assert.deepEqual(r, { rating_sum: 4, rating_count: 1, status: "approved" });
  await ok(bob.c.from("businesses").update({ hours: "9 to 5" }).eq("id", b.id));
  assert.equal(sql(`select status from businesses where id='${b.id}'`), "approved");
  await ok(bob.c.from("businesses").update({ phone: "9000000001" }).eq("id", b.id));
  assert.equal(sql(`select status from businesses where id='${b.id}'`), "pending");
});
test("admin can list for an owner and hand over", async () => {
  await denied(cat.c.from("businesses").insert(biz(cat, { owner_id: null })).select());
  const [b] = await ok(adm.c.from("businesses").insert(biz(adm, { owner_id: null })).select());
  assert.equal(b.status, "approved");
  await ok(adm.c.rpc("admin_act", { kind: "business", target: b.id, act: "assign", arg: cat.phone }));
  assert.equal(sql(`select owner_id from businesses where id='${b.id}'`), cat.id);
  // Replies to a request are seen only by the asker and the business that replied.
  const [q] = await ok(ann.c.from("requests").insert({ area_id: ann.area, category: "home", needed: "today", body: "Need a plumber" }).select());
  assert.equal((await ok(anon.from("requests").select("id").eq("id", q.id)).catch(() => [])).length, 0);
  await ok(cat.c.from("replies").insert({ request_id: q.id, business_id: b.id, body: "Coming" }));
  await denied(bob.c.from("replies").insert({ request_id: q.id, business_id: b.id, body: "fake" }).select());
  assert.equal((await ok(ann.c.from("replies").select("id").eq("request_id", q.id))).length, 1);
  assert.equal((await ok(bob.c.from("replies").select("id").eq("request_id", q.id))).length, 0);
});
test("each city keeps its own members and content", async () => {
  const blr = +sql("select id from areas where region_id = 'bengaluru' and listings order by id limit 1"), closed = +sql("select id from areas where region_id = 'bengaluru' and not listings limit 1"), tmk = ann.area, p = "9122" + run.slice(-6);
  const base = { action: "signup", name: "Bee", phone: p, password: "test-pass-1", area_id: blr, consent: true };
  assert.equal((await fn(anon, { ...base, pin: "572101" })).error, "bad_place");
  assert.deepEqual(await fn(anon, { ...base, pin: "560022" }), { ok: true });
  await denied(bob.c.from("businesses").insert(biz(bob, { area_id: closed })).select());
  // A Tumakuru admin can list and announce in Bengaluru.
  const [b] = await ok(adm.c.from("businesses").insert(biz(adm, { area_id: blr })).select());
  assert.equal(b.region_id, "bengaluru");
  assert.equal((await ok(adm.c.from("posts").insert({ body: "Offer", business_id: b.id }).select()))[0].region_id, "bengaluru");
  assert.equal((await ok(adm.c.from("posts").insert({ body: "Mine" }).select()))[0].region_id, "tumakuru-city");
  const ev = { title: "Meet up", place: "Park", starts_at: new Date(Date.now() + 864e5) };
  assert.equal((await ok(adm.c.from("events").insert({ ...ev, region_id: "bengaluru" }).select()))[0].region_id, "bengaluru");
  await denied(adm.c.from("events").insert({ ...ev, region_id: "gubbi" }).select());
  try {
    sql("update regions set live = false where id = 'bengaluru'");
    assert.equal((await fn(anon, { ...base, phone: "9133" + run.slice(-6), pin: "560022" })).error, "bad_place");
    await denied(ann.c.from("requests").insert({ area_id: blr, category: "home", needed: "today", body: "Need help" }).select());
    await ok(ann.c.from("requests").insert({ area_id: tmk, category: "home", needed: "today", body: "Need help" }));
  } finally { sql("update regions set live = true where id = 'bengaluru'"); }
});
test("residents post, visitors take part, two-city members do both", async () => {
  const dee = await member("Dee"), blr = +sql("select id from areas where region_id = 'bengaluru' and listings limit 1");
  const post = (c) => c.from("posts").insert({ body: "Hello Bengaluru", region_id: "bengaluru" }).select();
  assert.equal(sql(`select verified from profiles where id='${dee.id}'`), "t");
  assert.equal((await ok(post(dee.c)))[0].by_visitor, true);
  await denied(dee.c.from("posts").insert({ body: "x", region_id: "bengaluru", by_visitor: false }).select());
  await denied(dee.c.from("posts").insert({ body: "x", region_id: "gubbi" }).select());
  assert.equal((await dee.c.from("events").insert({ title: "Meet up", place: "Park", region_id: "bengaluru", starts_at: new Date(Date.now() + 864e5) })).error.message, "visitor_only");
  await denied(dee.c.rpc("add_city", { p_pin: "560001", p_area: dee.area, living: false }));
  await denied(anon.rpc("add_city", { p_pin: "560001", p_area: blr, living: false }));
  await denied(dee.c.from("profiles").update({ hometown_region_id: "bengaluru" }).eq("id", dee.id).select());
  await ok(dee.c.rpc("add_city", { p_pin: "560038", p_area: blr, living: true }));
  assert.equal(sql(`select region_id || ' ' || hometown_region_id from profiles where id='${dee.id}'`), "bengaluru tumakuru-city");
  const [p] = await ok(post(dee.c));
  assert.equal(p.by_visitor, false);
  await ok(dee.c.from("posts").insert({ body: "Hello Tumakuru", region_id: "tumakuru-city" }));
  await ok(cat.c.from("comments").insert({ post_id: p.id, body: "Hi from Tumakuru" }));
  await ok(dee.c.rpc("remove_hometown"));
  assert.equal((await ok(dee.c.from("posts").insert({ body: "Again", region_id: "tumakuru-city" }).select()))[0].by_visitor, true);
});
test("trips reach only drivers of that kind and city", async () => {
  const eve = await member("Eve"), cab = await member("Cab"), truck = await member("Truck");
  const [c] = await ok(cab.c.from("businesses").insert(biz(cab, { category: "cabs" })).select()), [k] = await ok(truck.c.from("businesses").insert(biz(truck, { category: "trucks" })).select());
  const trip = { area_id: eve.area, category: "cabs", trip_from: "Bus stand", trip_to: "Airport", trip_at: new Date(Date.now() + 36e5), body: "2 people" };
  await denied(eve.c.from("requests").insert({ ...trip, trip_to: null }).select());
  await denied(eve.c.from("requests").insert({ ...trip, trip_at: "2020-01-01" }).select());
  const [r] = await ok(eve.c.from("requests").insert(trip).select());
  const sees = async (m) => (await ok(m.c.from("requests").select("id").eq("id", r.id))).length;
  assert.equal(await sees(cab), 0);
  for (const b of [c, k]) await ok(adm.c.rpc("admin_act", { kind: "business", target: b.id, act: "approve" }));
  assert.deepEqual([await sees(eve), await sees(cab), await sees(truck), await sees(bob)], [1, 1, 0, 0]);
  await denied(truck.c.from("replies").insert({ request_id: r.id, business_id: k.id, body: "Me" }).select());
  const [a] = await ok(cab.c.from("replies").insert({ request_id: r.id, business_id: c.id, body: "Rs 900" }).select());
  await denied(cab.c.from("requests").update({ chosen_reply: a.id }).eq("id", r.id).select());
  await ok(eve.c.from("requests").update({ chosen_reply: a.id, closed: true }).eq("id", r.id));
  assert.equal((await ok(cab.c.from("requests").select("chosen_reply").eq("id", r.id)))[0].chosen_reply, a.id);
});
test("events, likes, comments and counters", async () => {
  await denied(bob.c.from("events").insert({ title: "Old", place: "Here", starts_at: "2020-01-01" }).select());
  const [e] = await ok(bob.c.from("events").insert({ title: "Lake walk", place: "Amanikere", starts_at: new Date(Date.now() + 864e5) }).select());
  await ok(cat.c.from("event_rsvps").insert({ event_id: e.id }));
  assert.equal((await ok(anon.from("events").select("going_count").eq("id", e.id)))[0].going_count, 1);
  assert.equal((await ok(bob.c.from("event_rsvps").select("*").eq("event_id", e.id))).length, 0);
  const [p] = await ok(bob.c.from("posts").insert({ body: "Hello" }).select());
  await ok(cat.c.from("post_likes").insert({ post_id: p.id })); await ok(cat.c.from("comments").insert({ post_id: p.id, body: "Hi" }));
  const [n] = await ok(anon.from("posts").select("like_count, comment_count").eq("id", p.id));
  assert.deepEqual(n, { like_count: 1, comment_count: 1 });
  await ok(adm.c.rpc("admin_act", { kind: "post", target: p.id, act: "hide" }));
  assert.equal((await ok(anon.from("posts").select("id").eq("id", p.id))).length, 0);
  let stopped = 0;
  for (let i = 0; i < 12; i++) if ((await bob.c.from("posts").insert({ body: "spam " + i })).error) stopped++;
  assert.ok(stopped > 0);
});
test("suspension, password reset and account deletion", async () => {
  await ok(adm.c.rpc("admin_act", { kind: "profile", target: cat.id, act: "suspend" }));
  await denied(cat.c.from("posts").insert({ body: "still here" }).select());
  assert.equal((await ok(anon.from("profiles").select("id").eq("id", cat.id))).length, 0);
  const { password } = await fn(adm.c, { action: "reset_password", member: bob.id });
  assert.equal((await client().auth.signInWithPassword({ email: `${bob.phone}@members.nammatumakuru.invalid`, password })).error, null);
  assert.equal((await fn(ann.c, { action: "delete", password: "wrong-pass" })).error, "bad_password");
  assert.deepEqual(await fn(ann.c, { action: "delete", password: "test-pass-1" }), { ok: true });
  assert.equal(sql(`select (select count(*) from profiles where id='${ann.id}') + (select count(*) from posts where author_id='${ann.id}') + (select count(*) from storage.objects where name like '${ann.id}%')`), "0");
});
