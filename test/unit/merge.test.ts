import { expect,it } from "vitest";
import { assemble, mergeText, isValidJson } from "../../src/core/merge";

it("combines independent sections", async()=>{
  const base="one\nmiddle\nthree\n";
  expect(await mergeText(base.replace("one","A"),base,base.replace("three","B"))).toEqual({clean:true,text:"A\nmiddle\nB\n"});
});
it("preserves markdown and two ordered diff3 conflicts",async()=>{
  const middle="\n=======\nunchanged\nmore\n";
  const body=(a:string,b:string)=>a+middle+b+"\n";
  const result=await mergeText(body("L","LL"),body("B","BB"),body("R","RR"));
  expect(result.clean).toBe(false);
  if(result.clean) throw new Error("Expected conflicts");
  expect(result.segments.filter(s=>s.type==="conflict")).toEqual([
    {type:"conflict",local:"L\n",base:"B\n",remote:"R\n"},
    {type:"conflict",local:"LL\n",base:"BB\n",remote:"RR\n"}
  ]);
  expect(assemble(result.segments,["L\n","LL\n"])).toBe(body("L","LL"));
  expect(result.markerText).toContain("<<<<<<< local\n");
});
it("supports add-add with an empty base",async()=>{
  const result=await mergeText("left\n","","right\n");
  expect(result).toMatchObject({clean:false,segments:[{type:"conflict",local:"left\n",base:"",remote:"right\n"}]});
});
it("validates merged JSON",()=>{expect(isValidJson("{}")).toBe(true);expect(isValidJson("{")).toBe(false);});
