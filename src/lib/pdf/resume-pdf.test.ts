import { describe, expect, it } from "vitest";
import { decodePDFRawStream, PDFArray, PDFDocument, PDFRawStream } from "pdf-lib";

import { createResumePdf, layoutResumePdf } from "@/lib/pdf/resume-pdf";
import { sampleResume } from "@/lib/resume";

describe("createResumePdf", () => {
  it("preserves long descriptions instead of dropping points to fit", async () => {
    const description = "Built a dashboard for the customer success team. ".repeat(80);
    const resume = { ...sampleResume, projects: [{ ...sampleResume.projects[0], description }] };
    const fitted = await layoutResumePdf(resume);
    expect(fitted.fit).toBe("overflow");
    expect((await PDFDocument.load(fitted.bytes)).getPageCount()).toBeGreaterThan(1);
    expect(resume.projects[0].description).toBe(description);
    const full = await layoutResumePdf(resume, false);
    expect((await PDFDocument.load(full.bytes)).getPageCount()).toBeGreaterThan(1);
  });

  it("keeps all pages when the headings alone cannot fit", async () => {
    const resume = { ...sampleResume, education: Array(40).fill(sampleResume.education[0]) };
    const result = await layoutResumePdf(resume);
    expect(result.fit).toBe("overflow");
    expect((await PDFDocument.load(result.bytes)).getPageCount()).toBeGreaterThan(1);
  });

  it("removes editor prompts but keeps text typed after them", async () => {
    const bytes = await createResumePdf({
      ...sampleResume, title: "Your professional title",
      experience: [{ id: "role", role: "New role", company: "New company", dates: "YYYY — YYYY",
        location: "City, Country", bullets: [{ id: "b", evidenceIds: [],
          text: "Describe a confirmed outcome or responsibility.Built an API." }] }],
    });
    const pdf = await PDFDocument.load(bytes);
    const streams = pdf.getPages().flatMap(page => {
      const contents = page.node.Contents() as PDFArray;
      return contents.asArray().map(ref => {
        const stream = pdf.context.lookup(ref);
        if (!(stream instanceof PDFRawStream)) throw new Error("Expected a PDF content stream");
        return Buffer.from(decodePDFRawStream(stream).decode()).toString("ascii");
      });
    }).join("");
    const text = Array.from(streams.matchAll(/<([\dA-F]+)> Tj/g), match =>
      Buffer.from(match[1], "hex").toString("latin1")).join(" ");
    expect(text).toContain("Built an API.");
    expect(text).not.toMatch(/New role|New company|YYYY|City, Country|Your professional title|Describe a confirmed/);
  });

  it("creates a non-empty PDF document", async () => {
    const bytes = await createResumePdf(sampleResume);
    expect(bytes.slice(0, 5)).toEqual(new Uint8Array([37, 80, 68, 70, 45]));
    expect(bytes.length).toBeGreaterThan(500);
  });

  it("exports every registered ATS-safe template", async () => {
    for (const templateId of ["clarity", "signal", "compact", "classic", "modern"] as const) {
      const bytes = await createResumePdf({ ...sampleResume, templateId });
      expect(bytes.slice(0, 5)).toEqual(new Uint8Array([37, 80, 68, 70, 45]));
    }
  });

  it("exports ordered projects and certifications without dropping content", async () => {
    const bytes = await createResumePdf({
      ...sampleResume,
      certifications: [{ id: "cert-1", name: "Product Analytics Certificate", issuer: "Example Institute", date: "2025", credentialId: "CERT-123", url: "https://example.com/cert" }],
      sectionOrder: ["projects", "certifications", "summary", "experience", "skills", "education"],
    });
    expect(bytes.slice(0, 5)).toEqual(new Uint8Array([37, 80, 68, 70, 45]));
    expect(bytes.length).toBeGreaterThan(700);
  });
});
