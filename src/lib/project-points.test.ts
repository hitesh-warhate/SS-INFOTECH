import { expect, it } from "vitest";
import { pasteProjectDescription, projectPoints } from "./project-points";

it("turns the TaskFlow paragraph into five editable points", () => {
  const sentences = [
    "Built a full-stack task management web app with a React frontend, an Express.js REST API and a PostgreSQL database.",
    "Implemented user login with JWT authentication and basic security using rate limiting and Helmet headers.",
    "Added a drag-and-drop Kanban board, calendar view, goals, a Pomodoro focus timer and analytics charts (Recharts).",
    "Designed the PostgreSQL schema and CRUD operations for tasks, projects and users; used Axios and React Router.",
    "Integrated the Google Gemini API for a simple in-app AI assistant chat.",
  ];
  const paragraph = sentences.join(" ");
  const pasted = pasteProjectDescription("", 0, 0, paragraph);
  expect(pasted).toBe(sentences.map(text => "• " + text).join("\n"));
  expect(projectPoints(pasted)).toEqual(sentences);
  expect(projectPoints(paragraph)).toEqual(sentences);
});

it("handles existing markers, blank lines and the previous project prompt", () => {
  const prompt = "Describe the problem, contribution, and verified outcome.";
  expect(pasteProjectDescription(prompt, 0, 0, "1. Built Node.js APIs\r\n\n- Tested v2.1\n• Shipped"))
    .toBe("• Built Node.js APIs\n• Tested v2.1\n• Shipped");
  expect(projectPoints(prompt)).toEqual([]);
  expect(pasteProjectDescription("Built an app.", 6, 12, "a site")).toBe("• Built a site.");
});
