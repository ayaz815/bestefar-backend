// BilderMusikk A4 text page (client 28 Dec 2026: "an A4 document attached to it ... to give the
// presenter some instruction on how to use it", "put the logo at the bottom").
// `node --test test/*.test.js`. No database: the ImageMusic model is an in-memory fake.
const test = require("node:test");
const assert = require("node:assert");
const Module = require("module");
const React = require("react");
const { pdf } = require("@react-pdf/renderer");

let docs = [];
let nextId = 1;
const hexId = (n) => n.toString(16).padStart(24, "0");
const copy = (d) => (d == null ? d : JSON.parse(JSON.stringify(d)));
class FakeImageMusic {
  constructor(d) {
    Object.assign(this, d);
    this._id = hexId(nextId++);
  }
  static findById(id) {
    const d = docs.find((x) => String(x._id) === String(id)) || null;
    const p = Promise.resolve(d);
    p.lean = async () => copy(d);
    return p;
  }
  static async findOne(q) {
    return docs.find((d) => {
      if (q._id && q._id.$ne !== undefined && String(d._id) === String(q._id.$ne)) return false;
      return q.quizName && q.quizName.$regex ? q.quizName.$regex.test(d.quizName) : false;
    }) || null;
  }
  static async create(d) {
    const doc = new FakeImageMusic(copy(d));
    docs.push(doc);
    return doc;
  }
  static async findByIdAndUpdate(id, upd) {
    const d = docs.find((x) => String(x._id) === String(id));
    if (!d) return null;
    Object.assign(d, copy(upd.$set));
    return d;
  }
  static find() {
    const list = [...docs];
    return { sort: async () => list };
  }
}

const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (/models\/ImageMusicQuiz$/.test(request)) return FakeImageMusic;
  return origLoad.call(this, request, ...rest);
};
const ctl = require("../controllers/imageMusicController");
const { getImageMusicPdf, getImageQuizPdf } = require("../controllers/pdfController");
const ImageQuizDoc = require("../pdf/ImageQuizDoc");
const { cleanText } = require("../pdf/TextPage");

const call = async (fn, req) => {
  let out = {};
  const res = {
    status(c) { this.code = c; return this; },
    json(b) { out = { code: this.code || 200, body: b }; },
    setHeader(k, v) { (out.headers = out.headers || {})[k] = v; },
    send(b) { out = { ...out, code: this.code || 200, buffer: b }; },
  };
  await fn({ body: {}, params: {}, query: {}, headers: {}, ...req }, res);
  return out;
};
const save = (body) => call(ctl.saveImageMusicForm, { body });
const seed = (extra = {}) => {
  const d = new FakeImageMusic({ quizName: "Livet på dypet", quizType: "imagemusic", isPublic: true, aboutShow: "",
    screens: [1, 2, 3].map((page) => ({ page, screenText: `Tekst ${page}`, melodyName: `Melodi ${page}` })), ...extra });
  docs.push(d);
  return d;
};
const toBuffer = async (doc) => {
  const stream = await pdf(doc).toBuffer();
  const chunks = [];
  await new Promise((ok, fail) => { stream.on("data", (c) => chunks.push(c)); stream.on("end", ok); stream.on("error", fail); });
  return Buffer.concat(chunks);
};
const pageCount = (buf) => (buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
// Images drawn on the pages ("Do" in the page streams, which are compressed).
const zlib = require("zlib");
const logoDraws = (buf) => {
  let n = 0;
  const raw = buf.toString("latin1");
  const re = /stream\r?\n/g;
  let m;
  while ((m = re.exec(raw))) {
    const end = raw.indexOf("endstream", m.index);
    try {
      n += (zlib.inflateSync(buf.subarray(m.index + m[0].length, end)).toString("latin1").match(/\/\w+\s+Do\b/g) || []).length;
    } catch { /* not a compressed page stream (font, image data) */ }
  }
  return n;
};

test.beforeEach(() => {
  docs = [];
});

const TEXT = "Slik bruker du BilderMusikk:\n1. Start showet på storskjerm.\n2. La musikken gå.";

test("generator save: page 1 stores the text; other pages never change it; page 1 with an empty box removes it", async () => {
  const id = (await save({ page: "1", quizName: "Show", printText: TEXT })).body.data.id;
  assert.strictEqual(docs[0].printText, TEXT, "new show");
  await save({ showId: id, page: "2", quizName: "Show", screenText: "s2" });
  assert.strictEqual(docs[0].printText, TEXT, "page 2 does not send it");
  await save({ showId: id, page: "1", quizName: "Show", printText: "Ny tekst" });
  assert.strictEqual(docs[0].printText, "Ny tekst");
  await save({ showId: id, page: "1", quizName: "Show", printText: "" });
  assert.strictEqual(docs[0].printText, "", "can be removed (unlike About the show)");
});

test("a new show without the field starts empty", async () => {
  await save({ page: "1", quizName: "Uten tekst" });
  assert.strictEqual(docs[0].printText, "");
});

test("read back: the generator's read-one and the list send it; an old show without it reads as empty", async () => {
  const withText = seed({ printText: TEXT });
  const old = seed({ quizName: "Gammelt show" });
  const one = await call(ctl.getImageMusicShowById, { params: { id: String(withText._id) } });
  assert.strictEqual(one.body.printText, TEXT);
  const oldOne = await call(ctl.getImageMusicShowById, { params: { id: String(old._id) } });
  assert.strictEqual(oldOne.body.printText, "");
  const list = await call(ctl.getAllImageMusicShows, {});
  assert.deepStrictEqual(list.body.shows.map((s) => s.printText).sort(), ["", TEXT].sort());
});

test("whole-show update (rename in Archived Shows): keeps the text when not sent, sets it when sent", async () => {
  const s = seed({ printText: TEXT });
  await call(ctl.updateImageMusicShow, { params: { id: String(s._id) }, body: { quizName: "Nytt navn", screens: s.screens } });
  assert.strictEqual(docs[0].printText, TEXT);
  await call(ctl.updateImageMusicShow, { params: { id: String(s._id) }, body: { quizName: "Nytt navn", printText: "Annen" } });
  assert.strictEqual(docs[0].printText, "Annen");
});

test("print-out with a text: the A4 text page comes first (cover + 2 sheets after it), with the logo", async () => {
  const s = seed({ printText: TEXT });
  const r = await call(getImageMusicPdf, { params: { id: String(s._id) } });
  assert.strictEqual(r.headers["Content-Type"], "application/pdf");
  assert.strictEqual(pageCount(r.buffer), 4);
  const without = await call(getImageMusicPdf, { params: { id: String(seed({ quizName: "Uten" })._id) } });
  assert.strictEqual(logoDraws(r.buffer), logoDraws(without.buffer) + 1, "one more logo: at the bottom of the text page");
});

test("REGRESSION: no text, or only spaces and empty lines = the print-out as before (cover + 2 sheets)", async () => {
  for (const printText of [undefined, "", "   \n\n  \r\n\t"]) {
    const s = seed({ quizName: `Q${String(printText).length}`, printText });
    const r = await call(getImageMusicPdf, { params: { id: String(s._id) } });
    assert.strictEqual(pageCount(r.buffer), 3, JSON.stringify(printText));
  }
});

test("a long text flows on to more pages, with the logo at the bottom of each", async () => {
  const long = Array.from({ length: 120 }, (_, i) => `Linje ${i + 1}: litt tekst om hvordan showet brukes.`).join("\n");
  const one = await toBuffer(React.createElement(ImageQuizDoc, { quizName: "Lang", quizForms: [], quizType: "imagemusic", printText: "Kort" }));
  const buf = await toBuffer(React.createElement(ImageQuizDoc, { quizName: "Lang", quizForms: [], quizType: "imagemusic", printText: long }));
  const textPages = pageCount(buf) - 3;
  assert.ok(textPages >= 2, `text pages: ${textPages}`);
  assert.strictEqual(logoDraws(buf) - logoDraws(one), textPages - 1, "a logo on every text page");
});

test("REGRESSION: the BildeQuiz print-out never gets a text page (cover + 2 sheets)", async () => {
  const buf = await toBuffer(React.createElement(ImageQuizDoc, { quizName: "Bilde", quizForms: [], quizType: "image" }));
  assert.strictEqual(pageCount(buf), 3);
  assert.strictEqual(typeof getImageQuizPdf, "function");
});

test("text clean-up: Windows line ends, tabs, spaces at line ends and empty lines at the start/end", () => {
  assert.strictEqual(cleanText("\r\n\r\nLinje 1  \r\n\tLinje 2 \r\n\r\n"), "Linje 1\n    Linje 2");
  assert.strictEqual(cleanText("a\n\nb"), "a\n\nb", "empty lines inside stay");
  assert.strictEqual(cleanText(null), "");
});

test("the PDF has a title (the browser's PDF viewer shows it instead of a random code), like AudioQuiz/VanligQuiz", async () => {
  const title = (buf) => {
    const raw = buf.toString("latin1");
    const ref = raw.match(/\/Title (\d+) 0 R/); // the title is its own object
    return ref ? (raw.match(new RegExp(`\\n${ref[1]} 0 obj\\n\\(([^)]*)\\)`)) || [])[1] : undefined;
  };
  const music = await toBuffer(React.createElement(ImageQuizDoc, { quizName: "Show", quizForms: [], quizType: "imagemusic" }));
  const image = await toBuffer(React.createElement(ImageQuizDoc, { quizName: "Quiz", quizForms: [], quizType: "image" }));
  assert.match(title(music) || "", /BilderMusikk_Show/);
  assert.match(title(image) || "", /BildeQuiz_Quiz/);
});
