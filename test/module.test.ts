// The module's functions through the same pipe Helios uses, without Helios: `npm test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect } from "@lutastudios/helios-kit/testing";
import module from "../src/module.ts";

test("a note added is listed first, and the screen hears it", async () => {
  const project = mkdtempSync(join(tmpdir(), "project-"));
  const h = await connect(module, { project });
  await h.call("studio3d_add", { text: "First" });
  await h.call("studio3d_add", { text: "Second" });
  const notes = await h.call("studio3d_list");
  assert.deepEqual(notes.map((n: { text: string }) => n.text), ["Second", "First"]);
  assert.equal(h.view.length, 2);
  await h.close();
});

test("an empty note is refused with a text for the person", async () => {
  const h = await connect(module, { project: tmpdir() });
  await assert.rejects(h.call("studio3d_add", { text: "" }), /vacío/);
  await h.close();
});
