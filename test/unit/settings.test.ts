import {it,expect} from "vitest";
import {readSettings} from "../../src/ui/settings";
it("reads scoped settings and maps defaults",()=>{
 const values:Record<string,unknown>={"ai.enabled":true,"sync.maxRetries":2,"repositoryUrl":"local"};
 const s=readSettings({get:<T>(key:string,fallback:T)=>(values[key]??fallback) as T});
 expect(s).toMatchObject({remote:"local",branch:"main",maxRetries:2,ignoreTarget:"exclude",ai:{enabled:true,timeoutSeconds:120}});
 expect(s.patterns).toContain(".claude/");
});
