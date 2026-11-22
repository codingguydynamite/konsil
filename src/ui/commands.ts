import {syncCommand} from "./sync-command";
import {analyzeConsistencyCommand} from "./consistency-command";
import {setApiKey} from "./ai-services";
import * as v from "vscode";
import * as fs from "node:fs/promises";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {createProfileAndPush,linkProject,unlinkProject,Blocked,withLock} from "../core/profile-ops";
import {listProfiles} from "../core/profiles";
import {applyIgnore} from "../core/ignore";
import {validateRemoteUrl,runGit} from "../git/git";
import type {BlockReason} from "../core/types";
import {folder,type Services} from "./services";
const ui=v.window;
const config=()=>v.workspace.getConfiguration("privateAiConfig");

export async function showBlocked(s:Services,reason:BlockReason){
 const messages:Record<BlockReason,string>={
  "locked":"Another Private AI Config operation is running. Try again after it finishes.",
  "not-connected":"Connect a private repository to continue.",
  "not-linked":"Link this workspace folder to a profile to continue.",
  "clone-busy":"Finish the merge or rebase in the private clone to continue.",
  "clone-wrong-branch":"Switch the private clone to the configured branch to continue.",
  "clone-dirty":"The private clone has uncommitted changes.",
  "clone-unpushed":"The private clone has commits that still need to be pushed.",
  "offline":"The private repository could not be reached. Check the connection and retry.",
  "auth":"Git could not authenticate to the private repository. Check your Git credentials and retry."
 };
 const actions:Partial<Record<BlockReason,string[]>>={
  "not-connected":["Connect"],"not-linked":["Link project"],"clone-busy":["Open repository"],
  "clone-wrong-branch":["Open repository"],"clone-dirty":["Open repository","Back up and discard"],
  "clone-unpushed":["Retry push","Discard local commits"]};
 const action=await ui.showWarningMessage(messages[reason],...(actions[reason]??[]));
 if(action==="Connect")return v.commands.executeCommand("privateAiConfig.connectRepository");
 if(action==="Link project")return v.commands.executeCommand("privateAiConfig.linkProject");
 if(action==="Open repository")return openRepo(s);
 if(!action)return;
 if(action==="Discard local commits" && await ui.showWarningMessage("Archive the local clone and reconnect? Workspace files stay in place and can be published in the next sync.",{modal:true},"Discard")!=="Discard")return;
 await withLock(s.storage,async()=>{
   if(await s.repo.preflight(s.settings.remote)!==reason)return;
   const backup=join(s.storage,"backups","_clone",randomUUID());
   if(action==="Retry push"){if(await s.repo.push()!=="ok")throw new Error("Push failed");}
   if(action==="Back up and discard")await s.repo.backupAndDiscard(backup);
   if(action==="Discard local commits"){
     await fs.mkdir(join(s.storage,"backups","_clone"),{recursive:true});
     await fs.rename(s.repo.repoDir,backup);await s.repo.connect(s.settings.remote);
   }
 });
}
function openRepo(s:Services){return v.commands.executeCommand("vscode.openFolder",v.Uri.file(s.repo.repoDir),true);}
export async function command(name:string,s:Services){
 const {settings,repo,state,storage}=s;
 switch(name){
 case "sync":case "pull":case "showStatus":return syncCommand(name,s);
 case "setApiKey":return setApiKey(s.ctx);
 case "analyzeConsistency":return analyzeConsistencyCommand(s);
 case "openRepository": return openRepo(s);
 case "connectRepository":{
   const remote=await ui.showInputBox({prompt:"Private Git repository URL or local path",value:settings.remote,
    validateInput:x=>{try{validateRemoteUrl(x);return undefined;}catch{return "Enter a supported remote without embedded credentials";}}});
   if(!remote)return;
   return withLock(storage,async()=>{
     if(await repo.isCloned()){
       const origin=await runGit(["remote","get-url","origin"],{cwd:repo.repoDir});
       if(origin.stdout.trim()!==remote){await ui.showWarningMessage("Disconnect the current repository first.");return;}
     }
     let identity;
     if((await runGit(["config","--get","user.name"],{cwd:storage})).code && (await runGit(["config","--get","user.email"],{cwd:storage})).code){
       const name=await ui.showInputBox({prompt:"Git author name for the private clone"});if(!name)return;
       const email=await ui.showInputBox({prompt:"Git author email for the private clone"});if(!email)return;
       identity={name,email};
     }
     await repo.connect(remote,identity);await config().update("repositoryUrl",remote,v.ConfigurationTarget.Global);
     void ui.showInformationMessage("Private repository connected.");
   });
 }
 case "disconnectRepository":{
   if(await ui.showWarningMessage("Remove the private clone from this machine? Project links and baselines are kept.",{modal:true},"Disconnect")!=="Disconnect")return;
   return withLock(storage,async()=>{
     const reason=await repo.preflight(settings.remote);if(reason)throw new Blocked(reason);
     await fs.rm(repo.repoDir,{recursive:true});await config().update("repositoryUrl","",v.ConfigurationTarget.Global);
   });
 }
 case "createProfile":{
   const id=await ui.showInputBox({prompt:"New profile ID",validateInput:x=>/^[a-z0-9][a-z0-9-]{0,62}$/.test(x)?undefined:"Use lowercase letters, digits or hyphens"});if(!id)return;
   const description=await ui.showInputBox({prompt:"Profile description"});if(description===undefined)return;
   const profiles=await listProfiles(repo.repoDir);
   const parents=profiles.length?await ui.showQuickPick(profiles,{canPickMany:true,placeHolder:"Choose shared profiles to extend"}):[];
   if(parents)await createProfileAndPush(storage,repo,settings.remote,id,description,parents);
   return;
 }
 case "linkProject":case "unlinkProject":{
   const f=await folder();if(!f)return;
   const uri=f.uri.toString();
   if(name==="linkProject"){
     const reason=await repo.preflight(settings.remote);if(reason)throw new Blocked(reason);
     const id=await ui.showQuickPick(await listProfiles(repo.repoDir),{placeHolder:"Link this workspace folder to a profile"});if(!id)return;
     await linkProject(storage,state,repo,uri,id);
     if(await ui.showInformationMessage("Project linked. Sync now?","Sync")==="Sync")await v.commands.executeCommand("privateAiConfig.sync");
   }else{
     const p=(await state.listProjects()).find(p=>p.workspaceUri===uri);if(!p)throw new Blocked("not-linked");
     const answer=await ui.showWarningMessage("Unlink this project? Workspace files stay in place.",{modal:true},"Keep ignore block","Remove ignore block");
     if(!answer)return;
     await unlinkProject(storage,state,p,async()=>{if(answer==="Remove ignore block")await applyIgnore(f.uri.fsPath,settings.ignoreTarget,[],join(storage,"backups",p.id,randomUUID()));});
   }
   return;
 }
 default:return ui.showInformationMessage("Private AI Config: "+name+" is not implemented yet.");
 }
}
