// A4 text page at the front of a print-out (client 28 Dec 2026, BilderMusikk: "an A4 document
// attached to it ... to give the presenter some instruction on how to use it", "put the logo
// at the bottom"). Plain text from the generator; line breaks are kept. A long text flows on
// to the next page, with the logo at the bottom of each page.
const path = require("path");
const React = require("react");
const { Page, View, Text, Image, StyleSheet } = require("@react-pdf/renderer");
require("./registerFonts");

const e = React.createElement;

const LOGO = path.join(__dirname, "assets", "logo.jpeg"); // 582x180
const LOGO_WIDTH = 180;
const LOGO_BOTTOM = 40;

const styles = StyleSheet.create({
  page: { paddingTop: 54, paddingHorizontal: 60, paddingBottom: LOGO_BOTTOM + 58 + 30 },
  kind: { fontFamily: "AgencyFB", fontSize: 18, color: "#666", textAlign: "center" },
  title: { fontFamily: "AgencyFB", fontWeight: "bold", fontSize: 34, textAlign: "center", marginTop: 4, marginBottom: 24 },
  text: { fontFamily: "Arial", fontSize: 13, lineHeight: 1.5 },
  logoWrap: { position: "absolute", left: 0, right: 0, bottom: LOGO_BOTTOM, alignItems: "center" },
  logo: { width: LOGO_WIDTH },
});

// Windows line ends, tabs and trailing spaces would show up in the PDF; empty text = no page.
const cleanText = (text) =>
  String(text || "")
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, "    ")
    .replace(/[  ]+$/gm, "")
    .replace(/^\n+|\n+$/g, "");

const TextPage = ({ kind, title, text }) =>
  e(
    Page,
    { size: "A4", style: styles.page },
    kind ? e(Text, { style: styles.kind }, kind) : null,
    title ? e(Text, { style: styles.title }, title) : null,
    e(Text, { style: styles.text }, cleanText(text)),
    e(View, { style: styles.logoWrap, fixed: true }, e(Image, { src: LOGO, style: styles.logo }))
  );

module.exports = { TextPage, cleanText };
