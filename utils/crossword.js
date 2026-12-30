// Kryssord data checks (client 28 Dec 2026: crosswords on bestefar.no, printed and on the big screen).
// The generator builds the grid; the server only accepts a crossword whose words really are in it.

const MAX_SIDE = 25;
const MAX_WORDS = 50;
const MAX_ROWS_TYPED = 100; // the author's list may hold refused words too
const MAX_CLUE = 300;

const LETTER = /^\p{L}$/u;
const upper = (s) => String(s).normalize("NFC").toLocaleUpperCase("nb-NO");
const isInt = (n) => Number.isInteger(n) && n >= 0;

// Real size of a saved crossword: new ones carry rows/cols; old ones are a 15x15 grid with the
// size in gridSize (a number, or {rows, cols} on the oldest).
const gridDims = (doc) => {
  const grid = Array.isArray(doc?.grid) ? doc.grid : [];
  const fit = (r, c) => ({ rows: Math.min(r, grid.length), cols: Math.min(c, grid[0]?.length || 0) });
  if (doc?.rows > 0 && doc?.cols > 0) return fit(doc.rows, doc.cols);
  const gs = doc?.gridSize;
  if (typeof gs === "number" && gs > 0) return fit(gs, gs);
  if (gs && gs.rows > 0 && gs.cols > 0) return fit(gs.rows, gs.cols);
  return { rows: grid.length, cols: grid[0]?.length || 0 };
};

// The grid at its real size, null = no letter (old saves used "" for empty white squares).
const trimGrid = (doc) => {
  const { rows, cols } = gridDims(doc);
  return (doc?.grid || []).slice(0, rows).map((line) => (line || []).slice(0, cols).map((ch) => (ch ? upper(ch) : null)));
};

const wordCells = (p) => [...p.word].map((ch, i) => [p.row + (p.direction === "down" ? i : 0), p.col + (p.direction === "across" ? i : 0), ch]);

// Body from the generator -> { data } to save, or { error }. Unknown fields are dropped
// (isPublic is set by /api/visibility only).
const cleanCrossword = (body, { requireName }) => {
  const b = body || {};
  const data = {};
  if (b.quizName !== undefined || requireName) {
    const quizName = String(b.quizName ?? "").trim();
    if (!quizName) return { error: "quizName required" };
    if (quizName.length > 120) return { error: "quizName too long" };
    data.quizName = quizName;
  }
  if (b.words !== undefined) {
    if (!Array.isArray(b.words) || b.words.length > MAX_ROWS_TYPED) return { error: "words must be a list" };
    data.words = b.words.map((w) => ({ word: String(w?.word ?? "").slice(0, 60), clue: String(w?.clue ?? "").slice(0, MAX_CLUE) }));
  }
  if ((b.grid === undefined) !== (b.placedWords === undefined)) return { error: "grid and placedWords go together" };
  if (b.grid !== undefined) {
    if (!Array.isArray(b.grid) || b.grid.some((line) => !Array.isArray(line))) return { error: "grid must be rows of squares" };
    const grid = trimGrid({ grid: b.grid, rows: b.rows, cols: b.cols, gridSize: b.gridSize });
    const rows = grid.length;
    const cols = grid[0]?.length || 0;
    if (rows > MAX_SIDE || cols > MAX_SIDE) return { error: `grid larger than ${MAX_SIDE} x ${MAX_SIDE}` };
    if (grid.some((line) => line.length !== cols)) return { error: "grid rows differ in length" };
    if (grid.some((line) => line.some((ch) => ch !== null && !LETTER.test(ch)))) return { error: "a square holds something else than one letter" };
    if (!Array.isArray(b.placedWords) || b.placedWords.length > MAX_WORDS) return { error: `placedWords: at most ${MAX_WORDS} words` };
    const placedWords = [];
    for (const p of b.placedWords) {
      const word = upper(p?.word ?? "").replace(/\s/g, "");
      const w = { word, clue: String(p?.clue ?? "").trim().slice(0, MAX_CLUE), row: p?.row, col: p?.col, direction: p?.direction, number: p?.number };
      if (!/^\p{L}{2,}$/u.test(word) || !isInt(w.row) || !isInt(w.col) || !["across", "down"].includes(w.direction) || !(w.number >= 1 && Number.isInteger(w.number))) {
        return { error: `placedWords: bad word ${JSON.stringify(p?.word ?? "")}` };
      }
      if (wordCells(w).some(([r, c, ch]) => grid[r]?.[c] !== ch)) return { error: `placedWords: ${word} is not in the grid` };
      placedWords.push(w);
    }
    Object.assign(data, { grid, rows, cols, gridSize: Math.max(rows, cols), placedWords, totalWords: placedWords.length });
  }
  return { data };
};

// What the bestefar.no player needs (also for old saved crosswords).
const playShape = (doc) => {
  const grid = trimGrid(doc);
  return {
    quizName: doc.quizName,
    rows: grid.length,
    cols: grid[0]?.length || 0,
    grid,
    placedWords: (doc.placedWords || [])
      .map(({ word, clue, row, col, direction, number }) => ({ word, clue: clue || "", row, col, direction, number }))
      .sort((a, b) => a.number - b.number || (a.direction === "across" ? -1 : 1)),
  };
};

module.exports = { cleanCrossword, playShape, gridDims, trimGrid, MAX_SIDE, MAX_WORDS };
