import { expect, test } from "bun:test";
import { failureRecord, hasUsableBody, sameSecret, unstorableText } from "./request-guard";

const post = (body?: string) =>
  new Request("https://unit.test/v1/x", {
    method: "POST",
    ...(body === undefined ? {} : { body }),
  });

test("only an object or nothing is accepted, and the body stays readable", async () => {
  for (const bad of ["null", "[]", "1", '"x"', "{"])
    expect(await hasUsableBody(post(bad))).toBe(false);
  expect(await hasUsableBody(post())).toBe(true);
  expect(await hasUsableBody(post(""))).toBe(true);
  expect(await hasUsableBody(new Request("https://unit.test/v1/x"))).toBe(true);
  const req = post('{"a":1}');
  expect(await hasUsableBody(req)).toBe(true);
  expect(await req.json()).toEqual({ a: 1 });
});

test("secrets match only exactly", () => {
  expect(sameSecret("abc", "abc")).toBe(true);
  expect(sameSecret("ab", "abc")).toBe(false);
});

test("a failure log carries no message, query or identifier", () => {
  const error = Object.assign(new Error("customer@example.com"), { errno: "42501" });
  const line = failureRecord(
    error,
    new Request("https://unit.test/v1/artifacts/00000000-0000-0000-0000-000000000000?q=secret"),
    "r1",
  );
  expect(JSON.parse(line)).toEqual({
    event: "request_failed",
    id: "r1",
    method: "GET",
    path: "/v1/artifacts/:id",
    error: "Error",
    code: "42501",
  });
});

test("text the database cannot hold is the caller's error; other failures stay server errors", () => {
  expect(unstorableText({ errno: "22021" })).toBe(true);
  expect(unstorableText({ errno: "22P05" })).toBe(true);
  expect(unstorableText({ errno: "40001" })).toBe(false);
  expect(unstorableText(null)).toBe(false);
});
