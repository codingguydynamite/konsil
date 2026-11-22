import { expect,it } from "vitest";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { tempDir } from "../helpers/temp";
import { runGit } from "../../src/git/git";
import { applyIgnore,computeEntries,listTracked,removeBlock,updateBlock } from "../../src/core/ignore";
it("rewrites one block idempotently and preserves surrounding bytes on removal",()=>{
 const original="# user\r\nkeep\r\n";
 const added=updateBlock(original,["/AGENTS.md"]);
 expect(updateBlock(added,["/AGENTS.md"])).toBe(added);
 const edited=updateBlock(added+"tail\r\n",["/CLAUDE.md"]);
 expect(edited).not.toContain("AGENTS.md");
 expect(removeBlock(edited)).toBe(original+"tail\r\n");
 expect(()=>updateBlock("# >>> PRIVATE AI CONFIG MANAGER >>>\nuser",[])).toThrow();
});
it("uses directory entries unless a client tracks a descendant",()=>{
 const dests=["AGENTS.md",".claude/a",".claude/b",".codex/c"];
 expect(computeEntries(dests,[".claude/",".codex/"],new Set([".claude/b"]),"sub/"))
 .toEqual(["/sub/.claude/a","/sub/.codex/","/sub/AGENTS.md"]);
});
it("writes worktree exclude entries for a nested workspace and keeps managed files out of status",async()=>{
 const root=await tempDir(), sub=join(root,"sub");
 await runGit(["init"],{cwd:root});await fs.mkdir(sub);
 await fs.writeFile(join(sub,"AGENTS.md"),"config");await fs.writeFile(join(sub,"tracked"),"client");
 await runGit(["add","sub/tracked"],{cwd:root});
 expect(await listTracked(sub)).toEqual(new Set(["tracked"]));
 await applyIgnore(sub,"exclude",["/sub/AGENTS.md"]);
 const text=await fs.readFile(join(root,".git/info/exclude"),"utf8");
 expect(text).toContain("/sub/AGENTS.md");expect((await runGit(["status","--porcelain","-uall"],{cwd:root})).stdout).not.toContain("AGENTS.md");
 await applyIgnore(sub,"exclude",[]);expect(await fs.readFile(join(root,".git/info/exclude"),"utf8")).not.toContain("PRIVATE AI");
});
it("reports a non-Git folder without writing anything",async()=>{
 const root=await tempDir();expect(await applyIgnore(root,"exclude",["/AGENTS.md"])).toBe("not-git");
 expect(await fs.readdir(root)).toEqual([]);
});
it("anchors a nested workspace gitignore at the opened folder",async()=>{
 const root=await tempDir(),sub=join(root,"backend");
 await runGit(["init"],{cwd:root});await fs.mkdir(sub);
 await applyIgnore(sub,"gitignore",["/backend/AGENTS.md"]);
 expect(await fs.readFile(join(sub,".gitignore"),"utf8")).toContain("\n/AGENTS.md\n");
 expect((await runGit(["check-ignore","backend/AGENTS.md"],{cwd:root})).code).toBe(0);
 expect((await runGit(["check-ignore","AGENTS.md"],{cwd:root})).code).toBe(1);
});
