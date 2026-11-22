import { it,expect,vi } from "vitest";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { developer } from "../helpers/developer";
import { rawClone,createRemote } from "../helpers/remote";
async function pair(){
 const remote=await createRemote(), raw=await rawClone(remote);
 await raw.write("profiles/main/profile.json",'{"version":1,"description":"","extends":[]}');
 await raw.write("profiles/main/files/AGENTS.md","top\nmiddle\nbottom\n");
 await raw.commitAll("profile");await raw.push();
 const a=await developer("a",remote),b=await developer("b",remote);
 await a.pull();await b.pull();
 const sync=(d:typeof a)=>d.engine.sync(d.project,"sync");
 const read=async(dest="AGENTS.md")=>fs.readFile(join(raw.dir,"profiles/main/files",dest),"utf8");
 return {a,b,sync,raw,read};
}
it("publishes independent files from two developers at the same starting commit",async()=>{
 const {a,b,sync,raw,read}=await pair();
 expect((await a.baseline()).baseCommit).toBe((await b.baseline()).baseCommit);
 await a.write("AGENTS.md","a");await b.write("CLAUDE.md","b");
 expect((await sync(a)).status).toBe("synced");expect((await sync(b)).status).toBe("synced");
 await raw.pull();expect(await read()).toBe("a");expect(await read("CLAUDE.md")).toBe("b");
});
it.each([false,true])("integrates changes to separate sections, race=%s",async race=>{
 const {a,b,sync,raw,read}=await pair();
 await a.write("AGENTS.md","A\nmiddle\nbottom\n");await b.write("AGENTS.md","top\nmiddle\nB\n");
 await b.write("CLAUDE.md","third");
 if(race)b.ui.answer=async()=>{await sync(a);return [];};else await sync(a);
 const pushes=vi.spyOn(b.repo,"push");
 expect((await sync(b)).status).toBe("synced");
 expect(pushes).toHaveBeenCalledTimes(race?2:1);
 await raw.pull();expect(await read()).toBe("A\nmiddle\nB\n");expect(await read("CLAUDE.md")).toBe("third");
});
it("publishes a confirmed deletion",async()=>{
 const {a,sync,raw,read}=await pair();await fs.unlink(join(a.root,"AGENTS.md"));
 a.ui.answer=()=>[{dest:"AGENTS.md",choice:"mine"}];await sync(a);await raw.pull();
 await expect(read()).rejects.toMatchObject({code:"ENOENT"});
});
it("does not push a skipped conflict",async()=>{
 const {a,b,sync,raw,read}=await pair();await a.write("AGENTS.md","a");await sync(a);await b.write("AGENTS.md","b");
 const result=await sync(b);expect(result).toMatchObject({skipped:["AGENTS.md"]});await raw.pull();expect(await read()).toBe("a");
});
it.each(["rejected","error"] as const)("undoes an unsuccessful %s push and preserves local work",async failure=>{
 const {a,b,sync,raw}=await pair();
 await a.write("AGENTS.md","A\nmiddle\nbottom\n");await sync(a);await b.write("AGENTS.md","top\nmiddle\nB\n");
 const pushes=vi.spyOn(b.repo,"push").mockResolvedValue(failure);
 expect((await sync(b)).status).toBe("pulled-not-pushed");expect(pushes).toHaveBeenCalledTimes(failure==="error"?1:3);
 expect(await b.read("AGENTS.md")).toBe("A\nmiddle\nB\n");
 await raw.pull();expect(await b.repo.preflight(raw.dir)).toBe("not-connected");
 expect(await b.repo.preflight(b.settings.remote)).toBeUndefined();
 expect((await b.baseline()).baseCommit).toBe(await raw.head());
});
it("ignores a CRLF-only workspace change",async()=>{
 const {a,sync}=await pair();const tip=(await a.baseline()).baseCommit;
 await a.write("AGENTS.md","top\r\nmiddle\r\nbottom\r\n");expect((await sync(a)).status).toBe("up-to-date");
 expect((await a.baseline()).baseCommit).toBe(tip);
});
