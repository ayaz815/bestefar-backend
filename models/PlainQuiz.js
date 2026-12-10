const mongoose = require("mongoose");

// PlainQuiz ("Vanlig Quiz"): text only, no media (client, 3 Dec 2026).
// Up to 32 questions: 16, plus "16 more questions" in the generator.
const MAX_PAGES = 32;

const PlainScreenSchema = new mongoose.Schema(
  {
    page: { type: Number, required: true, min: 1, max: MAX_PAGES },
    question: { type: String, trim: true },
    answer: { type: String, trim: true },
    additionalNotes: { type: String }, // QuizMaster Notes (HTML from the editor)
  },
  { _id: false }
);

const PlainQuizSchema = new mongoose.Schema(
  {
    quizName: { type: String, required: true, trim: true },
    quizInfo: { type: String, trim: true, default: "" },
    // "Forfatter" under the answer in the player (client 10 Dec 2026, layout like AudioQuiz).
    quizAuthor: { type: String, trim: true, default: "" },
    quizType: { type: String, default: "plain", immutable: true },
    // No default on purpose: missing = public (isPublic !== false); new quizzes are created false.
    isPublic: { type: Boolean },
    // Who may open this show: restricted (default, only customers allowed by their plan),
    // registered (any logged-in customer) or demo (customers with the demo tick).
    // No default on purpose: missing value is read as restricted.
    accessTier: { type: String, enum: ['restricted', 'registered', 'demo'] },
    screens: { type: [PlainScreenSchema] },
  },
  { timestamps: true, collection: "plainquizzes" }
);

PlainQuizSchema.index({ quizName: 1 });
PlainQuizSchema.index({ createdAt: -1 });

module.exports = mongoose.model("PlainQuiz", PlainQuizSchema);
module.exports.MAX_PAGES = MAX_PAGES;
