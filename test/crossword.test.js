// Kryssord (client 28 Dec 2026: "an option in all catalogs; printed for the tables, plus a
// big-screen version with all the correct words"). `node --test test/*.test.js`.
// No database: CrosswordShow is an in-memory fake. The crosswords in fixtures/crosswords.json
// were built from scratch by the generator's builder (16 words, 50 words, Æ Ø Å).
const test = require("node:test");
const assert = require("node:assert");
const Module = require("module");
const React = require("react");
const FIX = require("./fixtures/crosswords.json");

let docs = [];
let nextId = 1;
const hexId = (n) => n.toString(16).padStart(24, "0");
const copy = (d) => (d == null ? d : JSON.parse(JSON.stringify(d)));
const matches = (d, q) => {
  if (q._id && q._id.$ne !== undefined && String(d._id) === String(q._id.$ne)) return false;
  return q.quizName && q.quizName.$regex ? q.quizName.$regex.test(d.quizName) : true;
};
class FakeCrossword {
  constructor(d) {
    Object.assign(this, d);
    this._id = this._id || hexId(nextId++);
    this.createdAt = this.createdAt || new Date(2026, 11, nextId).toISOString();
    this.updatedAt = this.createdAt;
  }
  static async create(d) {
    const doc = new FakeCrossword(copy(d));
    docs.push(doc);
    return doc;
  }
  static async findOne(q) {
    return docs.find((d) => matches(d, q)) || null;
  }
  static findById(id) {
    const d = docs.find((x) => String(x._id) === String(id)) || null;
    const p = Promise.resolve(d);
    p.lean = async () => copy(d);
    return p;
  }
  static async findByIdAndUpdate(id, upd) {
    const d = docs.find((x) => String(x._id) === String(id));
    if (!d) return null;
    Object.assign(d, copy(upd.$set));
    return d;
  }
  static async findByIdAndDelete(id) {
    const i = docs.findIndex((x) => String(x._id) === String(id));
    return i < 0 ? null : docs.splice(i, 1)[0];
  }
  static find() {
    const list = [...docs];
    return { sort: () => ({ select: async () => list }) };
  }
}
const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (/models\/CrosswordShow$/.test(request)) return FakeCrossword;
  return origLoad.call(this, request, ...rest);
};
const ctl = require("../controllers/crosswordController");
const { getCrosswordPdf } = require("../controllers/pdfController");
const { CrosswordPDFDocument, cellSize, pageLayout, clueLines, answerBelow, wholeWords } = require("../pdf/CrosswordDoc");
const { cleanCrossword, playShape, trimGrid } = require("../utils/crossword");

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
const withEnv = async (vars, fn) => {
  const old = {};
  for (const k of Object.keys(vars)) { old[k] = process.env[k]; process.env[k] = vars[k]; }
  try { return await fn(); } finally { for (const k of Object.keys(vars)) { if (old[k] === undefined) delete process.env[k]; else process.env[k] = old[k]; } }
};
const body = (fx, extra = {}) => ({ ...copy(fx), ...extra });
const create = (b) => call(ctl.createCrossword, { body: b });
const pageCount = (buf) => (buf.toString("latin1").match(/\/Type\s*\/Page[^s]/g) || []).length;

// All text in the PDF's React tree (the components are plain functions, so they can be expanded).
const texts = (el, out = []) => {
  if (el == null || el === false || el === true) return out;
  if (typeof el === "string" || typeof el === "number") { out.push(String(el)); return out; }
  if (Array.isArray(el)) { el.forEach((x) => texts(x, out)); return out; }
  if (typeof el.type === "function") return texts(el.type(el.props), out);
  return texts(el.props?.children, out);
};
// The letters drawn in the grid: Text whose single child is one letter and whose size is a square's.
const gridLetters = (el, out = []) => {
  if (!el || typeof el !== "object") return out;
  if (Array.isArray(el)) { el.forEach((x) => gridLetters(x, out)); return out; }
  if (typeof el.type === "function") return gridLetters(el.type(el.props), out);
  const kids = el.props?.children;
  if (typeof kids === "string" && /^\p{L}$/u.test(kids) && el.props?.style?.textAlign === "center") out.push(kids);
  React.Children.forEach(kids, (k) => gridLetters(k, out));
  return out;
};
const pages = (puzzle, part) => {
  const doc = CrosswordPDFDocument({ puzzle, part });
  return React.Children.toArray(doc.props.children);
};

test.beforeEach(() => {
  docs = [];
});

// ── saving (generator) ─────────────────────────────────────────────────────

test("create: the builder's crossword is saved at its real size, with rows/cols, and starts unpublished", async () => {
  for (const fx of [FIX.jul, FIX.big, FIX.aeoa]) {
    const r = await create(body(fx, { isPublic: true, hacker: "x" }));
    assert.strictEqual(r.code, 201, JSON.stringify(r.body));
    const d = docs[docs.length - 1];
    assert.deepStrictEqual(d.grid, fx.grid);
    assert.deepStrictEqual([d.rows, d.cols, d.gridSize, d.totalWords], [fx.rows, fx.cols, Math.max(fx.rows, fx.cols), fx.placedWords.length]);
    assert.strictEqual(d.isPublic, false, "publishing goes through /api/visibility only");
    assert.strictEqual(d.hacker, undefined, "unknown fields are dropped");
    assert.strictEqual(d.quizType, "crossword");
    assert.strictEqual(r.body.data.id, String(d._id));
  }
});

test("REGRESSION (old bug): gridSize was dropped on create, so a 13x13 was stored as 11 and printed cut off", async () => {
  await create(body(FIX.jul));
  assert.strictEqual(docs[0].gridSize, 12);
});

test("create: an old-style 15x15 grid (real size in gridSize, '' for empty squares) is trimmed and cleaned", async () => {
  const padded = Array.from({ length: 15 }, (_, r) => Array.from({ length: 15 }, (_, c) => FIX.aeoa.grid[r]?.[c] ?? (r < 11 && c < 11 ? "" : null)));
  const b = { ...body(FIX.aeoa), grid: padded, gridSize: 10 };
  delete b.rows;
  delete b.cols;
  const r = await create(b);
  assert.strictEqual(r.code, 201, JSON.stringify(r.body));
  assert.deepStrictEqual(docs[0].grid, FIX.aeoa.grid);
  assert.deepStrictEqual([docs[0].rows, docs[0].cols], [10, 10]);
});

test("create/update refuse a crossword whose words are not in its grid, bad squares, too big, too many words", async () => {
  const bad = [
    [{ ...body(FIX.jul), quizName: " " }, /quizName required/],
    [{ ...body(FIX.jul), placedWords: undefined }, /go together/],
    [{ ...body(FIX.jul), grid: "nope" }, /rows of squares/],
    [{ ...body(FIX.jul), grid: FIX.jul.grid.map((l, r) => (r === 0 ? l.map((ch) => (ch ? "AB" : ch)) : l)) }, /one letter/],
    [{ ...body(FIX.jul), grid: Array.from({ length: 26 }, () => Array(26).fill(null)), rows: 26, cols: 26 }, /larger than 25/],
    [{ ...body(FIX.jul), placedWords: FIX.jul.placedWords.map((p, i) => (i === 0 ? { ...p, word: "FEIL" + p.word.slice(4) } : p)) }, /is not in the grid/],
    [{ ...body(FIX.jul), placedWords: FIX.jul.placedWords.map((p, i) => (i === 0 ? { ...p, direction: "diagonal" } : p)) }, /bad word/],
    [{ ...body(FIX.jul), placedWords: FIX.jul.placedWords.map((p, i) => (i === 0 ? { ...p, number: 0 } : p)) }, /bad word/],
    [{ ...body(FIX.big), placedWords: [...FIX.big.placedWords, FIX.big.placedWords[0]] }, /at most 50/],
  ];
  for (const [b, msg] of bad) {
    const r = await create(b);
    assert.strictEqual(r.code, 400, `${msg}: ${JSON.stringify(r.body)}`);
    assert.match(r.body.message, msg);
  }
  assert.strictEqual(docs.length, 0, "nothing saved");
  await create(body(FIX.jul));
  const u = await call(ctl.updateCrossword, { params: { id: String(docs[0]._id) }, body: { ...body(FIX.jul), grid: [["Q"]] } });
  assert.strictEqual(u.code, 400);
  assert.deepStrictEqual(docs[0].grid, FIX.jul.grid, "the saved one is untouched");
});

test("lowercase / decomposed letters in a word are matched against the grid (Æ Ø Å)", () => {
  const p = FIX.aeoa.placedWords.find((w) => w.word.includes("Å"));
  const { data, error } = cleanCrossword(
    { quizName: "x", grid: FIX.aeoa.grid, placedWords: FIX.aeoa.placedWords.map((w) => (w === p ? { ...w, word: w.word.toLowerCase().replace("å", "å") } : w)) },
    { requireName: true }
  );
  assert.strictEqual(error, undefined);
  assert.ok(data.placedWords.some((w) => w.word === p.word));
});

test("names are unique (any case), like the other quiz types: 409 on create and on renaming", async () => {
  await create(body(FIX.jul));
  const again = await create(body(FIX.aeoa, { quizName: "JULEKRYSS" }));
  assert.strictEqual(again.code, 409);
  assert.match(again.body.message, /finnes allerede/);
  assert.strictEqual(again.body.existingId, docs[0]._id);
  await create(body(FIX.aeoa));
  const rename = await call(ctl.updateCrossword, { params: { id: String(docs[1]._id) }, body: { quizName: "julekryss" } });
  assert.strictEqual(rename.code, 409);
  const self = await call(ctl.updateCrossword, { params: { id: String(docs[0]._id) }, body: { quizName: "Julekryss" } });
  assert.strictEqual(self.code, 200, "saving under its own name is fine");
});

test("update: a name-only save keeps the grid; isPublic and unknown fields in the body are ignored; 404 for an unknown id", async () => {
  await create(body(FIX.jul));
  const id = String(docs[0]._id);
  const r = await call(ctl.updateCrossword, { params: { id }, body: { quizName: "Nytt navn", isPublic: true, _id: "x" } });
  assert.strictEqual(r.code, 200);
  assert.strictEqual(docs[0].quizName, "Nytt navn");
  assert.deepStrictEqual(docs[0].grid, FIX.jul.grid);
  assert.strictEqual(docs[0].isPublic, false);
  assert.strictEqual(String(docs[0]._id), id);
  const regen = await call(ctl.updateCrossword, { params: { id }, body: body(FIX.aeoa, { quizName: "Nytt navn" }) });
  assert.strictEqual(regen.code, 200);
  assert.deepStrictEqual([docs[0].rows, docs[0].totalWords], [10, 10]);
  const missing = await call(ctl.updateCrossword, { params: { id: hexId(999) }, body: { quizName: "x" } });
  assert.strictEqual(missing.code, 404);
});

// ── public list, player, print-out ─────────────────────────────────────────

test("REGRESSION (old bug): the public list carried every answer and clue; now names and counts only", async () => {
  await create(body(FIX.jul));
  docs.push(new FakeCrossword({ quizName: "Gammelt", placedWords: FIX.aeoa.placedWords, grid: FIX.aeoa.grid })); // old: no totalWords, no isPublic
  const r = await call(ctl.getAllCrosswords, {});
  const json = JSON.stringify(r.body);
  for (const w of [...FIX.jul.placedWords, ...FIX.aeoa.placedWords]) assert.ok(!json.includes(`"${w.word}"`), w.word);
  assert.ok(!json.includes("Høytid i desember"), "no clues");
  const byName = Object.fromEntries(r.body.data.map((d) => [d.quizName, d]));
  assert.deepStrictEqual([byName.Julekryss.totalWords, byName.Julekryss.isPublic], [16, false]);
  assert.deepStrictEqual([byName.Gammelt.totalWords, byName.Gammelt.isPublic], [10, true], "old crossword: counted, public as before");
  assert.ok(byName.Julekryss.id && byName.Julekryss.rows === 12);
});

test("player route: published crosswords only, at their real size, words in clue order; 404 otherwise", async () => {
  await create(body(FIX.jul));
  const id = String(docs[0]._id);
  assert.strictEqual((await call(ctl.getPlayCrossword, { params: { id } })).code, 404, "not published yet");
  docs[0].isPublic = true;
  const r = await call(ctl.getPlayCrossword, { params: { id } });
  assert.strictEqual(r.code, 200);
  const d = r.body.data;
  assert.deepStrictEqual([d.id, d.quizName, d.rows, d.cols], [id, "Julekryss", 12, 12]);
  assert.deepStrictEqual(d.grid, FIX.jul.grid);
  assert.deepStrictEqual(d.placedWords.map((p) => p.number), [...d.placedWords.map((p) => p.number)].sort((a, b) => a - b));
  assert.deepStrictEqual(Object.keys(d.placedWords[0]).sort(), ["clue", "col", "direction", "number", "row", "word"]);
  assert.ok(d.updatedAt, "the player keys saved progress on it");
  for (const id2 of ["nope", hexId(999), "<script>"]) assert.strictEqual((await call(ctl.getPlayCrossword, { params: { id: id2 } })).code, 404);
});

test("player route: an old saved crossword (15x15, '' squares, no isPublic) plays at its real size", async () => {
  const grid = Array.from({ length: 15 }, (_, r) => Array.from({ length: 15 }, (_, c) => FIX.aeoa.grid[r]?.[c] ?? (r < 11 && c < 11 ? "" : null)));
  docs.push(new FakeCrossword({ quizName: "Norge", grid, gridSize: 11, placedWords: FIX.aeoa.placedWords }));
  const d = (await call(ctl.getPlayCrossword, { params: { id: String(docs[0]._id) } })).body.data;
  assert.deepStrictEqual([d.rows, d.cols], [11, 11]);
  assert.ok(d.grid.flat().every((ch) => ch === null || /^\p{L}$/u.test(ch)), "no '' squares");
  assert.deepStrictEqual(trimGrid({ grid, gridSize: { rows: 11, cols: 11 } }).length, 11);
});

test("print-out: published = 2 pages (players + answer key) by default; ?part=blank / solution = 1 page each", async () => {
  await create(body(FIX.jul));
  docs[0].isPublic = true;
  const id = String(docs[0]._id);
  const both = await call(getCrosswordPdf, { params: { id } });
  assert.strictEqual(both.headers["Content-Type"], "application/pdf");
  assert.strictEqual(pageCount(both.buffer), 2);
  assert.match(both.headers["Content-Disposition"], /Kryssord_Julekryss\.pdf/);
  assert.match(both.buffer.toString("latin1"), /Kryssord_Julekryss/, "PDF title");
  assert.strictEqual(pageCount((await call(getCrosswordPdf, { params: { id }, query: { part: "blank" } })).buffer), 1);
  const sol = await call(getCrosswordPdf, { params: { id }, query: { part: "solution" } });
  assert.strictEqual(pageCount(sol.buffer), 1);
  assert.match(sol.headers["Content-Disposition"], /Kryssord_fasit_Julekryss/);
  assert.strictEqual(pageCount((await call(getCrosswordPdf, { params: { id }, query: { part: "junk" } })).buffer), 2);
});

test("print-out of an unpublished crossword: the generator gets it; with access control on, only after login", async () => {
  await create(body(FIX.jul));
  const id = String(docs[0]._id);
  assert.strictEqual((await call(getCrosswordPdf, { params: { id } })).headers["Content-Type"], "application/pdf");
  await withEnv({ ACCESS_ENFORCE: "true", ACCESS_TOKEN_SECRET: "s" }, async () => {
    assert.strictEqual((await call(getCrosswordPdf, { params: { id } })).code, 401);
    docs[0].isPublic = true;
    assert.strictEqual((await call(getCrosswordPdf, { params: { id } })).headers["Content-Type"], "application/pdf", "published: open");
  });
  assert.strictEqual((await call(getCrosswordPdf, { params: { id: "nope" } })).code, 404);
});

test("players' page: no answers anywhere, every clue with its word length; answer key: the grid filled in and each answer", () => {
  const [blank, solution] = pages(FIX.jul, "both");
  const blankText = texts(blank).join(" ");
  assert.deepStrictEqual(gridLetters(blank), [], "no letters in the players' grid");
  for (const w of FIX.jul.placedWords) {
    assert.ok(!new RegExp(`\\b${w.word}\\b`).test(blankText), `answer ${w.word} on the players' page`);
    assert.ok(blankText.includes(`${w.clue} `) && blankText.includes(`(${[...w.word].length})`), w.clue);
  }
  assert.ok(blankText.includes("Vannrett") && blankText.includes("Loddrett") && blankText.includes("Gruppe:") && blankText.includes("Dato:"));
  const letters = FIX.jul.grid.flat().filter(Boolean).length;
  assert.strictEqual(gridLetters(solution).length, letters, "every letter square filled on the answer key");
  const solText = texts(solution).join(" ");
  assert.ok(solText.includes("FASIT"));
  for (const w of FIX.jul.placedWords) assert.ok(texts(solution).includes(w.word), w.word);
});

test("REGRESSION (old bug): an empty clue printed the answer as the clue; now '(mangler ledetråd)'", () => {
  const empty = FIX.big.placedWords.find((w) => !w.clue);
  assert.ok(empty, "the 50-word fixture has one empty clue");
  const blankText = texts(pages(FIX.big, "blank")[0]);
  assert.ok(blankText.includes("(mangler ledetråd) "));
  assert.ok(!blankText.includes(empty.word), empty.word);
  for (const w of FIX.aeoa.placedWords) assert.ok(!texts(pages(FIX.aeoa, "blank")[0]).join(" ").includes(w.word), w.word);
});

test("Æ Ø Å print as letters; 50 words: every clue printed, the clue list continues on the next page", async () => {
  const solution = pages(FIX.aeoa, "solution")[0];
  const letters = gridLetters(solution);
  for (const ch of ["Æ", "Ø", "Å"]) assert.ok(letters.includes(ch), ch);
  const blankText = texts(pages(FIX.big, "blank")[0]);
  assert.strictEqual(blankText.filter((t) => /^\d+\.$/.test(t)).length, 50, "50 clue numbers");
  await create(body(FIX.big));
  docs[0].isPublic = true;
  const buf = (await call(getCrosswordPdf, { params: { id: String(docs[0]._id) }, query: { part: "blank" } })).buffer;
  assert.ok(pageCount(buf) >= 2, `${pageCount(buf)} pages`);
});

test("square size: as big as the page allows (max 12 mm), never tiny; big grids keep 8 mm and move clues over", () => {
  assert.strictEqual(cellSize(12, 12, 16), 34, "16 words: 12 mm squares and the clues still fit");
  assert.ok(cellSize(23, 23, 50) >= 22, `50 words: ${cellSize(23, 23, 50)} pt`);
  assert.ok(cellSize(25, 25, 50) >= 16);
  assert.ok(cellSize(3, 25, 5) <= Math.floor(523 / 25));
  for (let n = 2; n <= 25; n++) assert.ok(cellSize(n, n, 30) * n <= 523, `${n}x${n} fits the width`);
});

test("playShape and the print-out ignore '' and padding in old grids", () => {
  const shape = playShape({ quizName: "x", grid: [["A", ""], [null, "B"]], placedWords: [] });
  assert.deepStrictEqual(shape.grid, [["A", null], [null, "B"]]);
  assert.deepStrictEqual(gridLetters(pages({ quizName: "x", grid: [["O", "S", ""]], placedWords: [{ word: "OS", row: 0, col: 0, direction: "across", number: 1 }] }, "solution")[0]), ["O", "S"]);
});

// what a page draws: its square size and its clue text size(s)
const drawn = (pg) => {
  let cell = 0;
  const clueSizes = new Set();
  const walk = (el) => {
    if (!el || typeof el !== "object") return;
    if (Array.isArray(el)) return el.forEach(walk);
    if (typeof el.type === "function") return walk(el.type(el.props));
    const st = [].concat(el.props?.style || []);
    if (!cell && el.props?.style?.borderRightWidth === 1 && el.props.style.width) cell = el.props.style.width;
    if (st.some((x) => x && x.lineHeight === 1.3)) st.forEach((x) => x && x.fontSize && clueSizes.add(x.fontSize));
    React.Children.forEach(el.props?.children, walk);
  };
  walk(pg);
  return { cell, clue: [...clueSizes] };
};
const printed = async (fx, part) => {
  docs = [];
  await create(body(fx));
  docs[0].isPublic = true;
  return pageCount((await call(getCrosswordPdf, { params: { id: String(docs[0]._id) }, query: { part } })).buffer);
};

test("REGRESSION (30 Dec 2026, first crossword made on live): 22 words with long clues = ONE players' sheet, not a 2nd sheet with 2 clues", async () => {
  const fx = FIX.norge; // "På kryss og tvers av Norge", 17 x 17, built by the new generator on live
  assert.strictEqual(fx.placedWords.length, 22);
  assert.strictEqual(await printed(fx, "blank"), 1, "players' print-out on one sheet");
  const cell = cellSize(fx.rows, fx.cols, fx.placedWords);
  assert.ok(cell >= 20 && cell * fx.cols <= 523, `${cell} pt squares (at least 7 mm)`);
  assert.strictEqual(drawn(pages(fx, "blank")[0]).cell, cell, "the players' page draws the planned squares");
});

test("REGRESSION (30 Dec 2026, both live crosswords): the answer key put its last answer alone on a 3rd sheet; now players + answer key = 2 sheets", async () => {
  for (const fx of [FIX.norge, FIX.ung]) {
    assert.strictEqual(await printed(fx, "solution"), 1, `${fx.quizName}: answer key on one sheet`);
    assert.strictEqual(await printed(fx, "both"), 2, `${fx.quizName}: what the quizmaster prints`);
    // the answer key is planned on its own (its clues wrap more); its squares may be smaller,
    // never the players' squares smaller for its sake
    const [players, key] = pages(fx, "both").map(drawn);
    const plan = pageLayout(fx.rows, fx.cols, fx.placedWords, true);
    assert.deepStrictEqual(key, { cell: plan.cell, clue: [plan.size] });
    assert.ok(key.cell >= 16 && key.cell <= players.cell, `${key.cell} pt answer-key squares`);
    assert.strictEqual(players.cell, cellSize(fx.rows, fx.cols, fx.placedWords));
  }
});

test("the page plan matches the real print-out, for every test crossword: one sheet when it fits, else the grid on one sheet and the clues on the next", async () => {
  for (const [key, fx] of Object.entries(FIX)) {
    for (const part of ["blank", "solution"]) {
      const plan = pageLayout(fx.rows, fx.cols, fx.placedWords, part === "solution");
      assert.strictEqual(await printed(fx, part), plan.oneSheet ? 1 : 2, `${key} ${part}`);
    }
  }
  // the 36-word and smaller crosswords with a grid up to 20 rows all fit one sheet
  for (const key of ["jul", "aeoa", "norge", "ung", "vaer", "snipp", "toner"]) assert.ok(pageLayout(FIX[key].rows, FIX[key].cols, FIX[key].placedWords).oneSheet, key);
});

// Every Text of the clue lists on a page (with its props).
const clueTexts = (el, out = []) => {
  if (!el || typeof el !== "object") return out;
  if (Array.isArray(el)) { el.forEach((x) => clueTexts(x, out)); return out; }
  if (typeof el.type === "function") return clueTexts(el.type(el.props), out);
  const st = [].concat(el.props?.style || []);
  if (st.some((x) => x && x.lineHeight === 1.3)) out.push(el);
  React.Children.forEach(el.props?.children, (k) => clueTexts(k, out));
  return out;
};

test("REGRESSION (31 Dec 2026, 10 new crosswords): Norwegian words are not split by English rules (\"Teskjek-jerringa\"); only a word too long for any column may be", () => {
  assert.deepStrictEqual(wholeWords("Teskjekjerringa"), ["Teskjekjerringa"]);
  assert.deepStrictEqual(wholeWords("Kvitebjørnkongvalemon"), ["Kvitebjørnkongvalemon"], "21 letters: still whole");
  const long = "Æ".repeat(30);
  assert.ok(wholeWords(long).length > 1 && wholeWords(long).join("") === long, "30 letters: split, nothing lost");
  for (const part of ["blank", "solution"]) {
    const list = pages(FIX.toner, part).flatMap((pg) => clueTexts(pg));
    assert.ok(list.length >= FIX.toner.placedWords.length);
    assert.ok(list.every((t) => t.props.hyphenationCallback === wholeWords), `${part}: every clue keeps whole words`);
  }
});

test("REGRESSION (31 Dec 2026, 10 new crosswords): too big for one sheet = the grid alone on sheet 1 (bigger squares), ALL the clues together on sheet 2 with the same heading", async () => {
  for (const key of ["hvem", "hytta"]) {
    const fx = FIX[key]; // 30 words in a 22 x 20 grid; 40 words in 23 x 23
    for (const part of ["blank", "solution"]) {
      const plan = pageLayout(fx.rows, fx.cols, fx.placedWords, part === "solution");
      assert.strictEqual(plan.oneSheet, false, `${key} ${part}`);
      assert.strictEqual(plan.cell, Math.min(34, Math.floor(523 / fx.cols), Math.floor((842 - 72 - 18 - 62 - 20) / fx.rows)), "squares as big as sheet 1 allows");
      assert.strictEqual(await printed(fx, part), 2, `${key} ${part}: 2 sheets`);
      // the clue block starts a new page and repeats the heading (name; FASIT on the answer key)
      const page = CrosswordPDFDocument({ puzzle: fx, part }).props.children.filter(Boolean)[0];
      const kids = React.Children.toArray(page.type(page.props).props.children);
      const block = kids.find((k) => k?.props?.break === true);
      assert.ok(block, "the clues start on sheet 2");
      const words = texts(block);
      assert.ok(words.includes(fx.quizName), "heading on sheet 2");
      assert.strictEqual(words.includes("FASIT"), part === "solution");
      for (const w of fx.placedWords) assert.ok(words.some((t) => t.includes(w.clue)), `${w.word}: clue on sheet 2`);
    }
  }
  // one sheet when it fits: no break
  const page = CrosswordPDFDocument({ puzzle: FIX.norge, part: "blank" }).props.children.filter(Boolean)[0];
  assert.ok(!React.Children.toArray(page.type(page.props).props.children).some((k) => k?.props?.break === true));
});

test("REGRESSION (31 Dec 2026, 10 new crosswords): a long answer on the answer key goes under its clue, not beside it in a strip one word wide", () => {
  const fx = FIX.snipp; // KVITEBJØRNKONGVALEMON (21 letters)
  const long = fx.placedWords.find((w) => w.word === "KVITEBJØRNKONGVALEMON");
  const short = fx.placedWords.find((w) => w.word === "TROLL");
  assert.ok(answerBelow(long, 12) && !answerBelow(short, 12));
  // under the clue: the clue gets the whole column, plus one line for the answer
  assert.strictEqual(clueLines(long, 12, true), clueLines(long, 12) + 1);
  assert.ok(clueLines(short, 12, true) >= clueLines(short, 12));
  const sol = pages(fx, "solution")[0];
  const items = [];
  const find = (el) => {
    if (!el || typeof el !== "object") return;
    if (Array.isArray(el)) return el.forEach(find);
    if (typeof el.type === "function") return find(el.type(el.props));
    if (el.props?.wrap === false) items.push(el);
    React.Children.forEach(el.props?.children, find);
  };
  find(sol);
  const item = (word) => items.find((it) => texts(it).includes(word));
  // long: [number, column(clue, answer)]; short: [number, clue, answer]
  assert.strictEqual(React.Children.toArray(item(long.word).props.children).length, 2);
  assert.strictEqual(React.Children.toArray(item(short.word).props.children).length, 3);
  assert.ok(texts(item(long.word)).includes(long.word));
});

test("clue lines: a long clue counts as 2 lines (so the page plan is right), a short one as 1; an answer beside it leaves less room", () => {
  assert.strictEqual(clueLines({ clue: "Skogens konge", word: "ELG" }, 11), 1);
  assert.strictEqual(clueLines({ clue: "Instrument med understrenger fra Vestlandet", word: "HARDINGFELE" }, 11), 2);
  assert.strictEqual(clueLines({ clue: "", word: "OSLO" }, 11), 1, "(mangler ledetråd) (4)");
  assert.ok(clueLines({ clue: "ord ".repeat(60), word: "AB" }, 12) >= 5);
  const candy = { clue: "Rødt sukkertøy på en pinne", word: "KJÆRLIGHETPÅPINNE" };
  assert.strictEqual(clueLines(candy, 12), 1, "players' page");
  assert.ok(clueLines(candy, 12, true) >= 2, "answer key: KJÆRLIGHETPÅPINNE takes half the column");
  assert.ok(clueLines({ clue: "x", word: "Æ".repeat(40) }, 12, true) >= 1, "an answer wider than the column does not break the count");
});

test("REGRESSION (30 Dec 2026, second live crossword): 19 x 19 with 20 clues = one players' sheet; its answer key fits with 1 pt smaller clues", async () => {
  const fx = FIX.ung; // "Da bestefar var ung", built by the new generator on live
  assert.deepStrictEqual([fx.rows, fx.placedWords.length], [19, 20]);
  const players = pageLayout(fx.rows, fx.cols, fx.placedWords);
  assert.ok(players.cell >= 20, "players' squares at least 7 mm");
  const key = pageLayout(fx.rows, fx.cols, fx.placedWords, true);
  assert.strictEqual(key.size, 11, "12 pt clues beside the answers did not fit, 11 pt do");
  assert.strictEqual(await printed(fx, "blank"), 1);
  // the clue text is drawn at the size the page plan chose
  const [p, k] = pages(fx, "both").map(drawn);
  assert.deepStrictEqual([p.clue, k.clue], [[players.size], [11]]);
  // the normal size stays when it fits
  assert.strictEqual(pageLayout(FIX.jul.rows, FIX.jul.cols, FIX.jul.placedWords).size, 12);
  assert.strictEqual(pageLayout(FIX.jul.rows, FIX.jul.cols, FIX.jul.placedWords, true).size, 12);
});
