import * as fs from "node:fs/promises";
import { join,dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { StateStore } from "../../src/core/state";
import { PrivateRepo } from "../../src/git/private-repo";
import { SyncEngine } from "../../src/core/sync-engine";
import { readIfExists } from "../../src/core/fsx";
import { tempDir } from "./temp";
import { ScriptedUi } from "./scripted-ui";
export async function developer(name:string,remote:string,profileId="main"){
 const storage=await tempDir(),root=await tempDir(),state=new StateStore(storage);
 const repo=new PrivateRepo(join(storage,"repo"),"main");
 await repo.connect(remote,{name,email:name+"@example.test"});
 const workspaceUri=pathToFileURL(root).href;
 const project={id:state.projectIdFor(workspaceUri),workspaceUri,profileId,linkedAt:new Date().toISOString()};
 await state.saveProject(project);
 const ui=new ScriptedUi();
 const settings={storage,remote,patterns:["AGENTS.md","GEMINI.md","CLAUDE.md",".claude/"],excludes:[]};
 const engine=new SyncEngine(state,repo,settings,ui,()=>false);
 return {root,storage,state,repo,project,ui,engine,settings,pull:()=>engine.sync(project,"pull"),
 baseline:()=>state.readBaseline(project.id),
 write:async(dest:string,text:string)=>{const p=join(root,dest);await fs.mkdir(dirname(p),{recursive:true});await fs.writeFile(p,text);},
 read:async(dest:string)=>{const b=await readIfExists(join(root,dest));return b===undefined?undefined:Buffer.from(b).toString();}};
}
