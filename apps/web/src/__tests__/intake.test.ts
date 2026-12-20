import {it,expect} from "vitest";
import {movement} from "../lib/intake";

it("requires approach, sustained proximity and withdrawal with continuous tracking",()=>{
  const seen = (values:(number|null)[]) => values.some(movement());
  expect(seen([.7,.18,.13,.51,.62])).toBe(true);
  expect(seen([.7,.18,null,.13,.51,.62])).toBe(false);
  expect(seen([.1,.1,.1,.55,.6])).toBe(false);
  expect(seen([.65,.2,.14,.15])).toBe(false);
});
