// PlainQuiz ("Vanlig Quiz", client 3 Dec 2026): Quiz Name, Info and up to 32 questions
// (Question, Answer, QuizMaster Notes), no media; print-out with 2 x 16 questions.
// `node --test test/*.test.js`. No database: the PlainQuiz model is an in-memory fake.
const test = require("node:test");
const assert = require("node:assert");
const Module = require("module");
const React = require("react");
const { pdf } = require("@react-pdf/renderer");

let docs = [];
let nextId = 1;
const hexId = (n) => n.toString(16).padStart(24, "0");
const copy = (d) => (d == null ? d : JSON.parse(JSON.stringify(d)));
class FakePlainQuiz {
  constructor(d) {
    Object.assign(this, d);
    this._id = hexId(nextId++);
  }
  async save() {
    if (!docs.includes(this)) docs.push(this);
  }
  static matches(doc, q) {
    if (q._id && q._id.$ne !== undefined && String(doc._id) === String(q._id.$ne)) return false;
    if (q.quizName instanceof RegExp) return q.quizName.test(doc.quizName);
    if (q.quizName !== undefined) return doc.quizName === q.quizName;
    return true;
  }
  static findById(id) {
    const d = docs.find((x) => String(x._id) === String(id)) || null;
    const p = Promise.resolve(d);
    p.lean = async () => copy(d);
    return p;
  }
  static async findOne(q) {
    return docs.find((d) => FakePlainQuiz.matches(d, q)) || null;
  }
  static find() {
    const sorted = [...docs].reverse();
    return Object.assign(Promise.resolve(sorted), { sort: async () => sorted });
  }
  static async findByIdAndUpdate(id, upd) {
    const d = docs.find((x) => String(x._id) === String(id));
    if (!d) return null;
    Object.assign(d, copy(upd.$set));
    return d;
  }
  static async findByIdAndDelete(id) {
    const d = docs.find((x) => String(x._id) === String(id));
    docs = docs.filter((x) => x !== d);
    return d || null;
  }
}

const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (/models\/PlainQuiz$/.test(request)) return FakePlainQuiz;
  return origLoad.call(this, request, ...rest);
};
const ctl = require("../controllers/plainQuizController");
const { getPlainQuizPdf } = require("../controllers/pdfController");
const PlainQuizDoc = require("../pdf/PlainQuizDoc");
const AudioQuizDoc = require("../pdf/AudioQuizDoc");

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
const save = (body) => call(ctl.savePlainQuizForm, { body });
const seed = (quizName, pages, extra = {}) => {
  const q = new FakePlainQuiz({ quizName, quizInfo: "", isPublic: false, screens: pages.map((p) => ({ page: p, question: `Q${p}`, answer: `A${p}` })), ...extra });
  docs.push(q);
  return q;
};
test.beforeEach(() => {
  docs = [];
  delete process.env.ACCESS_ENFORCE;
});

// ── save, one page at a time ─────────────────────────────────────────────────
test("first save creates a hidden quiz with page 1 and Info, and returns its id", async () => {
  const r = await save({ page: "1", quizName: " Allmennkunnskap ", quizInfo: " Om alt mulig ", question: "Hva er hovedstaden i Norge?", answer: "Oslo", additionalNotes: "<p>Fra 1814</p>", showId: "" });
  assert.strictEqual(r.code, 200);
  assert.strictEqual(docs.length, 1);
  const q = docs[0];
  assert.strictEqual(r.body.data.id, String(q._id));
  assert.strictEqual(q.quizName, "Allmennkunnskap");
  assert.strictEqual(q.quizInfo, "Om alt mulig");
  assert.strictEqual(q.isPublic, false);
  assert.deepStrictEqual(q.screens, [{ page: 1, question: "Hva er hovedstaden i Norge?", answer: "Oslo", additionalNotes: "<p>Fra 1814</p>" }]);
});

test("only the text fields are stored: media/music fields sent by mistake are dropped", async () => {
  await save({ page: 2, quizName: "Tekst", question: "Q", answer: "A", musicName: "x", mediaFileUrl: "https://bucket/x.jpg", firmNaming: "Music" });
  assert.deepStrictEqual(Object.keys(docs[0].screens[0]).sort(), ["additionalNotes", "answer", "page", "question"]);
});

test("next saves with the id fill the same quiz; saving a page again replaces it (no duplicates); pages stay sorted", async () => {
  const id = (await save({ page: 1, quizName: "Q32", question: "one", answer: "1" })).body.data.id;
  await save({ showId: id, page: 32, quizName: "Q32", question: "last", answer: "32" });
  await save({ showId: id, page: 17, quizName: "Q32", question: "seventeen", answer: "17" });
  await save({ showId: id, page: 17, quizName: "Q32", question: "seventeen (fixed)", answer: "17" });
  assert.strictEqual(docs.length, 1);
  assert.deepStrictEqual(docs[0].screens.map((s) => [s.page, s.question]), [[1, "one"], [17, "seventeen (fixed)"], [32, "last"]]);
});

test("Info is set from page 1 only (other pages never clear it)", async () => {
  const id = (await save({ page: 1, quizName: "Info", quizInfo: "Riktig info", question: "q" })).body.data.id;
  await save({ showId: id, page: 2, quizName: "Info", quizInfo: "", question: "q2" });
  assert.strictEqual(docs[0].quizInfo, "Riktig info");
});

// ── Forfatter (author), client 10 Dec 2026: shown under the answer in the player ──
test("Forfatter: saved (trimmed) from page 1, returned by the save; other pages never change it", async () => {
  const r = await save({ page: 1, quizName: "Forf", quizAuthor: "  Per Olav Asplund ", question: "q", answer: "a" });
  assert.strictEqual(r.body.data.quizAuthor, "Per Olav Asplund");
  assert.strictEqual(docs[0].quizAuthor, "Per Olav Asplund");
  await save({ showId: r.body.data.id, page: 2, quizName: "Forf", quizAuthor: "Someone else", question: "q2", answer: "a2" });
  await save({ showId: r.body.data.id, page: 3, quizName: "Forf", question: "q3", answer: "a3" });
  assert.strictEqual(docs[0].quizAuthor, "Per Olav Asplund");
  await save({ showId: r.body.data.id, page: 1, quizName: "Forf", quizAuthor: "", question: "q", answer: "a" });
  assert.strictEqual(docs[0].quizAuthor, "", "page 1 with an empty box clears it");
});

test("Forfatter: a new quiz without one starts empty; page 1 without the field keeps the old value", async () => {
  const id = (await save({ page: 1, quizName: "Uten", question: "q", answer: "a" })).body.data.id;
  assert.strictEqual(docs[0].quizAuthor, "");
  docs[0].quizAuthor = "Kari";
  await save({ showId: id, page: 1, quizName: "Uten", question: "q", answer: "a" });
  assert.strictEqual(docs[0].quizAuthor, "Kari");
});

test("Forfatter: in the list, the read-one (generator + player) and the update; old quizzes without it read as empty", async () => {
  const q = seed("Med forfatter", [1], { quizAuthor: "Per Olav Asplund" });
  const old = seed("Gammel", [1]);
  delete old.quizAuthor;
  const list = (await call(ctl.getAllPlainQuizzes, {})).body.shows;
  assert.strictEqual(list.find((s) => s.quizName === "Med forfatter").quizAuthor, "Per Olav Asplund");
  assert.strictEqual(list.find((s) => s.quizName === "Gammel").quizAuthor, "");
  const one = (await call(ctl.getPlainQuizById, { params: { id: String(q._id) } })).body;
  assert.strictEqual(one.quizAuthor, "Per Olav Asplund");
  assert.strictEqual((await call(ctl.getPlainQuizById, { params: { id: String(old._id) } })).body.quizAuthor, "");
  await call(ctl.updatePlainQuiz, { params: { id: String(q._id) }, body: { quizName: "Med forfatter", quizAuthor: " Ola ", quizForms: [{ page: 1, question: "a" }] } });
  assert.strictEqual(docs[0].quizAuthor, "Ola");
  await call(ctl.updatePlainQuiz, { params: { id: String(q._id) }, body: { quizName: "Med forfatter", quizForms: [{ page: 1, question: "a" }] } });
  assert.strictEqual(docs[0].quizAuthor, "Ola", "an update without the field keeps it");
});

test("Forfatter: the model has the field (text, trimmed, empty by default)", () => {
  const src = require("fs").readFileSync(require("path").join(__dirname, "..", "models", "PlainQuiz.js"), "utf8");
  assert.match(src, /quizAuthor: \{ type: String, trim: true, default: "" \}/);
});

test("a new Quiz Name renames the same quiz (found by id), questions kept", async () => {
  const q = seed("Gammelt navn", [1, 2, 3]);
  const r = await save({ showId: String(q._id), page: 2, quizName: "Nytt navn", question: "Q2 ny", answer: "A2" });
  assert.strictEqual(r.code, 200);
  assert.strictEqual(docs.length, 1);
  assert.strictEqual(docs[0].quizName, "Nytt navn");
  assert.deepStrictEqual(docs[0].screens.map((s) => s.question), ["Q1", "Q2 ny", "Q3"]);
});

test("a name another quiz has is refused with 409 (rename and new quiz), any letter case", async () => {
  const a = seed("Sommerquiz", [1]);
  const b = seed("Vinterquiz", [1]);
  const renamed = await save({ showId: String(b._id), page: 1, quizName: "SOMMERQUIZ", question: "x" });
  assert.strictEqual(renamed.code, 409);
  assert.strictEqual(String(renamed.body.existingId), String(a._id));
  assert.strictEqual(docs[1].quizName, "Vinterquiz", "nothing saved");
  const fresh = await save({ page: 1, quizName: "sommerquiz", question: "x" });
  assert.strictEqual(fresh.code, 409);
  assert.strictEqual(docs.length, 2);
});

test("keeping its own name is not a clash", async () => {
  const q = seed("Samme", [1]);
  assert.strictEqual((await save({ showId: String(q._id), page: 1, quizName: "Samme", question: "ny" })).code, 200);
});

test("pages 1-32 only, and a Quiz Name is required", async () => {
  for (const page of [0, 33, "abc", "", undefined]) {
    assert.strictEqual((await save({ page, quizName: "X", question: "q" })).code, 400, `page ${page}`);
  }
  assert.strictEqual((await save({ page: 1, quizName: "   ", question: "q" })).code, 400);
  assert.strictEqual(docs.length, 0);
  assert.strictEqual((await save({ page: 32, quizName: "X", question: "q" })).code, 200);
});

test("an id that is not a database id starts a new quiz instead of crashing", async () => {
  const r = await save({ showId: "not-an-id", page: 1, quizName: "Ny", question: "q" });
  assert.strictEqual(r.code, 200);
  assert.strictEqual(docs.length, 1);
});

// ── lists and reads ──────────────────────────────────────────────────────────
test("list: every quiz with id, type, Info, tier, isPublic, sorted questions and a question count", async () => {
  seed("Liste", [3, 1, 2], { quizInfo: "Info her", isPublic: true, accessTier: "demo" });
  docs[0].screens.push({ page: 4, question: "", answer: "" }); // an empty page does not count
  const { body } = await call(ctl.getAllPlainQuizzes, {});
  const s = body.shows[0];
  assert.strictEqual(s.quizType, "plain");
  assert.strictEqual(s.quizInfo, "Info her");
  assert.strictEqual(s.accessTier, "demo");
  assert.strictEqual(s.isPublic, true);
  assert.deepStrictEqual(s.quizForms.map((f) => f.page), [1, 2, 3, 4]);
  assert.strictEqual(s.numberOfScreens, 3);
});

test("list defaults: no tier reads as restricted; a quiz saved without isPublic counts as public", async () => {
  seed("Gammel", [1], { isPublic: undefined });
  const s = (await call(ctl.getAllPlainQuizzes, {})).body.shows[0];
  assert.strictEqual(s.accessTier, "restricted");
  assert.strictEqual(s.isPublic, true);
});

test("with ACCESS_ENFORCE on, the public list has no questions or answers (catalog fields only)", async () => {
  seed("Hemmelig", [1, 2]);
  process.env.ACCESS_ENFORCE = "true";
  const s = (await call(ctl.getAllPlainQuizzes, {})).body.shows[0];
  assert.ok(!JSON.stringify(s).includes("A1"), "no answers");
  assert.strictEqual(s.quizForms, undefined);
  assert.strictEqual(s.numberOfScreens, 2);
  assert.strictEqual(s.quizType, "plain");
});

test("read one: screens for the generator and the player; 404 for a bad or unknown id", async () => {
  const q = seed("En", [2, 1]);
  const r = await call(ctl.getPlainQuizById, { params: { id: String(q._id) } });
  assert.strictEqual(r.code, 200);
  assert.deepStrictEqual(r.body.screens.map((s) => s.page), [1, 2]);
  assert.strictEqual(r.body.quizType, "plain");
  assert.strictEqual((await call(ctl.getPlainQuizById, { params: { id: "nope" } })).code, 404);
  assert.strictEqual((await call(ctl.getPlainQuizById, { params: { id: hexId(999) } })).code, 404);
});

// ── update (table view) and delete ───────────────────────────────────────────
test("update: whole quiz at once, pages 1-32 only, one screen per page, 409 on a taken name", async () => {
  const q = seed("Tabell", [1]);
  seed("Opptatt", [1]);
  const forms = [{ page: 2, question: "b" }, { page: 1, question: "a" }, { page: 33, question: "too far" }, { page: 2, question: "b2" }, null];
  const r = await call(ctl.updatePlainQuiz, { params: { id: String(q._id) }, body: { quizName: "Tabell 2", quizInfo: "ny info", quizForms: forms } });
  assert.strictEqual(r.code, 200);
  assert.deepStrictEqual(docs[0].screens.map((s) => [s.page, s.question]), [[1, "a"], [2, "b2"]]);
  assert.strictEqual(docs[0].quizName, "Tabell 2");
  assert.strictEqual(docs[0].quizInfo, "ny info");
  const clash = await call(ctl.updatePlainQuiz, { params: { id: String(q._id) }, body: { quizName: "opptatt", quizForms: [] } });
  assert.strictEqual(clash.code, 409);
  assert.strictEqual((await call(ctl.updatePlainQuiz, { params: { id: String(q._id) }, body: { quizName: "x" } })).code, 400);
});

test("delete: removes the quiz; 404 for a bad or unknown id", async () => {
  const q = seed("Slett", [1]);
  assert.strictEqual((await call(ctl.deletePlainQuiz, { params: { id: "bad" } })).code, 404);
  assert.strictEqual((await call(ctl.deletePlainQuiz, { params: { id: String(q._id) } })).code, 200);
  assert.strictEqual(docs.length, 0);
  assert.strictEqual((await call(ctl.deletePlainQuiz, { params: { id: String(q._id) } })).code, 404);
});

// ── print-out ────────────────────────────────────────────────────────────────
const toBuffer = async (doc) => {
  const stream = await pdf(doc).toBuffer();
  const chunks = [];
  await new Promise((ok, fail) => { stream.on("data", (c) => chunks.push(c)); stream.on("end", ok); stream.on("error", fail); });
  return Buffer.concat(chunks);
};
const pageCount = (buf) => (buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;
const forms = (n) => Array.from({ length: n }, (_, i) => ({ question: `Spørsmål ${i + 1}`, answer: `Svar ${i + 1}` }));

test("print-out: 16 questions = title + 1 answer sheet + 1 answer key; 17-32 = title + 2 + 2 (2 x 16)", async () => {
  assert.strictEqual(PlainQuizDoc.sheetCount(forms(16)), 1);
  assert.strictEqual(PlainQuizDoc.sheetCount(forms(17)), 2);
  assert.strictEqual(PlainQuizDoc.sheetCount(forms(32)), 2);
  assert.strictEqual(PlainQuizDoc.sheetCount([]), 1);
  const sparse = []; sparse[20] = { question: "bare nr 21" };
  assert.strictEqual(PlainQuizDoc.sheetCount(sparse), 2);
  assert.strictEqual(pageCount(await toBuffer(React.createElement(PlainQuizDoc, { quizName: "Seksten", quizForms: forms(16) }))), 3);
  assert.strictEqual(pageCount(await toBuffer(React.createElement(PlainQuizDoc, { quizName: "Trettito", quizForms: forms(32) }))), 5);
});

test("print-out route: 404 for an unknown quiz; a PDF named VanligQuiz_<name> for a saved one (logo included)", async () => {
  assert.strictEqual((await call(getPlainQuizPdf, { params: { id: "x" } })).code, 404);
  const q = seed("Fredagsquiz", Array.from({ length: 20 }, (_, i) => i + 1));
  const r = await call(getPlainQuizPdf, { params: { id: String(q._id) } });
  assert.strictEqual(r.headers["Content-Type"], "application/pdf");
  assert.match(r.headers["Content-Disposition"], /VanligQuiz_Fredagsquiz\.pdf/);
  assert.strictEqual(pageCount(r.buffer), 5);
  assert.match(r.buffer.toString("latin1"), /\/Subtype\s*\/Image/);
});

test("REGRESSION: the AudioQuiz print-out is still title + 1 answer sheet + 1 answer key", async () => {
  assert.strictEqual(pageCount(await toBuffer(React.createElement(AudioQuizDoc, { quizName: "Audio", quizForms: forms(16) }))), 3);
});
