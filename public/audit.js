"use strict";

(() => {
  function compare(input) {
    const task = (input?.task ?? "").trim();
    const review = (input?.review ?? "").trim();
    if (!task || task.length > 100) throw new Error("Enter a recurring task in 100 characters or fewer.");
    if (!review || review.length > 400) throw new Error("Enter a review step in 400 characters or fewer.");
    if ([input.before, input.after, input.runs].some((value) => value == null || String(value).trim() === "")) {
      throw new Error("Enter both measured times and the weekly frequency.");
    }
    const before = Number(input.before);
    const after = Number(input.after);
    const runs = Number(input.runs);
    if (![before, after].every((value) => Number.isFinite(value) && value >= 0 && value <= 1440)) {
      throw new Error("Enter times from 0 to 1,440 minutes.");
    }
    if (!Number.isInteger(runs) || runs < 1 || runs > 1000) {
      throw new Error("Enter a whole number from 1 to 1,000 runs per week.");
    }
    return { task, review, before, after, runs, weekly: Math.round((before - after) * runs * 100) / 100 };
  }

  const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

  function estimate(weekly) {
    if (!weekly) return "Estimated weekly time is unchanged.";
    const minutes = number.format(Math.abs(weekly)) + (Math.abs(weekly) === 1 ? " minute" : " minutes");
    return "Estimated time " + (weekly > 0 ? "saved: " : "added: ") + minutes + " per week.";
  }

  function quoted(value) {
    return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
      .split(/\r?\n/).map((line) => "> " + line).join("\n");
  }

  function report(result) {
    return [
      "# Small business AI audit",
      "",
      "## Recurring task",
      quoted(result.task),
      "",
      "## Timing comparison",
      "- Current process: " + number.format(result.before) + " minutes per run",
      "- Assisted process: " + number.format(result.after) + " minutes per run",
      "- Frequency: " + number.format(result.runs) + " runs per week",
      "",
      estimate(result.weekly) + " This is an estimate based on the times entered.",
      "",
      "## Owner review step",
      quoted(result.review),
      "",
    ].join("\n");
  }

  const audit = { compare, estimate, report };
  if (typeof module !== "undefined") module.exports = audit;
  else globalThis.StockroomAudit = audit;
})();
