import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { cashChange } from "@/lib/cash-change";
import { CashChangeField, type useCashChange } from "@/components/treasury/cash-change-field";

const state = (total: number, received: string): ReturnType<typeof useCashChange> => ({
  received,
  setReceived: () => undefined,
  ...cashChange(total, received),
});

const render = (props: Partial<Parameters<typeof CashChangeField>[0]> & { total?: number }) =>
  renderToStaticMarkup(
    createElement(CashChangeField, {
      id: "cash",
      state: state((props.total ?? 0) - (props.rounding ?? 0), "305000"),
      ...props,
    }),
  ).replace(/\u00a0/g, " ");

describe("CashChangeField", () => {
  it("shows the rounding, what to collect and the change from the rounded total", () => {
    const html = render({ total: 304_858, rounding: 8 });
    expect(html).toContain("Redondeo del efectivo");
    expect(html).toContain("-Gs. 8");
    expect(html).toContain("A cobrar en efectivo");
    expect(html).toContain("Gs. 304.850");
    expect(html).toContain("Vuelto: Gs. 150");
  });

  it("shows nothing about rounding when the total is already round", () => {
    expect(render({ total: 305_000 })).not.toContain("Redondeo");
  });

  it("explains why a partial amount cannot be collected in cash", () => {
    const html = render({ total: 100_008, problem: "En efectivo el monto tiene que ser múltiplo de Gs. 50" });
    expect(html).toContain('role="alert"');
    expect(html).toContain("múltiplo de Gs. 50");
  });
});
