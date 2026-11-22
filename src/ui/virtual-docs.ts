import * as v from "vscode";
import {randomUUID} from "node:crypto";
const documents=new Map<string,string>();
export function installDocuments(ctx:v.ExtensionContext){
 ctx.subscriptions.push(v.workspace.registerTextDocumentContentProvider("pacm",{provideTextDocumentContent:uri=>documents.get(uri.toString())??""}),
 v.workspace.onDidCloseTextDocument(doc=>documents.delete(doc.uri.toString())));
}
export function document(name:string,text:string){
 const uri=v.Uri.from({scheme:"pacm",path:"/"+randomUUID()+"/"+name});
 documents.set(uri.toString(),text);return uri;
}
export async function showDiff(dest:string,left:string,right:string,title:string){
 const leftDoc=document(dest,left),rightDoc=document(dest,right);
 try{
   await v.commands.executeCommand("vscode.diff",leftDoc,rightDoc,title,{preview:true});
 }catch(error){
   documents.delete(leftDoc.toString());
   documents.delete(rightDoc.toString());
   throw error;
 }
}
