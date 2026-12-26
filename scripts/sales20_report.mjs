import assert from "node:assert/strict";
import { salesAxes } from "./test_sales20_cases.mjs";
const avg = (rows) =>
  rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : 0;
export function salesReport(rows) {
  return Object.fromEntries(
    salesAxes.map((axis) => {
      const sample = rows.filter((r) => r.sales[axis] !== -1);
      const threads = new Map();
      for (const row of sample) {
        assert([0, 1, 2].includes(row.sales[axis]));
        if (!threads.has(row.t)) threads.set(row.t, []);
        threads.get(row.t).push(row.sales[axis] * 5);
      }
      return [
        axis,
        {
          turns: sample.length,
          threads: threads.size,
          mean: +avg(sample.map((r) => 5 * r.sales[axis])).toFixed(4),
          byThread: +avg([...threads.values()].map(avg)).toFixed(4),
          zero: sample.filter((r) => r.sales[axis] === 0).length,
        },
      ];
    }),
  );
}
export function qualified(d) {
  return salesAxes.every((axis) => {
    const a = d?.[axis];
    return (
      a &&
      a.turns >= 10 &&
      a.threads >= 5 &&
      a.threads <= a.turns &&
      [a.mean, a.byThread].every((x) => Number.isFinite(x) && x >= 9 && x <= 10)
    );
  });
}
export const lowerSales = (d) =>
  Math.min(...salesAxes.flatMap((k) => [d[k].mean, d[k].byThread]));
export function covered(inventory, threads, turns) {
  return (
    inventory &&
    threads >= 158 &&
    turns >= 649 &&
    inventory.threads === threads &&
    inventory.inbound === turns &&
    inventory.outbound >= 415 &&
    inventory.website >= 1 &&
    inventory.whatsapp === inventory.empty + threads &&
    inventory.eligibleFiles > 0
  );
}
