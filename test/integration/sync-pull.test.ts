import { it,expect } from "vitest";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { createRemote, rawClone } from "../helpers/remote";
import { developer } from "../helpers/developer";
import { acquireLock } from "../../src/core/lock";
import { contentHash } from "../../src/core/hash";
import type { Choice } from "../../src/core/types";
const file="AGENTS.md";
async function setup(text="base\n"){
 const remote=await createRemote(), other=await rawClone(remote);
 await other.write("profiles/main/profile.json",JSON.stringify({version:1,description:"",extends:[]}));
 const publish=async(value:string|undefined,dest=file)=>{
  const p="profiles/main/files/"+dest;
  if(value===undefined)await fs.unlink(join(other.dir,p)); else await other.write(p,value);
  const tip=await other.commitAll("test update");await other.push();return tip;
 };
 await publish(text);
 return {...await developer("alice",remote),publish};
}
it("cancels first link add-add without workspace or baseline changes",async()=>{
 const d=await setup(); await d.write(file,"mine"); d.ui.answer=()=>undefined;
 expect((await d.pull()).status).toBe("cancelled");
 expect(d.ui.conflicts[0].kind).toBe("add-add");
 expect(await d.read(file)).toBe("mine");
 expect((await d.baseline()).baseCommit).toBeNull();
});
it("applies remote-only changes with a backup and leaves local-only changes intact",async()=>{
 const d=await setup();await d.pull();const tip=await d.publish("new");await d.pull();
 expect(await d.read(file)).toBe("new");
 const backups=join(d.storage,"backups",d.project.id);
 const runs=await fs.readdir(backups);
 expect(await fs.readFile(join(backups,runs[0],file),"utf8")).toBe("base\n");
 await d.write(file,"edited");await d.pull();expect(await d.read(file)).toBe("edited");
 expect((await d.baseline()).baseCommit).toBe(tip);
});
it("applies a clean three-way merge",async()=>{
 const d=await setup("a\nmiddle\nz\n");await d.pull();await d.write(file,"l\nmiddle\nz\n");
 await d.publish("a\nmiddle\nr\n");await d.pull();expect(await d.read(file)).toBe("l\nmiddle\nr\n");
});
it.each(["mine","theirs","merged","skip"] as Choice[])("resolves content conflict with %s",async choice=>{
 const d=await setup();await d.pull();await d.write(file,"local");await d.publish("remote");
 d.ui.answer=()=>[{dest:file,choice,mergedContent:Buffer.from("resolved")}];
 const result=await d.pull();
 expect(await d.read(file)).toBe(choice==="theirs"?"remote":choice==="merged"?"resolved":"local");
 expect((await d.baseline()).files[file].hash).toBe(contentHash(Buffer.from(choice==="skip"?"base\n":"remote")));
 if(choice==="skip")expect(result).toMatchObject({skipped:[file]});
});
it.each(["delete-modify","modify-delete"])("handles %s",async kind=>{
 const d=await setup();await d.pull();
 if(kind==="delete-modify"){await fs.unlink(join(d.root,file));await d.publish("remote");}
 else {await d.write(file,"local");await d.publish(undefined);}
 d.ui.answer=()=>[{dest:file,choice:"theirs"}];await d.pull();
 expect(d.ui.conflicts[0].kind).toBe(kind);
 expect(await d.read(file)).toBe(kind==="delete-modify"?"remote":undefined);
});
it("restores a missing majority",async()=>{
 const d=await setup();await d.publish("b","CLAUDE.md");await d.publish("c","GEMINI.md");await d.pull();
 for(const dest of [file,"CLAUDE.md","GEMINI.md"])await fs.unlink(join(d.root,dest));
 await d.pull();expect(d.ui.plan?.massDeletion).toBe(true);expect(await d.read(file)).toBe("base\n");
});
it("reports a held lock",async()=>{
 const d=await setup();const lock=await acquireLock(d.storage);
 try{expect(await d.pull()).toMatchObject({status:"blocked",reason:"locked"});}finally{await lock?.release();}
});
it("leaves the baseline unchanged on a failed apply",async()=>{
 const d=await setup();await d.pull();const before=await d.baseline();await d.publish("new");
 await fs.writeFile(join(d.storage,"backups"),"obstruction");
 await expect(d.pull()).rejects.toThrow();expect(await d.baseline()).toEqual(before);
});
