interface Configuration { get<T>(name:string,fallback:T):T }
export function readSettings(config:Configuration){
 const get=config.get.bind(config);
 return {remote:get("repositoryUrl",""),branch:get("defaultBranch","main"),patterns:get("managedPatterns",["AGENTS.md","CLAUDE.md","GEMINI.md",".cursorrules",".windsurfrules",".clinerules",".github/copilot-instructions.md",".claude/",".codex/",".cursor/",".cline/"]),
 excludes:get<string[]>("excludePatterns",[]),ignoreTarget:get<"exclude"|"gitignore"|"none">("ignoreTarget","exclude"),
 backupRetention:get("backupRetention",10),maxRetries:get("sync.maxRetries",3),
 afterGitChange:get<"off"|"review"|"pull">("sync.afterGitChange","off"),ai:{
 enabled:get("ai.enabled",false),baseUrl:get("ai.baseUrl",""),model:get("ai.model",""),temperature:get("ai.temperature",0.1),
 timeoutSeconds:get("ai.timeoutSeconds",120),maxContextTokens:get("ai.maxContextTokens",8000),
 analyzeAfterSync:get("ai.analyzeAfterSync",false),includeProjectContext:get("ai.includeProjectContext",false)}};
}
export type Settings=ReturnType<typeof readSettings>;
