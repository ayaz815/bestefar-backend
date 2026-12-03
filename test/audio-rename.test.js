// AudioQuiz save-form: a saved quiz is found by its id, so changing the Quiz
// Name renames it instead of starting a new copy (client, 3 Dec 2026:
// "If I edit (change) the Quiz name here - it still keep the old one all over").
// `node --test test/*.test.js`. No database: the Quiz model is an in-memory fake.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const Module = require("module");

// saveForm also writes a legacy content.json next to the repo in dev; keep that file as it was.
const contentJson = path.resolve(__dirname, "../../html/data/content/content.json");
const contentBefore = fs.existsSync(contentJson) ? fs.readFileSync(contentJson) : null;
test.after(() => {
  if (contentBefore !== null) fs.writeFileSync(contentJson, contentBefore);
});

let docs = [];
let nextId = 1;
const hexId = (n) => n.toString(16).padStart(24, "0");
class FakeQuiz {
  constructor(d) {
    Object.assign(this, d);
    this._id = hexId(nextId++);
  }
  async save() {
    if (!docs.includes(this)) docs.push(this);
  }
  toJSON() {
    const { ...plain } = this;
    return plain;
  }
  static matches(doc, q) {
    if (q._id && q._id.$ne !== undefined && String(doc._id) === String(q._id.$ne)) return false;
    if (q.quizName instanceof RegExp) return q.quizName.test(doc.quizName);
    if (q.quizName !== undefined) return doc.quizName === q.quizName;
    return true;
  }
  static async findById(id) {
    return docs.find((d) => String(d._id) === String(id)) || null;
  }
  static async findOne(q) {
    return docs.find((d) => FakeQuiz.matches(d, q)) || null;
  }
}

const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (request === "../models/Form") return FakeQuiz;
  return origLoad.call(this, request, ...rest);
};
const { saveForm } = require("../controllers/formController.js");

const save = async (body) => {
  let out;
  const res = {
    status(c) { this.code = c; return this; },
    json(b) { out = { code: this.code, body: b }; },
  };
  await saveForm({ body }, res);
  return out;
};
const seed = (quizName, pages) => {
  const q = new FakeQuiz({ quizName, isPublic: true, screens: pages.map((p) => ({ page: p, question: `Q${p}` })) });
  docs.push(q);
  return q;
};
test.beforeEach(() => {
  docs = [];
});

test("renaming a saved quiz renames it: same quiz, no new copy", async () => {
  const q = seed("Godlåter fra gamledager", [1, 2, 3]);
  const out = await save({ showId: String(q._id), page: "1", quizName: "Godlåter fra gamledager I", question: "Ny?" });
  assert.strictEqual(out.code, 200, JSON.stringify(out.body));
  assert.strictEqual(docs.length, 1, "no second quiz");
  assert.strictEqual(docs[0].quizName, "Godlåter fra gamledager I");
  assert.strictEqual(docs[0].screens.length, 3, "the other pages are kept");
  assert.strictEqual(docs[0].screens[0].question, "Ny?");
  assert.strictEqual(out.body.data.id, String(q._id));
});

test("a later page saved under the new name still goes to the same quiz", async () => {
  const q = seed("Gamle navnet", [1, 2]);
  await save({ showId: String(q._id), page: "1", quizName: "Nytt navn" });
  const out = await save({ showId: String(q._id), page: "2", quizName: "Nytt navn", question: "Q2 ny" });
  assert.strictEqual(out.code, 200);
  assert.strictEqual(docs.length, 1);
  assert.strictEqual(docs[0].screens[1].question, "Q2 ny");
});

test("renaming to another quiz's name is refused (409) and changes nothing", async () => {
  const a = seed("Quiz A", [1]);
  seed("Quiz B", [1]);
  const out = await save({ showId: String(a._id), page: "1", quizName: "quiz b", question: "X" });
  assert.strictEqual(out.code, 409);
  assert.match(out.body.error, /already exists/);
  assert.strictEqual(a.quizName, "Quiz A");
  assert.strictEqual(a.screens[0].question, "Q1");
});

test("changing only the case of its own name is allowed", async () => {
  const a = seed("quiz a", [1]);
  const out = await save({ showId: String(a._id), page: "1", quizName: "Quiz A" });
  assert.strictEqual(out.code, 200);
  assert.strictEqual(a.quizName, "Quiz A");
});

test("regression: without an id a quiz is still found by name (old flow)", async () => {
  const a = seed("Uten id", [1, 2]);
  const out = await save({ page: "2", quizName: "Uten id", question: "Q2 ny" });
  assert.strictEqual(out.code, 200);
  assert.strictEqual(docs.length, 1);
  assert.strictEqual(a.screens[1].question, "Q2 ny");
});

test("regression: an unknown or broken id falls back to the name", async () => {
  const a = seed("Navn", [1]);
  for (const showId of ["", "not-an-id", hexId(999)]) {
    const out = await save({ showId, page: "1", quizName: "Navn", question: showId || "tom" });
    assert.strictEqual(out.code, 200, showId);
  }
  assert.strictEqual(docs.length, 1);
  assert.strictEqual(a.screens[0].question, hexId(999));
});

test("a brand-new quiz gets its id back, so the generator can send it next time", async () => {
  const out = await save({ page: "1", quizName: "Helt ny" });
  assert.strictEqual(out.code, 200);
  assert.strictEqual(docs.length, 1);
  assert.strictEqual(out.body.data.id, String(docs[0]._id));
  assert.strictEqual(out.body.data.quizName, "Helt ny");
});
