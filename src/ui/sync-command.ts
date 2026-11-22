import * as v from "vscode";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {folder,type Services} from "./services";
import {ReviewUi} from "./review-ui";
import {runConsistencyAnalysis} from "./consistency-command";
import {listTracked,workspacePrefix,computeEntries,applyIgnore} from "../core/ignore";
import {Blocked,withLock} from "../core/profile-ops";
import {snapshot} from "../core/sync-snapshot";
import type {Project} from "../core/types";
export async function preview(s:Services,root:string,p:Project){
 if(s.state.projectIdFor(p.workspaceUri)!==p.id)throw new Error("Project identity mismatch");
 const tracked=await listTracked(root),skipped=new Set<string>();
 const baseline=await s.state.readBaseline(p.id,{readOnly:true});
 const result=await snapshot(root,s.repo.repoDir,baseline,p.profileId,{...s.settings,storage:s.storage},d=>tracked.has(d),s.state,skipped);
 return {...result,tracked,skipped,baseline};
}
export async function syncCommand(name:"showStatus"|"pull"|"sync",s:Services){
 const f=await folder();if(!f)return;
 const statusOnly=name==="showStatus";
 if(statusOnly && !(await s.repo.isConnectedTo(s.settings.remote)))throw new Blocked("not-connected");
 const project=(await s.state.listProjects({readOnly:statusOnly})).find(p=>p.workspaceUri===f.uri.toString());
 if(!project)throw new Blocked("not-linked");
 const root=f.uri.fsPath,ui=new ReviewUi(s,root,project);
 if(statusOnly){
   const view=await preview(s,root,project);await ui.review(view.plan,view.conflicts,true);return;
 }
 const result=await s.engine(root,ui).sync(project,name);
 if(result.status==="blocked")throw new Blocked(result.reason);
 if(result.status!=="cancelled" && s.settings.ignoreTarget!=="none"){
   const target=s.settings.ignoreTarget;
   const allowed=target!=="gitignore" || await v.window.showWarningMessage("Update the managed block in the workspace .gitignore? This edits a client file.","Update")==="Update";
   if(allowed)await withLock(s.storage,async()=>{
     const prefix=await workspacePrefix(root);
     if(prefix===undefined){
       const key="nonGit."+project.id;if(!s.ctx.globalState.get(key)){void v.window.showInformationMessage("Folder is outside Git. Ignore rules were skipped.");await s.ctx.globalState.update(key,true);}return;
     }
     const view=await preview(s,root,project);
     const entries=computeEntries(view.plan.items.map(i=>i.dest),s.settings.patterns,view.tracked,prefix);
     await applyIgnore(root,target,entries,join(s.storage,"backups",project.id,randomUUID()));
   });
 }
 const descriptions={"up-to-date":"Already up to date",pulled:"Workspace pulled",synced:"Changes synced",cancelled:"Review cancelled","pulled-not-pushed":"Pulled changes, but publication failed"};
 const message=descriptions[result.status]+(result.skipped.length?" · "+result.skipped.length+" skipped":"");
 if(result.status==="pulled-not-pushed")void v.window.showWarningMessage(message+" · "+result.detail);
 else void v.window.showInformationMessage(message);
 if(name==="sync" && (result.status==="synced" || result.status==="pulled") && ui.acceptedAi && s.settings.ai.analyzeAfterSync){
   try{
     await runConsistencyAnalysis(s,root,project.profileId);
   }catch{
     void v.window.showWarningMessage("Sync finished. Consistency analysis could not complete.");
   }
 }
}
