import type { Command } from "commander";
export function printable(text: string) {
  return text.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, "�");
}
export function output(program: Command, command: string, result: object, human: string) {
  console.log(
    program.opts().format === "json" ? JSON.stringify({ command, ...result }, null, 2) : printable(human),
  );
}
