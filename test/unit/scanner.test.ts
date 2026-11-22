import { it, expect } from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { tempDir } from "../helpers/temp";
import { matchesPattern, isExcludedName, scanWorkspace } from "../../src/core/scanner";

it("matches complete paths or directory descendants", () => {
  expect(matchesPattern("a/b", ["a/"])).toBe(true);
  expect(matchesPattern("a/b", ["a"])).toBe(false);
  expect(matchesPattern("a", ["a"])).toBe(true);
  for (const name of [".env",".env.dev","x.pem","x.key","id_rsa.pub","settings.local.json","x.local.md",".credentials.json","auth.json",".DS_Store"]) expect(isExcludedName(name)).toBe(true);
});

it("filters excluded files, client-owned files, oversized files and links, and reports depth limits", async () => {
  const root = await tempDir();
  const deep = "cfg/" + "dir/".repeat(13) + "deep";
  for (const dest of ["cfg/ok","extra","cfg/.env","cfg/settings.local.json","cfg/node_modules/pkg","cfg/tracked","cfg/large","cfg/excluded",deep]) {
    const target = path.join(root,dest);
    await fs.mkdir(path.dirname(target), {recursive:true});
    await fs.writeFile(target,dest.endsWith("large") ? Buffer.alloc(1024*1024+1) : "data");
  }
  await fs.symlink(await tempDir(),path.join(root,"cfg/link"),process.platform==="win32"?"junction":"dir");
  const result = await scanWorkspace(root,{patterns:["cfg/"],excludes:["cfg/excluded"],extraDests:["extra"],isTracked:d=>d==="cfg/tracked"});
  expect([...result.files.keys()].sort()).toEqual(["cfg/ok","extra"]);
  for (const reason of ["depth-limit","symlink","too-large","client-owned"]) expect(result.skipped.map(s=>s.reason)).toContain(reason);
});

it("reports the file limit",async()=>{
  const root=await tempDir();
  await fs.mkdir(path.join(root,"cfg"));
  for(let batch=0;batch<21;batch++) await Promise.all(Array.from({length:batch===20?1:100},(_,i)=>fs.writeFile(path.join(root,"cfg",String(batch*100+i)),"")));
  const result=await scanWorkspace(root,{patterns:["cfg/"],excludes:[],extraDests:[],isTracked:()=>false});
  expect(result.files.size).toBe(2000);
  expect(result.skipped.some(s=>s.reason==="file-limit")).toBe(true);
});
