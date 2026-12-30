// Letters in the print-outs (found 31 Dec 2026 while testing 10 new crosswords): react-pdf loaded
// each font once and shared it between all the PDFs one server process made. After an answer key
// with Å but no A ("Hva sier værmeldingen?"), every later PDF drew A blank ("SKEL DDEN" for
// ASKELADDEN) until the server restarted. pdf/renderPdf.js now loads the fonts fresh for every
// PDF, one PDF at a time. In its own file: the bug depends on what the process printed before.
const test = require("node:test");
const assert = require("node:assert");
const Module = require("module");
const zlib = require("zlib");
const FIX = require("./fixtures/crosswords.json");

const docs = new Map();
const FakeCrossword = { findById: (id) => ({ lean: async () => docs.get(String(id)) || null }) };
const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (/models\/CrosswordShow$/.test(request)) return FakeCrossword;
  return origLoad.call(this, request, ...rest);
};
const { getCrosswordPdf } = require("../controllers/pdfController");

let nextId = 1;
const call = async (fn, req) => {
  let out = {};
  const res = {
    status(c) { this.code = c; return this; },
    json(b) { out = { ...out, code: this.code || 200, body: b }; },
    setHeader(k, v) { (out.headers = out.headers || {})[k] = v; },
    send(b) { out = { ...out, code: this.code || 200, buffer: b }; },
  };
  await fn({ body: {}, params: {}, query: {}, headers: {}, ...req }, res);
  return out;
};
const print = async (key, part) => {
  const id = (nextId++).toString(16).padStart(24, "0");
  docs.set(id, { ...JSON.parse(JSON.stringify(FIX[key])), _id: id, isPublic: true });
  const out = await call(getCrosswordPdf, { params: { id }, query: { part } });
  assert.strictEqual(out.headers?.["Content-Type"], "application/pdf", `${key} ${part}`);
  return out.buffer;
};
const pageCount = (buf) => (buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
// A letter drawn blank shows in the PDF as a glyph its font's ToUnicode table maps to nothing
// ("<>"): it has no shape and PDF readers cannot read it.
const blankLetters = (buf) => {
  const raw = buf.toString("latin1");
  const re = /stream\r?\n/g;
  let m;
  let n = 0;
  while ((m = re.exec(raw))) {
    const end = raw.indexOf("endstream", m.index);
    try {
      const s = zlib.inflateSync(buf.subarray(m.index + m[0].length, end)).toString("latin1");
      if (s.startsWith("/CIDInit")) n += (s.match(/<>/g) || []).length;
    } catch { /* not a compressed stream */ }
  }
  return n;
};

test("REGRESSION: after an answer key with Å but no A, the next ones keep every A (and every other letter)", async () => {
  const words = FIX.vaer.placedWords.map((w) => w.word).join("");
  assert.ok(words.includes("Å") && !words.includes("A"), "the trigger: Å without A");
  for (const [key, part] of [["vaer", "solution"], ["snipp", "solution"], ["toner", "solution"], ["hvem", "both"], ["vaer", "blank"], ["hytta", "solution"], ["jul", "both"]]) {
    const buf = await print(key, part);
    assert.strictEqual(blankLetters(buf), 0, `${key} ${part}: letters drawn blank`);
  }
});

test("two print-outs asked for at the same moment both come out whole", async () => {
  const [a, b, c] = await Promise.all([print("snipp", "solution"), print("vaer", "solution"), print("norge", "blank")]);
  for (const buf of [a, b, c]) {
    assert.ok(pageCount(buf) >= 1);
    assert.strictEqual(blankLetters(buf), 0);
  }
});
