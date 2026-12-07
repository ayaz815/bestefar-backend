// PlainQuiz ("Vanlig Quiz") print-out, client 3 Dec 2026 ("Some need for corrections.pdf",
// pages 4 and 8): the AudioQuiz sheets "accordingly", with 2 x 16 questions.
//   title page: "Vanlig Quiz", the quiz name and the usual hand-out text
//   "Fyll inn svarene": 16 lines per sheet (questions 1-16, then 17-32)
//   "Spørsmål og svar": the answer key, 16 per sheet
// A quiz with 16 questions or fewer gets one sheet of each; 17-32 get two.
// Same file as the generator's src/pdf/PlainQuizDoc.jsx (written without JSX here).
const React = require("react");
const { Document } = require("@react-pdf/renderer");
const TitlePage = require("./TitlePage");
const ParticipantPage = require("./ParticipantPage");
const AnswerKeyPage = require("./AnswerKeyPage");

const e = React.createElement;

const BRAND = "Vanlig Quiz";
const LABEL = "Vanlig Quiz:";
const SUBTITLE = "Her følger skjemaene for spørsmål og svar for utskrift og utdeling til deltagerne";
const PER_SHEET = 16;
const MAX_QUESTIONS = 32;

// quizForms is indexed by position (quizForms[0] = question 1), like the form.
function sheetCount(quizForms = []) {
  let last = 0;
  quizForms.slice(0, MAX_QUESTIONS).forEach((f, i) => {
    if (f && (String(f.question || "").trim() || String(f.answer || "").trim())) last = i + 1;
  });
  return last > PER_SHEET ? 2 : 1;
}

function PlainQuizDoc({ quizName = "Untitled Quiz", quizForms = [], logoUrl, bottomLogoUrl }) {
  const sheets = Array.from({ length: sheetCount(quizForms) }, (_, i) => i * PER_SHEET);
  return e(
    Document,
    { title: `VanligQuiz_${quizName}` },
    e(TitlePage, { brandName: BRAND, quizName, subtitleNo: SUBTITLE, logoUrl, bottomLogoUrl }),
    ...sheets.map((start) =>
      e(ParticipantPage, { key: `p${start}`, quizName, label: LABEL, start: start + 1 })
    ),
    ...sheets.map((start) =>
      e(AnswerKeyPage, {
        key: `a${start}`,
        quizName,
        label: LABEL,
        start: start + 1,
        slides: Array.from({ length: PER_SHEET }, (_, i) => quizForms[start + i] || {}),
      })
    )
  );
}

module.exports = PlainQuizDoc;
module.exports.sheetCount = sheetCount;
