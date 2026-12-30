const CrosswordShow = require("../models/CrosswordShow");
const { cleanCrossword, playShape } = require("../utils/crossword");

const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// ── helpers ────────────────────────────────────────────────────────────────
const clean = (doc) => ({
  id: doc._id.toString(),
  quizName: doc.quizName,
  quizType: doc.quizType,
  isPublic: doc.isPublic !== false,
  words: doc.words,
  grid: doc.grid,
  placedWords: doc.placedWords,
  totalWords: doc.totalWords,
  gridSize: doc.gridSize,
  rows: doc.rows,
  cols: doc.cols,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

// The public list (generator Archived Shows + bestefar.no catalog) carries no answers.
const listItem = (doc) => ({
  id: doc._id.toString(),
  quizName: doc.quizName,
  quizType: doc.quizType,
  isPublic: doc.isPublic !== false,
  totalWords: doc.totalWords || (doc.placedWords || []).length,
  gridSize: doc.gridSize,
  rows: doc.rows,
  cols: doc.cols,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

const nameTaken = (quizName, exceptId) =>
  CrosswordShow.findOne({
    ...(exceptId ? { _id: { $ne: exceptId } } : {}),
    quizName: { $regex: new RegExp(`^${escRe(quizName)}$`, "i") },
  });

const taken = (res, quizName, conflict) =>
  res.status(409).json({
    message: `Et kryssord med navnet "${quizName}" finnes allerede.`,
    existingId: conflict._id,
  });

// ── POST /api/crossword/create ─────────────────────────────────────────────
exports.createCrossword = async (req, res) => {
  try {
    const { data, error } = cleanCrossword(req.body, { requireName: true });
    if (error) return res.status(400).json({ message: error });
    const conflict = await nameTaken(data.quizName);
    if (conflict) return taken(res, data.quizName, conflict);
    const doc = await CrosswordShow.create({ ...data, quizType: "crossword", isPublic: false });
    res.status(201).json({ success: true, data: clean(doc) });
  } catch (err) {
    console.error("createCrossword:", err);
    res.status(500).json({ message: err.message });
  }
};

// ── PUT /api/crossword/:id ─────────────────────────────────────────────────
// Only the crossword's own fields (publishing goes through /api/visibility).
exports.updateCrossword = async (req, res) => {
  try {
    const { data, error } = cleanCrossword(req.body, { requireName: false });
    if (error) return res.status(400).json({ message: error });
    if (data.quizName) {
      const conflict = await nameTaken(data.quizName, req.params.id);
      if (conflict) return taken(res, data.quizName, conflict);
    }
    const doc = await CrosswordShow.findByIdAndUpdate(req.params.id, { $set: data }, { new: true, runValidators: true });
    if (!doc) return res.status(404).json({ message: "Not found" });
    res.json({ success: true, data: clean(doc) });
  } catch (err) {
    console.error("updateCrossword:", err);
    res.status(500).json({ message: err.message });
  }
};

// ── GET /api/crossword/all ─────────────────────────────────────────────────
exports.getAllCrosswords = async (req, res) => {
  try {
    const docs = await CrosswordShow.find()
      .sort({ createdAt: -1 })
      .select("quizName quizType isPublic totalWords placedWords.word gridSize rows cols createdAt updatedAt");
    res.json({ success: true, data: docs.map(listItem) });
  } catch (err) {
    console.error("getAllCrosswords:", err);
    res.status(500).json({ message: err.message });
  }
};

// ── GET /api/crossword/play/:id ────────────────────────────────────────────
// The bestefar.no player: published crosswords only (client 12 Dec 2026: "open for
// subscribers ... a great promotion tool"). The answers have to go along, the player checks them.
exports.getPlayCrossword = async (req, res) => {
  try {
    const doc = /^[a-f0-9]{24}$/i.test(req.params.id) ? await CrosswordShow.findById(req.params.id).lean() : null;
    if (!doc || doc.isPublic === false) return res.status(404).json({ message: "Not found" });
    res.json({ success: true, data: { id: doc._id.toString(), ...playShape(doc), updatedAt: doc.updatedAt } });
  } catch (err) {
    console.error("getPlayCrossword:", err);
    res.status(500).json({ message: err.message });
  }
};

// ── GET /api/crossword/:id ─────────────────────────────────────────────────
exports.getCrosswordById = async (req, res) => {
  try {
    const doc = await CrosswordShow.findById(req.params.id);
    if (!doc) return res.status(404).json({ message: "Not found" });
    res.json({ success: true, data: clean(doc) });
  } catch (err) {
    console.error("getCrosswordById:", err);
    res.status(500).json({ message: err.message });
  }
};

// ── DELETE /api/crossword/:id ──────────────────────────────────────────────
exports.deleteCrossword = async (req, res) => {
  try {
    const doc = await CrosswordShow.findByIdAndDelete(req.params.id);
    if (!doc) return res.status(404).json({ message: "Not found" });
    res.json({ success: true, message: "Deleted" });
  } catch (err) {
    console.error("deleteCrossword:", err);
    res.status(500).json({ message: err.message });
  }
};
