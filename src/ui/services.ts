import * as vscode from "vscode";
import {join} from "node:path";
import {StateStore} from "../core/state";
import {PrivateRepo} from "../git/private-repo";
import {SyncEngine} from "../core/sync-engine";
import {listTracked} from "../core/ignore";
import {readSettings} from "./settings";
import type {SyncUi} from "../core/types";
export function services(ctx:vscode.ExtensionContext){
 const storage=ctx.globalStorageUri.fsPath,state=new StateStore(storage);
 const settings=readSettings(vscode.workspace.getConfiguration("privateAiConfig"));
 const repo=new PrivateRepo(join(storage,"repo"),settings.branch);
 const engine=(root:string,ui:SyncUi)=>new SyncEngine(state,repo,{...settings,storage,workspaceRoot:root},ui,async dest=>(await listTracked(root)).has(dest));
 return {ctx,storage,state,settings,repo,engine};
}
export type Services=ReturnType<typeof services>;
export async function folder(){
 const folders=vscode.workspace.workspaceFolders;
 if(folders?.length===1)return folders[0];
 return vscode.window.showWorkspaceFolderPick({placeHolder:"Choose the workspace folder"});
}
