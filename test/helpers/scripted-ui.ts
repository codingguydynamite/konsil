import type { ConflictData, Decision, SyncPlan, SyncUi } from "../../src/core/types";
export class ScriptedUi implements SyncUi {
  plan?: SyncPlan;
  conflicts: ConflictData[]=[];
  answer: (plan:SyncPlan, conflicts:ConflictData[])=>Decision[]|undefined|Promise<Decision[]|undefined> =
    plan=>plan.items.filter(i=>i.needsDecision).map(i=>({dest:i.dest,choice:"skip"}));
  async review(plan:SyncPlan,conflicts:ConflictData[]){
    this.plan=plan;this.conflicts=conflicts;return this.answer(plan,conflicts);
  }
}
