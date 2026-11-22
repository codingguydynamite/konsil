import { publish, type PublishChoice } from "./sync-publish";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { StateStore } from "./state";
import { PrivateRepo } from "../git/private-repo";
import { acquireLock } from "./lock";
import { applyToWorkspace,type WorkspaceOp } from "./apply";
import { snapshot,type EngineSettings,type Tracked } from "./sync-snapshot";
import { contentHash,isBinary,normalizeEol } from "./hash";
import { readIfExists } from "./fsx";
import { resolveInside } from "./paths";
import { pruneBackups } from "./backup";
import type { Project, SyncResult, SyncUi } from "./types";

export class SyncEngine {
  constructor(private state:StateStore, private repo:PrivateRepo, private settings:EngineSettings,
    private ui:SyncUi,private isTracked:Tracked){}
  async sync(project:Project,mode:"pull"|"sync"):Promise<SyncResult>{
    if(this.state.projectIdFor(project.workspaceUri)!==project.id)throw new Error("Project identity mismatch");
    const lock=await acquireLock(this.settings.storage);
    if(!lock)return {status:"blocked",reason:"locked"};
    try {
      const reason=await this.repo.preflight(this.settings.remote);
      if(reason)return {status:"blocked",reason};
      const skipped=new Set<string>();
      for(let round=0;round<(this.settings.maxRetries??3);round++){
        const tip=await this.repo.fetchAndFastForward();
        if(typeof tip!=="string")return tip;
        const choices=new Map<string,PublishChoice>();
        const result=await this.pull(project,tip,skipped,round===0,choices);
        if(mode==="pull" || result.status==="cancelled")return result;
        const outcome=await publish(this.repo,this.state,project,tip,choices,skipped,this.isTracked,this.settings.workspaceRoot);
        if(outcome==="empty")return result;
        if(outcome!=="retry")return outcome;
      }
      const latest=await this.repo.fetchAndFastForward();
      if(typeof latest!=="string")return latest;
      return {status:"pulled-not-pushed",detail:"Remote kept moving",skipped:[...skipped]};
    } finally {await lock.release();}
  }

  private async pull(project:Project,tip:string,skipped:Set<string>,first:boolean,publishChoices:Map<string,PublishChoice>):Promise<SyncResult>{
    const root=this.settings.workspaceRoot??fileURLToPath(project.workspaceUri), baseline=await this.state.readBaseline(project.id);
    const {plan,conflicts,merged,remote}=await snapshot(root,this.repo.repoDir,baseline,project.profileId,
      this.settings,this.isTracked,this.state,skipped);
    const changed=plan.items.some(i=>i.action!=="NONE");
    const review=changed && (first || plan.items.some(i=>i.needsDecision));
    const decisions=review?await this.ui.review(plan,conflicts):[];
    if(!decisions)return {status:"cancelled",skipped:[...skipped]};
    const choices=new Map(decisions.map(d=>[d.dest,d]));
    const ops:WorkspaceOp[]=[];
    for(const item of plan.items){
      const {dest,action}=item;
      const d=choices.get(dest);
      if(item.needsDecision && !d)throw new Error("Missing review decision");
      if(d?.choice==="skip"){skipped.add(dest);continue;}
      const choice=d?.choice ?? (action==="MERGED"?"merged":action.endsWith("_WORKSPACE")?"theirs":"mine");
      if(choice==="mine"){
        publishChoices.set(dest,{hash:item.local,target:d?.target});continue;
      }
      const bytes=choice==="theirs"?remote.get(dest)?.bytes:(d?.mergedContent??merged.get(dest));
      if(choice==="merged" && !bytes)throw new Error("Missing resolved content");
      publishChoices.set(dest,{hash:bytes && contentHash(bytes),target:d?.target});
      if(bytes===undefined && item.local===undefined)continue;
      const current=await readIfExists(await resolveInside(root,dest));
      if((current && contentHash(current))!==item.local || await this.isTracked(dest))throw new Error("Workspace changed during review");
      ops.push(bytes===undefined?{dest,delete:true}:{dest,write:bytes});
    }
    const projectBackupDir=join(this.settings.storage,"backups",project.id);
    const result=await applyToWorkspace(root,ops,{projectBackupDir,runId:Date.now()+"-"+randomUUID(),patterns:this.settings.patterns});
    if(result.failed)throw new Error("Apply failed at "+result.failed.dest+". Verified paths: "+result.applied.join(", "));
    const files=Object.fromEntries(Object.entries(baseline.files).filter(([dest])=>skipped.has(dest)));
    for(const [dest,file] of remote){
      if(skipped.has(dest))continue;
      const hash=await this.state.putBlob(isBinary(file.bytes)?file.bytes:normalizeEol(file.bytes));
      Object.defineProperty(files,dest,{value:{hash,origin:file.origin},enumerable:true,configurable:true,writable:true});
    }
    await this.state.writeBaseline({...baseline,profileId:project.profileId,baseCommit:tip,files});
    await pruneBackups(projectBackupDir,this.settings.backupRetention??10);
    return {status:changed?"pulled":"up-to-date",commit:tip,skipped:[...skipped]};
  }
}
