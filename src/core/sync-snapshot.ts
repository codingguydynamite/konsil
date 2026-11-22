import { readFile } from "node:fs/promises";
import { effectiveFiles } from "./profiles";
import { validateDestPath, resolveInside } from "./paths";
import { scanWorkspace, isExcludedName, matchesPattern } from "./scanner";
import { contentHash,isBinary,normalizeEol } from "./hash";
import { buildPlan } from "./planner";
import { isValidJson,mergeText } from "./merge";
import { scanSecrets } from "./secrets";
import type { Baseline,ConflictData } from "./types";
import type { StateStore } from "./state";

export interface EngineSettings {
  workspaceRoot?:string; storage: string; remote: string; patterns: string[]; excludes: string[]; backupRetention?: number; maxRetries?: number;
}
export type Tracked = (dest:string)=>boolean|Promise<boolean>;
export const asText=(bytes:Uint8Array)=>Buffer.from(normalizeEol(bytes)).toString("utf8");

export async function snapshot(root:string,repo:string,baseline:Baseline,profile:string,
  settings:EngineSettings,isTracked:Tracked,state:StateStore,skipped:Set<string>) {
  const profileFiles=await effectiveFiles(repo,profile,(dest)=>skipped.add(dest));
  const extraDests=[...new Set([...Object.keys(baseline.files),...profileFiles.map(f=>f.dest)])];
  const scan=await scanWorkspace(root,{...settings,extraDests,isTracked});
  if(scan.skipped.some(s=>s.reason==="file-limit")) throw new Error("Workspace scan file limit reached");
  for(const s of scan.skipped) skipped.add(s.dest);
  for(const dest of extraDests){
    validateDestPath(dest);
    const parts=dest.split("/");
    if(parts.some(p=>p.toLowerCase()==="node_modules" || isExcludedName(p)) || matchesPattern(dest,settings.excludes) ||
       scan.skipped.some(s=>dest.startsWith(s.dest+"/")) || await isTracked(dest)) skipped.add(dest);
  }
  const remote=new Map<string,{hash:string;binary:boolean;origin:string;bytes:Uint8Array}>();
  for(const f of profileFiles){
    if(skipped.has(f.dest))continue;
    const bytes=await readFile(await resolveInside(repo,f.repoPath));
    if(bytes.length>1024*1024){skipped.add(f.dest);continue;}
    remote.set(f.dest,{bytes,origin:f.origin,hash:contentHash(bytes),binary:isBinary(bytes)});
  }
  const files=Object.fromEntries(Object.entries(baseline.files).filter(([d])=>!skipped.has(d)));
  for(const dest of skipped)scan.files.delete(dest);
  const baseBinary=new Set<string>(),blobs=new Map<string,Uint8Array>();
  for(const [dest,entry] of Object.entries(files)){
    const bytes=await state.getBlob(entry.hash);
    if(bytes){blobs.set(dest,bytes);if(isBinary(bytes))baseBinary.add(dest);}
  }
  const plan=buildPlan({baseline:{...baseline,files},local:scan.files,remote,linkedProfile:profile,baseBinary});
  const conflicts:ConflictData[]=[],merged=new Map<string,Uint8Array>();
  for(const item of plan.items){
    const dest=item.dest;
    const local=item.local===undefined?undefined:await readFile(await resolveInside(root,dest));
    if(local && contentHash(local)!==item.local)throw new Error("Workspace changed during scan");
    const right=remote.get(dest)?.bytes,base=blobs.get(dest);
    const conflict:ConflictData={dest,kind:item.conflictKind??"content",local,remote:right,base};
    if(item.action==="MERGE" && local && right){
      const result=base?await mergeText(asText(local),asText(base),asText(right)):undefined;
      if(result?.clean && (!dest.toLowerCase().endsWith(".json") || isValidJson(result.text))){
        item.action="MERGED";
        item.warnings=scanSecrets(result.text).map(hit=>hit.rule+" on line "+hit.line);
        item.needsDecision=item.origin!==profile || item.warnings.length>0;
        merged.set(dest,Buffer.from(result.text));
      }else{
        item.action="CONFLICT";item.conflictKind="content";item.needsDecision=true;
        if(result && !result.clean){conflict.segments=result.segments;conflict.markerText=result.markerText;}
      }
    }
    if(item.action==="CONFLICT"){
      if(item.conflictKind==="add-add" && local && right && !isBinary(local) && !isBinary(right)){
        const result=await mergeText(asText(local),"",asText(right));
        if(!result.clean){conflict.segments=result.segments;conflict.markerText=result.markerText;}
      }
      conflicts.push(conflict);
    }
    if(local && ["UPDATE_REPO","ADD_TO_REPO"].includes(item.action) && !isBinary(local)){
      item.warnings=scanSecrets(asText(local)).map(hit=>hit.rule+" on line "+hit.line);
      if(item.warnings.length)item.needsDecision=true;
    }
  }
  return {plan,conflicts,merged,remote};
}
