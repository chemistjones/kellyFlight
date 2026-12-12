import { JSDOM } from "/tmp/pw/node_modules/jsdom/lib/api.js";
import fs from "node:fs";
const site = "/home/user/htk/site";
const [query, srcFile, outFile] = process.argv.slice(2);
let html = fs.readFileSync(site + "/index.html", "utf8")
  .replace('<script src="trip.js"></script>', "<script>" + fs.readFileSync(site + "/trip.js", "utf8") + "</script>")
  .replace('<script src="source.js"></script>', "<script>" + (srcFile ? fs.readFileSync(srcFile, "utf8") : "") + "</script>");
const dom = new JSDOM(html, { url: "https://x.netlify.app/" + query, runScripts: "dangerously", pretendToBeVisual: true });
await new Promise(r => setTimeout(r, 600));
const svg = dom.window.document.getElementById("map");
svg.setAttribute("xmlns", "http://www.w3.org/2000/svg"); svg.setAttribute("width", "1600"); svg.setAttribute("height", "805");
// cairosvg ignores CSS classes; drop the animated scaleY prop look
fs.writeFileSync(outFile, svg.outerHTML);
dom.window.close();
