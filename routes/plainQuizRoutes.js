// PlainQuiz ("Vanlig Quiz"): same route shape as BildeQuiz (routes/imageQuizRoutes.js).
const express = require("express");
const multer = require("multer");
const {
  savePlainQuizForm,
  getAllPlainQuizzes,
  getPlainQuizById,
  updatePlainQuiz,
  deletePlainQuiz,
} = require("../controllers/plainQuizController");
const { getPlainQuizPdf } = require("../controllers/pdfController");
const requireAdmin = require("../middleware/requireAdmin");
const requirePlayKey = require("../middleware/requirePlayKey");
const { signMediaInResponse, stripMediaInBody } = require("../utils/privateMedia");

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage() });

router.post("/save-plain-quiz-form", requireAdmin, upload.none(), stripMediaInBody, savePlainQuizForm);
router.get("/get-all-plain-quizzes", signMediaInResponse, getAllPlainQuizzes);
router.get("/get-plain-quiz/:id", requireAdmin, signMediaInResponse, getPlainQuizById);
router.put("/update-plain-quiz/:id", requireAdmin, updatePlainQuiz);
router.delete("/delete-plain-quiz/:id", requireAdmin, deletePlainQuiz);
// Only the website catalog links here, so it needs a play key.
router.get("/pdf/:id", requirePlayKey("plain"), getPlainQuizPdf);

module.exports = router;
