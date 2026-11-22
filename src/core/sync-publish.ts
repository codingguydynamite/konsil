import { fileURLToPath } from "node:url";
import { atomicWrite, readIfExists, removeIfExists } from "./fsx";
import { resolveInside } from "./paths";
import { contentHash,isBinary,normalizeEol } from "./hash";
import type { StateStore } from "./state";
import type { PrivateRepo } from "../git/private-repo";
import type { Decision,Project,SyncResult } from "./types";
import type { Tracked } from "./sync-snapshot";

export interface PublishChoice { hash?:string; target?:Decision["target"] }
export async function publish(repo:PrivateRepo,state:StateStore,project:Project,tip:string,
  choices:Map<string,PublishChoice>,skipped:Set<string>,isTracked:Tracked,workspaceRoot?:string):Promise<SyncResult|"retry"|"empty"> {
  const baseline=await state.readBaseline(project.id), root=workspaceRoot??fileURLToPath(project.workspaceUri);
  const writes=[];
  for(const [dest,choice] of choices){
    if(skipped.has(dest))continue;
    const base=Object.hasOwn(baseline.files,dest)?baseline.files[dest]:undefined;
    if(base?.hash===choice.hash)continue;
    const bytes=await readIfExists(await resolveInside(root,dest));
    if((bytes && contentHash(bytes))!==choice.hash || await isTracked(dest))throw new Error("Workspace changed after review");
    const foreign=base && base.origin!==project.profileId;
    if(foreign && (!choice.target || (!bytes && choice.target!=="origin")))throw new Error("Missing publication target");
    const origin=foreign && choice.target==="origin"?base.origin:project.profileId;
    const repoPath="profiles/"+origin+"/files/"+dest;
    const target=await resolveInside(repo.repoDir,repoPath);
    writes.push({dest,origin,repoPath,target,bytes:bytes && (isBinary(bytes)?bytes:normalizeEol(bytes))});
  }
  if(!writes.length)return "empty";
  for(const w of writes){
    if(w.bytes===undefined)await removeIfExists(w.target);
    else await atomicWrite(w.target,w.bytes);
    const actual=await readIfExists(w.target);
    if((actual && contentHash(actual))!==(w.bytes && contentHash(w.bytes)))throw new Error("Clone write verification failed");
  }
  const commit=await repo.commitPaths(writes.map(w=>w.repoPath),"pacm: sync "+project.profileId+" ("+writes.length+" files)");
  if(!commit)return "empty";
  let result;
  try { result=await repo.push(); } catch { result="error"; }
  if(result!=="ok"){
    const blocked=await repo.undoRunCommit(tip,commit);
    if(blocked)return blocked;
    return result==="rejected"?"retry":{status:"pulled-not-pushed",detail:"Git push failed",skipped:[...skipped]};
  }
  for(const w of writes){
    if(w.bytes===undefined)delete baseline.files[w.dest];
    else Object.defineProperty(baseline.files,w.dest,{value:{hash:await state.putBlob(w.bytes),origin:w.origin},enumerable:true,writable:true,configurable:true});
  }
  await state.writeBaseline({...baseline,baseCommit:commit});
  return {status:"synced",commit,skipped:[...skipped]};
}
