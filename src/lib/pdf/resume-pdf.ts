import { PDFDocument, PDFName, PDFString, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { normalizeResumeDocument, type ResumeDocument } from "@/lib/resume";
import { resolveResumeTemplate } from "@/lib/resume-templates";
import { projectPoints } from "@/lib/project-points";

const width = 595.28, height = 841.89;
const overflow = Symbol("one-page overflow");
const placeholders = new Set([
  "Your professional title", "New role", "New company", "City, Country", "New project",
  "New institution", "Degree or qualification", "New certification", "Issuing organization",
]);

function clean(value: string) {
  const text = value.trim().replace(/^(?:Describe a confirmed outcome or responsibility\.|Add a confirmed result, contribution, or technical decision\.|Describe the problem, contribution, and verified outcome\.)\s*/i, "");
  if (placeholders.has(text) || /^YYYY(?:\s*[-–—]\s*YYYY)?$/.test(text)) return "";
  return text.replace(/\s+/g, " ").replace(/\s+,/g, ",").replace(/[^\x20-\x7e\xa0-\xff–—‘’“”•€]/g, "");
}

function wrap(text: string, font: PDFFont, size: number, limit: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ").filter(Boolean)) {
    const candidate = line ? line + " " + word : word;
    if (font.widthOfTextAtSize(candidate, size) <= limit) { line = candidate; continue; }
    if (line) lines.push(line);
    line = "";
    for (const char of word) {
      if (font.widthOfTextAtSize(line + char, size) > limit) { lines.push(line); line = ""; }
      line += char;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function createResumePdf(input: ResumeDocument) {
  return (await layoutResumePdf(input)).bytes;
}

export async function layoutResumePdf(input: ResumeDocument, onePage = true) {
  const resume = normalizeResumeDocument(input);
  if (onePage) {
    // Measure with the actual PDF fonts. Never shorten content for a spacing problem.
    for (const density of [0, 1, 2, 3]) {
      try {
        const bytes = await render(resume, density, true);
        return { bytes, fit: "complete" };
      } catch (error) {
        if (error !== overflow) throw error;
      }
    }
  }
  // Keep every entry if even the shortest readable version needs more space.
  return { bytes: await render(resume, 0, false), fit: onePage ? "overflow" : "full" };
}

async function render(resume: ResumeDocument, density: number, single: boolean) {
  const left = [46, 40, 34, 30][density], right = width - left;
  const pdf = await PDFDocument.create();
  pdf.setTitle(clean(resume.name) + " | Resume");
  pdf.setAuthor(clean(resume.name));
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const template = resolveResumeTemplate(resume.templateId);
  const accent = template.accent === "plum" ? rgb(.32,.17,.36) : template.accent === "aqua" ? rgb(.02,.37,.36) : rgb(.66,.23,.07);
  const ink = rgb(.08,.14,.22), body = rgb(.15,.20,.26), muted = rgb(.27,.34,.42);
  const compact = template.id === "compact" || density >= 2;
  const size = 10.5, headingSize = 13;
  const leading = density === 3 ? 12.5 : compact ? 13.5 : density ? 15 : 16;
  const top = height - [59, 51, 46, 43][density];
  let page = pdf.addPage([width, height]), y = top;
  function ensure(space: number) {
    if (y - space >= (density ? 26 : 36) || y >= top) return;
    if (single) throw overflow;
    page = pdf.addPage([width, height]);
    y = height - 49;
  }
  function draw(text: string, x: number, font: PDFFont, pt: number, color = body, url = "") {
    page.drawText(text, { x, y, font, size: pt, color });
    if (/^(https?:\/\/|mailto:)/i.test(url)) {
      const link = pdf.context.obj({
        Type: "Annot", Subtype: "Link", Border: [0,0,0],
        Rect: [x, y - 2, x + font.widthOfTextAtSize(text, pt), y + pt],
        A: { Type: "Action", S: PDFName.of("URI"), URI: PDFString.of(encodeURI(url)) },
      });
      page.node.addAnnot(pdf.context.register(link));
    }
  }
  function paragraph(text: string, pt = size, color = body, bullet = false, url = "") {
    const indent = bullet ? 14 : 0;
    const lines = wrap(clean(text), regular, pt, right - left - indent);
    if (lines.length <= 4) ensure(lines.length * leading);
    lines.forEach((line, i) => {
      ensure(leading);
      if (bullet && !i) draw("•", left + 1, bold, size, accent);
      draw(line, left + indent, regular, pt, color, url);
      y -= leading;
    });
  }
  function section(label: string, room = 48) {
    ensure(room + 32);
    y -= density >= 2 ? 8 : compact ? 9 : density ? 16 : 20;
    draw(label, left, bold, headingSize, accent);
    page.drawLine({ start: { x: left + bold.widthOfTextAtSize(label, headingSize) + 12, y: y + 4 },
      end: { x: right, y: y + 4 }, thickness: .65, color: rgb(.77,.81,.84) });
    y -= compact ? 18 : density ? 21 : 23;
  }
  function row(title: string, dates: string) {
    const date = clean(dates), dateWidth = regular.widthOfTextAtSize(date, size);
    const inline = dateWidth < 165;
    const lines = wrap(clean(title), bold, size, right - left - (inline && date ? dateWidth + 16 : 0));
    ensure(Math.max(1, lines.length) * leading + leading);
    if (inline && date) draw(date, right - dateWidth, regular, size, muted);
    for (const line of lines) { ensure(leading); draw(line, left, bold, size, ink); y -= leading; }
    if (!lines.length && date && inline) y -= leading;
    if (!inline) paragraph(date, size, muted);
  }
  function links(values: string[]) {
    let x = left;
    for (const url of values.map(clean).filter(Boolean)) {
      const label = url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
      for (const part of wrap(label, regular, size, right - left)) {
        const length = regular.widthOfTextAtSize(part, size);
        if (x + length > right) { y -= leading; x = left; }
        ensure(leading);
        if (x > left) draw("·", x - 10, bold, size, muted);
        draw(part, x, regular, size, accent, url);
        x += length + 17;
      }
    }
    if (x > left) y -= leading;
  }

  for (const line of wrap(clean(resume.name), bold, 27, right - left)) {
    ensure(31); draw(line, left, bold, 27, ink); y -= 25;
  }
  if (clean(resume.title)) { paragraph(resume.title, 13, accent); y -= 6; }
  const contacts = [resume.email, resume.phone, resume.location].map(clean).filter(Boolean);
  paragraph(contacts.join("   |   "), size, muted);
  links([resume.linkedin, resume.github, resume.website]);
  const join = (...values: string[]) => values.map(clean).filter(Boolean).join("  |  ");
  for (const key of resume.sectionOrder) {
    if (key === "summary" && clean(resume.summary)) {
      section("PROFESSIONAL SUMMARY");
      paragraph(resume.summary);
    }
    if (key === "skills" && resume.skills.some(clean)) {
      section("SKILLS");
      let line = "";
      for (const skill of resume.skills.map(clean).filter(Boolean)) {
        const next = line ? line + "  ·  " + skill : skill;
        if (line && regular.widthOfTextAtSize(next, size) > right - left) {
          paragraph(line);
          line = skill;
        } else line = next;
      }
      paragraph(line);
    }
    if (key === "experience" || key === "projects") {
      let first = true;
      for (const item of resume[key]) {
        const job = "role" in item;
        const title = job ? join(item.role, item.company) : clean(item.name);
        const detail = job ? clean(item.location) : "";
        const url = job ? "" : clean(item.link);
        const bullets = item.bullets.flatMap(b => b.text.split(/\r?\n/)).map(clean).filter(Boolean);
        if (!job) bullets.unshift(...projectPoints(item.description).map(clean).filter(Boolean));
        if (!title && !detail && !url && !bullets.length) continue;
        if (first) section(job ? "EXPERIENCE" : "PROJECTS", 66);
        else y -= 7;
        first = false;
        row(title || detail, item.dates);
        if (detail && title) paragraph(detail, size, muted);
        for (const bullet of bullets) { y -= density === 3 ? 1 : compact ? 2 : 5; paragraph(bullet, size, body, true); }
        if (url) links([url]);
      }
    }
    if (key === "education" || key === "certifications") {
      let first = true;
      for (const item of resume[key]) {
        const school = "degree" in item;
        const title = clean(school ? item.degree : item.name);
        const detail = school ? clean(item.school) : join(item.issuer, item.credentialId);
        if (!title && !detail && (school || !clean(item.url))) continue;
        if (first) section(school ? "EDUCATION" : "CERTIFICATIONS");
        else y -= 6;
        first = false;
        row(title || detail, school ? item.dates : item.date);
        if (title && detail) paragraph(detail, size, muted);
        if (!school) links([item.url]);
      }
    }
  }
  const pages = pdf.getPages();
  if (pages.length > 1) pages.forEach((p, i) => {
    p.drawText((i + 1) + " / " + pages.length, { x: right - 24, y: 23, font: regular, size: 9, color: muted });
  });
  return pdf.save();
}
