// Lets Node run the app's TypeScript files, which import each other without ".ts".
import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    const local = specifier.startsWith("./") || specifier.startsWith("../");
    return next(local && !/\.\w+$/.test(specifier) ? `${specifier}.ts` : specifier, context);
  },
});
