import { validateDestPath } from "../core/paths";

export function untrackCommand(dest: string, shell: "powershell" | "posix"): string {
  validateDestPath(dest);
  if (/[\p{Cc}\p{Cf}]/u.test(dest)) throw new Error("Path contains terminal control characters");
  const argument = shell === "powershell"
    ? dest.replace(/['\u2018\u2019\u201A\u201B]/g, "$&$&")
    : dest.replaceAll("'", "'\\''");
  return "git --literal-pathspecs rm --cached -- '" + argument + "'";
}
