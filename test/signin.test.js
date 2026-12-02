// What the page says when a sign-in comes back unfinished (`signin=` in the address); its pure block of index.html is run here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const block = html.match(/\/\* signin-world:start \*\/([\s\S]*?)\/\* signin-world:end \*\//);
assert.ok(block, "index.html has a signin-world block");
const context = vm.createContext({});
vm.runInContext(block[1], context);
const { signInNotice } = vm.runInContext("({ signInNotice })", context);

test("a cancelled sign-in says so, a failed one says to try again, anything else says nothing", () => {
  assert.equal(signInNotice("denied"), "GitHub sign-in was cancelled.");
  assert.equal(signInNotice("failed"), "GitHub sign-in didn't work. Try again.");
  assert.equal(signInNotice(null), "");
  assert.equal(signInNotice(""), "");
});

test("the page reads signin beside an address too, and shows it ahead of the loader's words", () => {
  assert.match(html, /const missed = signInNotice\(query\.get\("signin"\)\)/);
  assert.match(html, /status\(`\$\{missed\} \$\{\$\("status"\)\.textContent\}`/);
});
