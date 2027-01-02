// Page artwork is served by the Lovable host; a self-hosted build needs its own copies.
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

const source = process.env.ART_SOURCE ?? "https://brightpath-feature-forge.lovable.app";
const dir = "src/assets/art";
for (const name of await readdir(dir)) {
  if (!name.endsWith(".asset.json")) continue;
  const { url, size } = JSON.parse(await readFile(join(dir, name), "utf8"));
  if (!url.startsWith("/__l5e/") || url.includes(".."))
    throw new Error(`unexpected path in ${name}`);
  const response = await fetch(new URL(url, source));
  const body = Buffer.from(await response.arrayBuffer());
  if (!response.ok || body.length !== size) throw new Error(`could not fetch ${name}`);
  await mkdir(join("public", dirname(url)), { recursive: true });
  await writeFile(join("public", url), body);
}
