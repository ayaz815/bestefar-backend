// PlainQuiz ("Vanlig Quiz", client 3 Dec 2026): Quiz Name, Info, Forfatter (author,
// 10 Dec 2026) and up to 32 questions with Question, Answer and QuizMaster Notes.
// Text only, no media.
// Same rules as BildeQuiz: the generator saves one page at a time, finds the
// quiz by id (so a new name renames it) and a name already in use is refused (409).
const mongoose = require("mongoose");
const PlainQuiz = require("../models/PlainQuiz");
const { forPublicList } = require("../utils/publicLists");

const MAX_PAGES = 32;

// Case-insensitive exact match on a quiz name (same rule as the other quiz types).
const sameName = (name) =>
  new RegExp(`^${String(name).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");

const text = (v) => (v == null ? "" : String(v).trim());
const toPlain = (s) => (s && typeof s.toObject === "function" ? s.toObject() : s);

// One screen as stored: only the fields this quiz type has.
const toScreen = (s) => ({
  page: parseInt(s.page, 10),
  question: text(s.question),
  answer: text(s.answer),
  additionalNotes: s.additionalNotes == null ? "" : String(s.additionalNotes),
});
const validPage = (p) => Number.isInteger(p) && p >= 1 && p <= MAX_PAGES;

const screensOf = (quiz) =>
  (quiz.screens || [])
    .map(toPlain)
    .filter((s) => s && validPage(Number(s.page)))
    .map((s) => ({ ...toScreen(s), quizType: "plain" }))
    .sort((a, b) => a.page - b.page);

const nameTakenError = (quizName) =>
  `A quiz named "${quizName}" already exists. Please choose a different name.`;

// POST /api/plain-quiz/save-plain-quiz-form  (one page per call)
// body: showId (empty for a new quiz), page 1-32, quizName, quizInfo + quizAuthor
//       (page 1), question, answer, additionalNotes
const savePlainQuizForm = async (req, res) => {
  const { showId, page, quizName, quizInfo, quizAuthor, question, answer, additionalNotes } = req.body || {};
  const pageNo = parseInt(page, 10);
  const name = text(quizName);
  if (!name) return res.status(400).json({ error: "Quiz Name is required." });
  if (!validPage(pageNo)) {
    return res.status(400).json({ error: `Page must be 1 to ${MAX_PAGES}.` });
  }

  try {
    const id = typeof showId === "string" ? showId.trim() : "";
    let quiz = mongoose.isValidObjectId(id) ? await PlainQuiz.findById(id) : null;

    const taken = await PlainQuiz.findOne(
      quiz ? { _id: { $ne: quiz._id }, quizName: sameName(name) } : { quizName: sameName(name) }
    );
    if (taken) {
      return res.status(409).json({ error: nameTakenError(name), existingId: taken._id });
    }

    if (!quiz) quiz = new PlainQuiz({ quizName: name, quizInfo: "", quizAuthor: "", isPublic: false, screens: [] });
    quiz.quizName = name;

    const screen = toScreen({ page: pageNo, question, answer, additionalNotes });
    const screens = (quiz.screens || [])
      .map(toPlain)
      .filter((s) => s && Number(s.page) !== pageNo)
      .map(toScreen);
    screens.push(screen);
    screens.sort((a, b) => a.page - b.page);
    quiz.screens = screens;
    // Info and Forfatter belong to the whole quiz; the generator shows them on page 1 (like AudioQuiz).
    if (pageNo === 1 && quizInfo !== undefined) quiz.quizInfo = text(quizInfo);
    if (pageNo === 1 && quizAuthor !== undefined) quiz.quizAuthor = text(quizAuthor);

    await quiz.save();

    return res.status(200).json({
      success: true,
      message: `Vanlig Quiz saved (page ${pageNo})`,
      data: {
        id: String(quiz._id),
        quizName: quiz.quizName,
        quizInfo: quiz.quizInfo || "",
        quizAuthor: quiz.quizAuthor || "",
        quizType: "plain",
        screen,
      },
    });
  } catch (err) {
    console.error("❌ Error saving plain quiz:", err);
    return res.status(500).json({ error: "Failed to save the quiz." });
  }
};

const toShow = (quiz) => {
  const quizForms = screensOf(quiz);
  return {
    id: String(quiz._id),
    quizName: quiz.quizName,
    quizType: "plain",
    quizInfo: quiz.quizInfo || "",
    quizAuthor: quiz.quizAuthor || "",
    isPublic: quiz.isPublic !== false,
    accessTier: quiz.accessTier || "restricted",
    quizForms,
    numberOfScreens: quizForms.filter((s) => s.question).length,
    createdAt: quiz.createdAt,
    updatedAt: quiz.updatedAt,
  };
};

// GET /api/plain-quiz/get-all-plain-quizzes  (public list; trimmed for the catalog once ACCESS_ENFORCE is on)
const getAllPlainQuizzes = async (req, res) => {
  try {
    const quizzes = await PlainQuiz.find().sort({ createdAt: -1 });
    return res.status(200).json({ shows: forPublicList(quizzes.map(toShow), req) });
  } catch (err) {
    console.error("❌ Error fetching plain quizzes:", err);
    return res.status(500).json({ error: "Failed to fetch quizzes" });
  }
};

// GET /api/plain-quiz/get-plain-quiz/:id  and  /api/play/plain/:id (player)
const getPlainQuizById = async (req, res) => {
  try {
    const quiz = mongoose.isValidObjectId(req.params.id) ? await PlainQuiz.findById(req.params.id) : null;
    if (!quiz) return res.status(404).json({ error: "Quiz not found" });
    const show = toShow(quiz);
    return res.status(200).json({
      id: show.id,
      quizName: show.quizName,
      quizType: "plain",
      quizInfo: show.quizInfo,
      quizAuthor: show.quizAuthor,
      isPublic: show.isPublic,
      accessTier: show.accessTier,
      screens: show.quizForms,
    });
  } catch (err) {
    console.error("❌ Error fetching plain quiz:", err);
    return res.status(500).json({ error: "Failed to fetch quiz" });
  }
};

// PUT /api/plain-quiz/update-plain-quiz/:id   body: { quizName, quizInfo?, quizAuthor?, quizForms: [...] }
const updatePlainQuiz = async (req, res) => {
  const { quizName, quizInfo, quizAuthor, quizForms } = req.body || {};
  const name = text(quizName);
  if (!name || !Array.isArray(quizForms)) {
    return res.status(400).json({ success: false, message: "Invalid payload" });
  }
  try {
    if (!mongoose.isValidObjectId(req.params.id)) {
      return res.status(404).json({ success: false, message: "Quiz not found" });
    }
    const taken = await PlainQuiz.findOne({ _id: { $ne: req.params.id }, quizName: sameName(name) });
    if (taken) {
      return res.status(409).json({ success: false, message: nameTakenError(name), existingId: taken._id });
    }
    // One screen per page (the last one wins), pages 1-32 only.
    const byPage = new Map();
    quizForms
      .filter((s) => s && validPage(parseInt(s.page, 10)))
      .forEach((s) => byPage.set(parseInt(s.page, 10), toScreen(s)));
    const screens = [...byPage.values()].sort((a, b) => a.page - b.page);

    const $set = { quizName: name, screens };
    if (quizInfo !== undefined) $set.quizInfo = text(quizInfo);
    if (quizAuthor !== undefined) $set.quizAuthor = text(quizAuthor);
    const updated = await PlainQuiz.findByIdAndUpdate(req.params.id, { $set }, { new: true, runValidators: false });
    if (!updated) return res.status(404).json({ success: false, message: "Quiz not found" });

    return res.status(200).json({
      success: true,
      message: "Quiz updated",
      data: { id: String(updated._id), quizName: updated.quizName, quizType: "plain", quizForms: screensOf(updated) },
    });
  } catch (err) {
    console.error("❌ Error updating plain quiz:", err);
    return res.status(500).json({ success: false, message: "Update failed" });
  }
};

// DELETE /api/plain-quiz/delete-plain-quiz/:id
const deletePlainQuiz = async (req, res) => {
  try {
    const result = mongoose.isValidObjectId(req.params.id)
      ? await PlainQuiz.findByIdAndDelete(req.params.id)
      : null;
    if (!result) return res.status(404).json({ success: false, message: "Quiz not found" });
    return res.json({ success: true, message: "Quiz deleted", data: { id: String(result._id) } });
  } catch (err) {
    console.error("❌ Error deleting plain quiz:", err);
    return res.status(500).json({ success: false, message: "Failed to delete quiz" });
  }
};

module.exports = {
  savePlainQuizForm,
  getAllPlainQuizzes,
  getPlainQuizById,
  updatePlainQuiz,
  deletePlainQuiz,
  MAX_PAGES,
};
