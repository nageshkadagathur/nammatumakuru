// Sign-up, waitlist, account deletion and admin password reset.
// Runs with the service role, so each action checks the caller itself.
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
// Members sign in with a mobile number. Auth needs an email, so one is derived and never used for mail.
const loginEmail = (phone: string) => `${phone}@members.nammatumakuru.invalid`;

async function caller(req: Request) {
  const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
  const { data } = await db.auth.getUser(token);
  return data.user;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return reply({ error: "bad_request" }, 400); }

  if (b.action === "signup" || b.action === "waitlist") {
    const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
    const { data: ok, error } = await db.rpc("allow_attempt", { client_ip: ip });
    if (error) return reply({ error: "failed" }, 500);
    if (!ok) return reply({ error: "too_many" }, 429);
    const phone = String(b.phone ?? ""), pin = String(b.pin ?? "");
    if (!/^[6-9]\d{9}$/.test(phone) || !/^\d{6}$/.test(pin)) return reply({ error: "bad_request" }, 400);

    if (b.action === "waitlist") {
      const { error } = await db.from("waitlist").upsert({ phone, pin });
      return error ? reply({ error: "failed" }, 500) : reply({ ok: true });
    }
    const password = String(b.password ?? ""), name = String(b.name ?? "").trim();
    if (password.length < 8 || password.length > 72 || name.length < 2 || name.length > 60 || b.consent !== true)
      return reply({ error: "bad_request" }, 400);
    const made = await db.auth.admin.createUser({ email: loginEmail(phone), password, email_confirm: true });
    if (made.error) {
      const taken = made.error.code === "email_exists";
      if (!taken) console.error("createUser", made.error.code, made.error.message);
      return reply({ error: taken ? "phone_taken" : "failed" }, taken ? 409 : 500);
    }
    const { error: e2 } = await db.rpc("create_member", {
      member: made.data.user.id, p_name: name, p_phone: phone, p_pin: pin,
      p_area: Number(b.area_id), p_private: b.is_private !== false,
    });
    if (e2) {
      await db.auth.admin.deleteUser(made.data.user.id);
      return reply({ error: e2.message === "bad_place" ? "bad_place" : "failed" }, 400);
    }
    return reply({ ok: true });
  }

  const me = await caller(req);
  if (!me) return reply({ error: "sign_in" }, 401);

  if (b.action === "delete") {
    // The password is asked again, so a borrowed phone cannot delete an account.
    const check = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
    const { error: bad } = await check.auth.signInWithPassword({ email: me.email!, password: String(b.password ?? "") });
    if (bad) return reply({ error: "bad_password" }, 403);
    for (;;) {
      const { data: files, error } = await db.storage.from("photos").list(me.id, { limit: 100 });
      if (error) return reply({ error: "failed" }, 500);
      if (!files.length) break;
      const gone = await db.storage.from("photos").remove(files.map((f) => `${me.id}/${f.name}`));
      if (gone.error) return reply({ error: "failed" }, 500);
    }
    const { error } = await db.auth.admin.deleteUser(me.id);
    return error ? reply({ error: "failed" }, 500) : reply({ ok: true });
  }

  if (b.action === "reset_password") {
    const { data: admin } = await db.from("profiles").select("id").eq("id", me.id).eq("is_admin", true).eq("suspended", false).maybeSingle();
    if (!admin) return reply({ error: "not_admin" }, 403);
    const { data: target } = await db.from("profiles").select("id, is_admin").eq("id", String(b.member)).maybeSingle();
    if (!target || (target.is_admin && target.id !== me.id)) return reply({ error: "bad_request" }, 400);
    const abc = "abcdefghjkmnpqrstuvwxyz23456789"; // 31 characters, none that look alike
    const password = Array.from(crypto.getRandomValues(new Uint32Array(10)), (n) => abc[n % abc.length]).join("");
    const { error } = await db.auth.admin.updateUserById(target.id, { password });
    return error ? reply({ error: "failed" }, 500) : reply({ password });
  }
  return reply({ error: "bad_request" }, 400);
});
