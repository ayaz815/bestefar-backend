// models/ImageMusic.js
const mongoose = require("mongoose");

const ImageMusicScreenSchema = new mongoose.Schema(
  {
    page: { type: Number, required: true, min: 1 },
    mediaFileName: { type: String, trim: true, default: "" },
    mediaFileUrl: { type: String, trim: true, default: "" },
    mediaType: { type: String, default: "image" },
    bgColor: { type: String, default: "#000000" },
    melodyName: { type: String, trim: true, default: "" },
    aboutMelody: { type: String, default: "" },
    displaySeconds: { type: Number, default: 8 },
    screenText: { type: String, trim: true, default: "" },
    additionalNotes: { type: String, default: "" },
    perSlideMp3Url: { type: String, default: "" },
    perSlideMp3FileName: { type: String, default: "" },
    imMusicMode: { type: String, default: "shared" },
  },
  { _id: false }
);

const ImageMusicSchema = new mongoose.Schema(
  {
    quizName: { type: String, required: true, trim: true },
    quizType: { type: String, default: "imagemusic", immutable: true },
    // Shown on bestefar.no only once the author publishes it. No default on
    // purpose: quizzes saved before this field existed have no value and stay
    // public (see isPublic !== false checks); new quizzes are created false.
    isPublic: { type: Boolean },
    // Who may open this show: restricted (default, only customers allowed by their plan),
    // registered (any logged-in customer) or demo (customers with the demo tick).
    // No default on purpose: missing value is read as restricted.
    accessTier: { type: String, enum: ['restricted', 'registered', 'demo'] },
    // Show-level field — entered once on page 1, displayed on all slides in the notes panel
    aboutShow: { type: String, default: "" },
    // A4 text page at the front of the print-out (client 28 Dec 2026: instructions for the
    // presenter, logo at the bottom). Plain text, written on page 1 in the generator. Empty = none.
    printText: { type: String, default: "" },
    sharedMp3Url: { type: String, default: "" },
    sharedMp3FileName: { type: String, default: "" },
    totalPages: { type: Number, default: 16, min: 16, max: 32 },
    imMusicMode: { type: String, default: "shared" },
    screens: { type: [ImageMusicScreenSchema], default: [] },
  },
  { timestamps: true, collection: "imagemusicshows" }
);

ImageMusicSchema.index({ quizName: 1 });
ImageMusicSchema.index({ createdAt: -1 });

module.exports = mongoose.model("ImageMusic", ImageMusicSchema);
