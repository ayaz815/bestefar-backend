// Every PDF the server makes goes through here: one at a time, each with freshly loaded fonts.
// Why (found 31 Dec 2026 while testing 10 new crosswords): react-pdf loads each font once and
// shares it between documents, and after one PDF, letters could print blank in the next ones
// until the server restarted. An answer key printed "SKEL DDEN" for ASKELADDEN because the
// PDF before it had Å but no A. Reloading the fonts per PDF fixes that; one at a time, because
// reloading while another PDF is being drawn would take its fonts away.
const path = require("path");
const { pdf, Font } = require("@react-pdf/renderer");
require("./registerFonts");

// Only our own font files (Arial, AgencyFB). react-pdf's built-in PDF fonts (Helvetica, its
// default) are loaded once at start and never again, and do not have the problem.
const freshFonts = () => {
  for (const family of Object.values(Font.getRegisteredFonts())) {
    for (const source of family.sources) {
      if (typeof source.src !== "string" || !path.isAbsolute(source.src)) continue;
      source.data = null;
      source.loadResultPromise = null;
    }
  }
};

let queue = Promise.resolve();

// doc (a react-pdf <Document>) -> Buffer. In Node, toBuffer() resolves to a readable stream
// (despite the name), so it is collected into one Buffer here.
const renderPdf = (doc) => {
  const run = queue.then(async () => {
    freshFonts();
    const stream = await pdf(doc).toBuffer();
    const chunks = [];
    await new Promise((resolve, reject) => {
      stream.on("data", (chunk) => chunks.push(chunk));
      stream.on("end", resolve);
      stream.on("error", reject);
    });
    return Buffer.concat(chunks);
  });
  queue = run.catch(() => {}); // a failed PDF never blocks the next one
  return run;
};

module.exports = { renderPdf };
