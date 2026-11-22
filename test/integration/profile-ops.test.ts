import {it,expect} from "vitest";
import {developer} from "../helpers/developer";
import {rawClone,createRemote} from "../helpers/remote";
import {createProfileAndPush,linkProject,unlinkProject} from "../../src/core/profile-ops";
import {listProfiles} from "../../src/core/profiles";

it("publishes two concurrent creations and rejects duplicate ids",async()=>{
 const remote=await createRemote(),a=await developer("alice",remote),b=await developer("bob",remote);
 await Promise.all([createProfileAndPush(a.storage,a.repo,remote,"alpha","",[]),createProfileAndPush(b.storage,b.repo,remote,"beta","",[])]);
 const check=await rawClone(remote);expect(await listProfiles(check.dir)).toEqual(["alpha","beta"]);
 await expect(createProfileAndPush(a.storage,a.repo,remote,"beta","",[])).rejects.toThrow();
});
it("links an empty baseline then unlinks without disturbing workspace files",async()=>{
 const remote=await createRemote(),d=await developer("alice",remote);await d.state.removeProject(d.project.id);
 await createProfileAndPush(d.storage,d.repo,remote,"main","",[]);
 const p=await linkProject(d.storage,d.state,d.repo,d.project.workspaceUri,"main");
 expect(await d.state.listProjects()).toEqual([p]);expect(await d.baseline()).toMatchObject({baseCommit:null,profileId:"main",files:{}});
 await d.write("AGENTS.md","mine");await unlinkProject(d.storage,d.state,p);
 expect(await d.state.listProjects()).toEqual([]);expect((await d.baseline()).profileId).toBe("");expect(await d.read("AGENTS.md")).toBe("mine");
});
