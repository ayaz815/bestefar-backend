// Kryssord print-out (client 28 Dec 2026: "printed for the tables", plus the answers for the
// quizmaster). Page(s) for the players: the grid with numbers, then the clues (Vannrett /
// Loddrett) with the word length, e.g. "Hovedstaden i Norge (4)". Then the answer key: the same
// grid filled in, and each clue with its answer. Squares that hold no letter are left white (no
// black squares to print), the squares are as big as the page allows (max 12 mm; the answer key
// is planned on its own and may get smaller squares, as its clues wrap more), and a clue list
// too long for one sheet flows on to the next page. An empty clue never shows the answer.
const path = require("path");
const React = require("react");
const { Document, Page, View, Text, StyleSheet } = require("@react-pdf/renderer");
require("./registerFonts");
// the font reader react-pdf itself uses (found through it, so nothing extra to install)
const fontkit = require(require.resolve("fontkit", { paths: [path.dirname(require.resolve("@react-pdf/font"))] }));
const { trimGrid } = require("../utils/crossword");

const e = React.createElement;

const PAGE_W = 595;
const PAGE_H = 842;
const MARGIN = 36;
const USABLE_W = PAGE_W - MARGIN * 2;
const MAX_CELL = 34; // 12 mm
const MIN_CELL = 16;
const LINE = "#222";

const s = StyleSheet.create({
  page: { paddingTop: MARGIN, paddingBottom: MARGIN + 18, paddingHorizontal: MARGIN, fontFamily: "Arial", color: "#000" },
  header: { flexDirection: "row", alignItems: "flex-end", marginBottom: 14 },
  kind: { fontFamily: "AgencyFB", fontSize: 14, color: "#666" },
  title: { fontFamily: "AgencyFB", fontWeight: "bold", fontSize: 28, lineHeight: 1.05 },
  meta: { flexDirection: "row", alignItems: "flex-end", marginLeft: 12, paddingBottom: 4 },
  metaLabel: { fontSize: 11 },
  metaLine: { width: 80, borderBottomWidth: 0.75, borderBottomColor: "#000", marginLeft: 4, marginRight: 12, height: 11 },
  badge: { fontFamily: "AgencyFB", fontWeight: "bold", fontSize: 16, color: "#fff", backgroundColor: "#000", paddingHorizontal: 8, paddingTop: 2, marginLeft: 10, marginBottom: 4 },
  gridWrap: { alignItems: "center", marginBottom: 18 },
  row: { flexDirection: "row" },
  clues: { flexDirection: "row" },
  clueCol: { flex: 1 },
  clueHead: { fontFamily: "AgencyFB", fontWeight: "bold", fontSize: 18, marginBottom: 4, borderBottomWidth: 1, borderBottomColor: "#000", paddingBottom: 1 },
  clueItem: { flexDirection: "row", marginBottom: 3 },
  clueNum: { fontWeight: "bold", textAlign: "right", marginRight: 5 },
  clueText: { flex: 1, lineHeight: 1.3 },
  noClue: { color: "#888", fontStyle: "italic" },
  answer: { fontWeight: "bold", marginLeft: 6, flexShrink: 0 },
  footer: { position: "absolute", bottom: 18, left: MARGIN, right: MARGIN, flexDirection: "row", justifyContent: "space-between", borderTopWidth: 0.5, borderTopColor: "#bbb", paddingTop: 4 },
  footerText: { fontSize: 8, color: "#888" },
});

const clueFont = (count) => (count <= 20 ? 12 : count <= 34 ? 11 : 10);

// Square size: as wide as the page allows (max 12 mm). If the clues then do not fit under the
// grid, shrink it (not below 7 mm) to keep everything on one page; if even that is not enough,
// two sheets: the grid alone on the first (squares as big as the page allows), all the clues
// together on the second (31 Dec 2026: a 30-word crossword with a 22-row grid had 3 + 3 clues
// under the grid and the other 24 on sheet 2).
const PAGE_ROOM = PAGE_H - MARGIN * 2 - 18 - 62; // minus footer and header
const COMFORT = 20; // 7 mm: one sheet per table beats bigger squares on two sheets
const COL_W = (USABLE_W - 22) / 2; // one clue column

// Lines a clue takes in its column, measured with the real Arial the PDF is drawn in (30 Dec
// 2026: a 22-word crossword put its last 2 clues alone on a 2nd sheet because wrapped clues
// were counted as one line; then both live crosswords put their last answer alone on a 3rd
// sheet: on the answer key the answer, in bold capitals, sits beside the clue and leaves it less
// room). A long answer goes on its own line under its clue (see answerBelow).
const FONTS = path.join(__dirname, "fonts");
const ARIAL = fontkit.openSync(path.join(FONTS, "arial.ttf"));
const ARIAL_BOLD = fontkit.openSync(path.join(FONTS, "arialbd.ttf"));
const textWidth = (font, text, size) => (font.layout(text).advanceWidth / font.unitsPerEm) * size;
// Answer key: an answer wider than 40 % of the column goes under its clue instead of beside it
// (31 Dec 2026: KVITEBJØRNKONGVALEMON left its clue a strip one word wide).
const answerBelow = (w, size) => textWidth(ARIAL_BOLD, w.word || "", size) + 6 > COL_W * 0.4;
// Words are kept whole: react-pdf splits words by English rules ("Teskjek-jerringa", 31 Dec
// 2026). Only a word longer than any answer can be (21 letters) may still be split, so nothing
// can run outside its column.
const wholeWords = (word) => ([...word].length > 21 ? word.match(/.{1,12}/gu) : [word]);
const clueLines = (w, size, solved = false) => {
  const text = `${w.clue || "(mangler ledetråd)"} (${[...(w.word || "")].length})`;
  const beside = solved && !answerBelow(w, size);
  const room = Math.max(size * 3, COL_W - size * 2 - 5 - (beside ? textWidth(ARIAL_BOLD, w.word || "", size) + 6 : 0));
  const space = textWidth(ARIAL, " ", size);
  let lines = 1;
  let used = 0;
  for (const part of text.split(/\s+/).filter(Boolean)) {
    const wide = textWidth(ARIAL, part, size);
    if (used && used + space + wide > room) {
      lines++;
      used = 0;
    }
    if (wide > room) {
      lines += Math.ceil(wide / room) - 1;
      used = wide % room;
    } else used += (used ? space : 0) + wide;
  }
  return lines + (solved && !beside ? 1 : 0);
};
// Height of the clue lists under the grid (the longer of the two columns, plus the heading).
const cluesHeight = (words, size, solved) => {
  if (typeof words === "number") return (Math.ceil(words / 2) + 2) * (size * 1.3 + 3);
  const col = (dir) => words.filter((w) => w.direction === dir).reduce((h, w) => h + clueLines(w, size, solved) * size * 1.3 + 3, 0);
  return Math.max(col("across"), col("down")) + 30;
};
// Square size + clue text size for a page. Tries the normal clue size first, then 1 pt
// smaller, before giving up on one sheet (30 Dec 2026: "Da bestefar var ung", 19 x 19 with
// 20 clues, only fitted with 11 pt clues). words: the placed words (or just how many).
// solved: the answer key, planned on its own: its clues wrap more (the answers sit beside
// them), and as nobody writes in it, its squares may go down to the smallest size.
// oneSheet false = grid on one sheet, clues on the next.
const pageLayout = (rows, cols, words, solved = false) => {
  const base = clueFont(typeof words === "number" ? words : words.length);
  const wide = Math.min(MAX_CELL, Math.floor(USABLE_W / cols), Math.floor((PAGE_ROOM - 40) / rows));
  for (const size of [base, base - 1]) {
    const clueNeed = cluesHeight(words, size, solved) + 18 + 8;
    if (rows * wide + clueNeed <= PAGE_ROOM) return { cell: Math.max(MIN_CELL, wide), size, oneSheet: true };
    const fit = Math.floor((PAGE_ROOM - clueNeed) / rows);
    if (fit >= (solved ? MIN_CELL : COMFORT)) return { cell: fit, size, oneSheet: true };
  }
  const alone = Math.min(MAX_CELL, Math.floor(USABLE_W / cols), Math.floor((PAGE_ROOM - 20) / rows));
  return { cell: Math.max(MIN_CELL, alone), size: base, oneSheet: false };
};
const cellSize = (rows, cols, words) => pageLayout(rows, cols, words).cell;

const Grid = ({ grid, numbers, cell, solved }) =>
  e(
    View,
    { style: s.gridWrap },
    e(
      View,
      null,
      grid.map((line, r) =>
        e(
          View,
          { key: r, style: s.row },
          line.map((ch, c) => {
            const box = { width: cell, height: cell };
            if (!ch) return e(View, { key: c, style: box });
            // letter square: outlined; neighbours share their lines (left/top only drawn if no neighbour)
            const style = {
              ...box,
              borderColor: LINE,
              borderRightWidth: 1,
              borderBottomWidth: 1,
              borderLeftWidth: c === 0 || !line[c - 1] ? 1 : 0,
              borderTopWidth: r === 0 || !grid[r - 1][c] ? 1 : 0,
              position: "relative",
            };
            const n = numbers.get(`${r},${c}`);
            return e(
              View,
              { key: c, style },
              n ? e(Text, { style: { position: "absolute", top: 1.5, left: 2, fontSize: Math.max(6, cell * 0.27), fontWeight: "bold" } }, String(n)) : null,
              solved ? e(Text, { style: { position: "absolute", left: 0, right: 0, top: cell * 0.22, textAlign: "center", fontSize: cell * 0.56, fontWeight: "bold" } }, ch) : null
            );
          })
        )
      )
    )
  );

const ClueList = ({ title, words, solved, size }) =>
  e(
    View,
    { style: s.clueCol },
    e(Text, { style: s.clueHead, fixed: false }, title),
    words.map((w) => {
      const clue = e(
        Text,
        { style: [s.clueText, { fontSize: size }], hyphenationCallback: wholeWords },
        w.clue ? `${w.clue} ` : e(Text, { style: s.noClue }, "(mangler ledetråd) "),
        `(${[...w.word].length})`
      );
      const answer = solved ? e(Text, { style: [s.answer, { fontSize: size }], hyphenationCallback: wholeWords }, w.word) : null;
      const below = solved && answerBelow(w, size);
      return e(
        View,
        { key: `${w.direction}${w.number}`, style: s.clueItem, wrap: false },
        e(Text, { style: [s.clueNum, { fontSize: size, width: size * 2 }] }, `${w.number}.`),
        below ? e(View, { style: { flex: 1 } }, clue, e(View, { style: { flexDirection: "row" } }, e(Text, { style: { ...s.answer, marginLeft: 0, fontSize: size } }, w.word))) : clue,
        below ? null : answer
      );
    })
  );

const CWPage = ({ puzzle, solved }) => {
  const grid = trimGrid(puzzle);
  const rows = grid.length;
  const cols = grid[0]?.length || 0;
  const words = puzzle.placedWords || [];
  const across = words.filter((w) => w.direction === "across").sort((a, b) => a.number - b.number);
  const down = words.filter((w) => w.direction === "down").sort((a, b) => a.number - b.number);
  const numbers = new Map(words.map((w) => [`${w.row},${w.col}`, w.number]));
  const { cell, size, oneSheet } = rows && cols ? pageLayout(rows, cols, words, solved) : { cell: MAX_CELL, size: clueFont(words.length), oneSheet: true };
  const today = new Date().toLocaleDateString("nb-NO", { day: "2-digit", month: "2-digit", year: "numeric" });
  // the same heading on the clue sheet when there are two, so the sheets stay together
  const header = (key) =>
    e(
      View,
      { key, style: s.header },
      e(View, { style: { flex: 1 } }, e(Text, { style: s.kind }, "Kryssord"), e(Text, { style: s.title }, puzzle.quizName || "Kryssord")),
      solved
        ? e(Text, { style: s.badge }, "FASIT")
        : e(View, { style: s.meta }, e(Text, { style: s.metaLabel }, "Gruppe:"), e(View, { style: s.metaLine }), e(Text, { style: s.metaLabel }, "Dato:"), e(View, { style: [s.metaLine, { marginRight: 0 }] }))
    );
  return e(
    Page,
    { size: "A4", style: s.page },
    header("top"),
    rows && cols ? e(Grid, { grid, numbers, cell, solved }) : null,
    e(
      View,
      { break: !oneSheet, style: { flexDirection: "column" } },
      oneSheet ? null : header("clues"),
      e(
        View,
        { style: s.clues },
        e(ClueList, { title: "Vannrett", words: across, solved, size }),
        e(View, { style: { width: 22 } }),
        e(ClueList, { title: "Loddrett", words: down, solved, size })
      )
    ),
    e(View, { style: s.footer, fixed: true }, e(Text, { style: s.footerText }, "bestefar.no"), e(Text, { style: s.footerText }, today))
  );
};

// part: "blank" (players), "solution" (answer key) or "both" (default: what the quizmaster prints).
const CrosswordPDFDocument = ({ puzzle, part = "both" }) => {
  const doc = puzzle?.data || puzzle || {};
  const name = doc.quizName || "Kryssord";
  return e(
    Document,
    { title: `Kryssord_${name}${part === "solution" ? "_fasit" : ""}`, author: "Bestefar.no", language: "no" },
    part !== "solution" ? e(CWPage, { puzzle: doc, solved: false }) : null,
    part !== "blank" ? e(CWPage, { puzzle: doc, solved: true }) : null
  );
};

module.exports = { CrosswordPDFDocument, cellSize, pageLayout, clueLines, answerBelow, wholeWords };
