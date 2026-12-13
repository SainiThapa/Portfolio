// Private media vault API — Netlify Function + Netlify Blobs.
//
// Credentials are never stored in code. Set these environment variables in Netlify
// (Site configuration → Environment variables, scope: Functions) and redeploy:
//   VAULT_USER      the login name
//   VAULT_PASSWORD  the password (use a long, unique one)
//   VAULT_SECRET    optional: random string used to sign sessions (defaults to one derived from the password)
//
// Routes (all under /api/vault):
//   GET  /me                       → { configured, authed }
//   POST /login {user,password}    POST /logout
//   GET  /library                  → { albums, collections, media }
//   POST /albums | PATCH,DELETE /albums/:id
//   POST /collections | PATCH,DELETE /collections/:id
//   POST /media/init → { id, chunkSize }   PUT /media/:id/chunk/:n   PUT /media/:id/thumb   PUT /media/:id/display
//   POST /media/:id/complete       PATCH,DELETE /media/:id
//   GET  /media/:id/file (Range)   GET /media/:id/thumb   GET /media/:id/display
import { getStore } from "@netlify/blobs";
import { createHmac, createHash, timingSafeEqual, randomUUID, randomBytes } from "node:crypto";

const CHUNK = 3 * 1024 * 1024;              // keeps each request/response well under the 6 MB function payload limit
const MAX_FILE = 1024 * 1024 * 1024;        // 1 GB per upload
const MAX_THUMB = 2 * 1024 * 1024;          // thumbnails/display copies are made in the browser
const SESSION_HOURS = 12;
const COOKIE = "vault_session";
const ID_RE = /^[a-z0-9-]{8,40}$/;
const TYPE_RE = /^(image\/(jpeg|png|gif|webp|avif|heic|heif|bmp)|video\/(mp4|webm|quicktime|ogg|x-m4v|3gpp))$/;

const env = (k) => (globalThis.Netlify?.env?.get(k) ?? process.env[k] ?? "");
const store = () => getStore({ name: "vault", consistency: "strong" });

/* ---------------- responses ---------------- */
const SEC = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "same-origin",
};
const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { ...SEC, "Content-Type": "application/json; charset=utf-8", ...extra } });
const err = (status, message) => json({ error: message }, status);

/* ---------------- auth ---------------- */
const sha = (s) => createHash("sha256").update(String(s)).digest();
const same = (a, b) => timingSafeEqual(sha(a), sha(b));
function signingKey() {
  const s = env("VAULT_SECRET");
  return s ? sha("secret:" + s) : sha("pw:" + env("VAULT_USER") + "\u0000" + env("VAULT_PASSWORD"));
}
function sign(payload) { return createHmac("sha256", signingKey()).update(payload).digest("base64url"); }
function makeToken() {
  const payload = Date.now() + SESSION_HOURS * 3600e3 + "." + randomBytes(12).toString("base64url");
  return payload + "." + sign(payload);
}
function validToken(tok) {
  if (!tok || typeof tok !== "string") return false;
  const i = tok.lastIndexOf(".");
  if (i < 0) return false;
  const payload = tok.slice(0, i), sig = tok.slice(i + 1);
  if (!same(sig, sign(payload))) return false;
  return +payload.split(".")[0] > Date.now();
}
const configured = () => !!(env("VAULT_USER") && env("VAULT_PASSWORD"));
function readCookie(req, name) {
  const h = req.headers.get("cookie") || "";
  for (const part of h.split(/;\s*/)) { const j = part.indexOf("="); if (j > 0 && part.slice(0, j) === name) return decodeURIComponent(part.slice(j + 1)); }
  return "";
}
const isLocal = (req) => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(req.url).hostname);
function cookie(req, value, maxAge) {
  return `${COOKIE}=${value}; Path=/api/vault; HttpOnly; SameSite=Strict; Max-Age=${maxAge}` + (isLocal(req) ? "" : "; Secure");
}
const authed = (req) => configured() && validToken(readCookie(req, COOKIE));

/* login rate limit: 5 failed attempts per IP per 15 minutes (best effort) */
async function limited(ip) {
  const r = await store().get("rl/" + sha(ip).toString("hex").slice(0, 32), { type: "json" });
  return r && r.reset > Date.now() && r.count >= 5 ? r : null;
}
async function fail(ip) {
  const key = "rl/" + sha(ip).toString("hex").slice(0, 32);
  const r = (await store().get(key, { type: "json" })) || {};
  const fresh = !r.reset || r.reset < Date.now();
  await store().setJSON(key, { count: fresh ? 1 : r.count + 1, reset: fresh ? Date.now() + 15 * 60e3 : r.reset });
}

/* ---------------- library index (optimistic concurrency) ---------------- */
const EMPTY = () => ({ albums: {}, collections: {}, media: {} });
async function readIndex() {
  const r = await store().getWithMetadata("index.json", { type: "json" });
  return r ? { data: { ...EMPTY(), ...r.data }, etag: r.etag } : { data: EMPTY(), etag: null };
}
async function updateIndex(fn) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data, etag } = await readIndex();
    const out = await fn(data);
    if (out === false) return data;
    const res = await store().setJSON("index.json", data, etag ? { onlyIfMatch: etag } : { onlyIfNew: true });
    if (res.modified !== false) return data;
  }
  throw new Error("The library is busy — please try again.");
}

/* ---------------- helpers ---------------- */
const text = (v, max) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const ids = (v, pool) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === "string" && pool[x]))] : []);
async function body(req) { try { return await req.json(); } catch { return {}; } }
async function readBinary(req, max) {
  const buf = new Uint8Array(await req.arrayBuffer());
  if (!buf.byteLength) throw Object.assign(new Error("Empty upload"), { status: 400 });
  if (buf.byteLength > max) throw Object.assign(new Error("Chunk too large"), { status: 413 });
  return buf;
}
async function removeMediaBlobs(id, chunks) {
  const s = store();
  const jobs = [s.delete(`thumb/${id}`), s.delete(`disp/${id}`), s.delete(`pending/${id}`)];
  for (let n = 0; n < chunks; n++) jobs.push(s.delete(`file/${id}/${n}`));
  await Promise.all(jobs);
}

/* ---------------- media streaming (Range support for video) ---------------- */
async function serveFile(req, m) {
  const s = store(), total = m.size, type = m.type;
  const base = { ...SEC, "Content-Type": type, "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=3600",
    "Content-Security-Policy": "default-src 'none'; sandbox", "Content-Disposition": `inline; filename="${encodeURIComponent(m.name)}"` };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || "");
  if (range) {
    let start, end;
    if (range[1] === "") { start = Math.max(0, total - (+range[2] || 0)); end = total - 1; }
    else { start = +range[1]; end = range[2] === "" ? total - 1 : Math.min(+range[2], total - 1); }
    if (start >= total || start > end) return new Response(null, { status: 416, headers: { ...base, "Content-Range": `bytes */${total}` } });
    const n = Math.floor(start / m.chunkSize);
    end = Math.min(end, (n + 1) * m.chunkSize - 1);    // at most one stored chunk per response
    const buf = await s.get(`file/${m.id}/${n}`, { type: "arrayBuffer" });
    if (!buf) return err(404, "Missing data");
    const off = start - n * m.chunkSize;
    return new Response(new Uint8Array(buf).subarray(off, off + (end - start + 1)), {
      status: 206, headers: { ...base, "Content-Range": `bytes ${start}-${end}/${total}`, "Content-Length": String(end - start + 1) } });
  }
  // No Range header: stream the whole file chunk by chunk
  let n = 0;
  const stream = new ReadableStream({
    async pull(ctrl) {
      if (n >= m.chunks) return ctrl.close();
      const buf = await s.get(`file/${m.id}/${n++}`, { type: "arrayBuffer" });
      if (!buf) return ctrl.error(new Error("Missing chunk"));
      ctrl.enqueue(new Uint8Array(buf));
    },
  });
  return new Response(stream, { status: 200, headers: { ...base, "Content-Length": String(total) } });
}

/* ---------------- router ---------------- */
export default async (req, context) => {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/vault\/?/, "").split("/").filter(Boolean);
  const method = req.method;
  const [a, b, c, d] = parts;

  try {
    if (a === "me" && method === "GET") return json({ configured: configured(), authed: authed(req) });

    if (a === "login" && method === "POST") {
      if (!configured()) return err(503, "The vault isn’t set up yet. Add VAULT_USER and VAULT_PASSWORD in Netlify, then redeploy.");
      const ip = context?.ip || req.headers.get("x-nf-client-connection-ip") || "local";
      const lim = await limited(ip);
      if (lim) return err(429, `Too many attempts. Try again in ${Math.ceil((lim.reset - Date.now()) / 60e3)} min.`);
      const { user, password } = await body(req);
      const ok = same(text(user, 200), env("VAULT_USER")) & same(String(password ?? "").slice(0, 500), env("VAULT_PASSWORD"));
      if (!ok) { await fail(ip); await new Promise((r) => setTimeout(r, 400)); return err(401, "Wrong username or password."); }
      return json({ ok: true }, 200, { "Set-Cookie": cookie(req, makeToken(), SESSION_HOURS * 3600) });
    }
    if (a === "logout" && method === "POST") return json({ ok: true }, 200, { "Set-Cookie": cookie(req, "", 0) });

    // Everything below needs a session
    if (!authed(req)) return err(401, "Please sign in.");
    // CSRF: state-changing requests must carry our custom header (cross-site forms can't set it)
    if (method !== "GET" && method !== "HEAD" && req.headers.get("x-vault") !== "1") return err(403, "Bad request origin.");

    if (a === "library" && method === "GET") return json((await readIndex()).data);

    /* albums */
    if (a === "albums") {
      if (!b && method === "POST") {
        const p = await body(req), id = randomUUID();
        const name = text(p.name, 80); if (!name) return err(400, "Album name is required.");
        const data = await updateIndex((ix) => {
          ix.albums[id] = { id, name, desc: text(p.desc, 500), cover: "", created: Date.now() };
          for (const cid of ids(p.collections, ix.collections)) ix.collections[cid].albumIds.push(id);
        });
        return json({ album: data.albums[id] }, 201);
      }
      if (!b || !ID_RE.test(b)) return err(404, "Not found");
      if (method === "PATCH") {
        const p = await body(req);
        const data = await updateIndex((ix) => {
          const al = ix.albums[b]; if (!al) return false;
          if (p.name !== undefined) al.name = text(p.name, 80) || al.name;
          if (p.desc !== undefined) al.desc = text(p.desc, 500);
          if (p.cover !== undefined) al.cover = ix.media[p.cover] ? p.cover : "";
          if (p.collections !== undefined) {
            const want = new Set(ids(p.collections, ix.collections));
            for (const col of Object.values(ix.collections)) {
              col.albumIds = col.albumIds.filter((x) => x !== b);
              if (want.has(col.id)) col.albumIds.push(b);
            }
          }
        });
        return data.albums[b] ? json({ album: data.albums[b] }) : err(404, "Album not found");
      }
      if (method === "DELETE") {
        await updateIndex((ix) => {
          if (!ix.albums[b]) return false;
          delete ix.albums[b];
          for (const col of Object.values(ix.collections)) col.albumIds = col.albumIds.filter((x) => x !== b);
          for (const m of Object.values(ix.media)) m.albums = m.albums.filter((x) => x !== b);  // media stay in the library
        });
        return json({ ok: true });
      }
    }

    /* collections (groups of albums) */
    if (a === "collections") {
      if (!b && method === "POST") {
        const p = await body(req), id = randomUUID();
        const name = text(p.name, 80); if (!name) return err(400, "Collection name is required.");
        const data = await updateIndex((ix) => { ix.collections[id] = { id, name, desc: text(p.desc, 500), albumIds: ids(p.albumIds, ix.albums), created: Date.now() }; });
        return json({ collection: data.collections[id] }, 201);
      }
      if (!b || !ID_RE.test(b)) return err(404, "Not found");
      if (method === "PATCH") {
        const p = await body(req);
        const data = await updateIndex((ix) => {
          const col = ix.collections[b]; if (!col) return false;
          if (p.name !== undefined) col.name = text(p.name, 80) || col.name;
          if (p.desc !== undefined) col.desc = text(p.desc, 500);
          if (p.albumIds !== undefined) col.albumIds = ids(p.albumIds, ix.albums);
        });
        return data.collections[b] ? json({ collection: data.collections[b] }) : err(404, "Collection not found");
      }
      if (method === "DELETE") {
        await updateIndex((ix) => { if (!ix.collections[b]) return false; delete ix.collections[b]; });  // albums stay
        return json({ ok: true });
      }
    }

    /* media */
    if (a === "media") {
      if (b === "init" && method === "POST") {
        const p = await body(req);
        const type = String(p.type || "").toLowerCase(), size = Math.floor(+p.size);
        if (!TYPE_RE.test(type)) return err(415, "Only photos and videos can be uploaded.");
        if (!(size > 0 && size <= MAX_FILE)) return err(413, "Files must be under 1 GB.");
        const id = randomUUID();
        const rec = { id, name: text(p.name, 200) || "file", title: "", type, kind: type.startsWith("video/") ? "video" : "image", size,
          chunkSize: CHUNK, chunks: Math.ceil(size / CHUNK), w: Math.floor(+p.w) || 0, h: Math.floor(+p.h) || 0, dur: +p.dur || 0,
          taken: Math.floor(+p.taken) || 0, albums: [], hasThumb: false, hasDisp: false, created: Date.now() };
        const idx = (await readIndex()).data;
        rec.albums = ids(p.albums, idx.albums);
        await store().setJSON(`pending/${id}`, rec);
        return json({ id, chunkSize: CHUNK, chunks: rec.chunks }, 201);
      }
      if (!b || !ID_RE.test(b)) return err(404, "Not found");

      if (method === "PUT" && (c === "chunk" || c === "thumb" || c === "display")) {
        const rec = await store().get(`pending/${b}`, { type: "json" });
        if (!rec) return err(404, "Upload not found or already finished.");
        if (c === "chunk") {
          const n = Number(d);
          if (!Number.isInteger(n) || n < 0 || n >= rec.chunks) return err(400, "Bad chunk number.");
          const expect = n === rec.chunks - 1 ? rec.size - n * rec.chunkSize : rec.chunkSize;
          const buf = await readBinary(req, rec.chunkSize);
          if (buf.byteLength !== expect) return err(400, "Chunk size mismatch.");
          await store().set(`file/${b}/${n}`, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
          return json({ ok: true });
        }
        const buf = await readBinary(req, MAX_THUMB);
        await store().set(`${c === "thumb" ? "thumb" : "disp"}/${b}`, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
        rec[c === "thumb" ? "hasThumb" : "hasDisp"] = true;
        await store().setJSON(`pending/${b}`, rec);
        return json({ ok: true });
      }
      if (c === "complete" && method === "POST") {
        const rec = await store().get(`pending/${b}`, { type: "json" });
        if (!rec) return err(404, "Upload not found.");
        const { blobs } = await store().list({ prefix: `file/${b}/` });
        if (blobs.length !== rec.chunks) return err(409, `Upload incomplete (${blobs.length}/${rec.chunks} parts).`);
        const data = await updateIndex((ix) => {
          rec.albums = rec.albums.filter((x) => ix.albums[x]);
          ix.media[b] = rec;
          for (const al of rec.albums) if (!ix.albums[al].cover && rec.hasThumb) ix.albums[al].cover = b;
        });
        await store().delete(`pending/${b}`);
        return json({ media: data.media[b] });
      }
      if (!c && method === "DELETE") {
        const pend = await store().get(`pending/${b}`, { type: "json" });
        let chunks = pend ? pend.chunks : 0;
        await updateIndex((ix) => {
          const m = ix.media[b]; if (!m) return false;
          chunks = m.chunks; delete ix.media[b];
          for (const al of Object.values(ix.albums)) if (al.cover === b) {
            al.cover = Object.values(ix.media).find((x) => x.hasThumb && x.albums.includes(al.id))?.id || "";
          }
        });
        await removeMediaBlobs(b, chunks);
        return json({ ok: true });
      }
      if (!c && method === "PATCH") {
        const p = await body(req);
        const data = await updateIndex((ix) => {
          const m = ix.media[b]; if (!m) return false;
          if (p.title !== undefined) m.title = text(p.title, 200);
          if (p.albums !== undefined) m.albums = ids(p.albums, ix.albums);
          if (p.addAlbum && ix.albums[p.addAlbum] && !m.albums.includes(p.addAlbum)) m.albums.push(p.addAlbum);
          if (p.removeAlbum) m.albums = m.albums.filter((x) => x !== p.removeAlbum);
          for (const al of m.albums) if (!ix.albums[al].cover && m.hasThumb) ix.albums[al].cover = b;
        });
        return data.media[b] ? json({ media: data.media[b] }) : err(404, "Not found");
      }
      if (method === "GET" && (c === "file" || c === "thumb" || c === "display")) {
        const m = (await readIndex()).data.media[b];
        if (!m) return err(404, "Not found");
        if (c === "file") return serveFile(req, m);
        const buf = await store().get(`${c === "thumb" ? "thumb" : "disp"}/${b}`, { type: "arrayBuffer" });
        if (!buf) return err(404, "Not found");
        return new Response(buf, { headers: { ...SEC, "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400",
          "Content-Security-Policy": "default-src 'none'; sandbox" } });
      }
    }
    return err(404, "Not found");
  } catch (e) {
    console.error(e);
    return err(e.status || 500, e.status ? e.message : "Something went wrong. Please try again.");
  }
};

export const config = { path: "/api/vault/*" };
