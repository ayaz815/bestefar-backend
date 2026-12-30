const mongoose = require("mongoose");

const PlacedWordSchema = new mongoose.Schema(
  {
    word: { type: String, required: true },
    // Not every word needs a clue in the UI (bare words are valid, e.g. via
    // bulk paste) — requiring it here rejected the whole save whenever any
    // placed word had an empty clue.
    clue: { type: String, default: "" },
    row: { type: Number, required: true },
    col: { type: Number, required: true },
    direction: { type: String, enum: ["across", "down"], required: true },
    number: { type: Number, required: true },
  },
  { _id: false }
);

const CrosswordShowSchema = new mongoose.Schema(
  {
    quizName: { type: String, required: true, trim: true },
    quizType: { type: String, default: "crossword" },
    // Shown on bestefar.no only once the author publishes it. No default on
    // purpose: quizzes saved before this field existed have no value and stay
    // public (see isPublic !== false checks); new quizzes are created false.
    isPublic: { type: Boolean },
    words: [{ word: String, clue: String }], // the author's list as typed
    grid: [[{ type: String, default: null }]], // rows x cols (old saves 15x15), null = no letter
    placedWords: [PlacedWordSchema],
    totalWords: { type: Number, default: 0 },
    // The frontend has always sent this as a plain number (11 or 13 — the
    // actual template size), but this was previously typed as a {rows,cols}
    // object, so every save silently discarded the real value and stored
    // the object's defaults instead. Mixed here (rather than switching
    // straight to Number) so existing saved shows that already have the old
    // {rows,cols} shape keep loading correctly — only new saves start
    // storing the real number.
    gridSize: { type: mongoose.Schema.Types.Mixed, default: 11 },
    // Since 30 Dec 2026 the grid is built from the words and saved at its real size
    // (rows x cols, up to 25 x 25); gridSize is then the longest side. Old saves have none.
    rows: { type: Number },
    cols: { type: Number },
  },
  { timestamps: true }
);

module.exports = mongoose.model("CrosswordShow", CrosswordShowSchema);
