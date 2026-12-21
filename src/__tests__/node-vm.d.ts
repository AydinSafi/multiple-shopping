declare module 'node:vm' {
  export interface Context {
    [key: string]: unknown;
  }
  export function createContext(contextObject?: Record<string, unknown>): Context;
  export function runInContext(code: string, contextifiedObject: Context): unknown;
  const vm: {
    createContext: typeof createContext;
    runInContext: typeof runInContext;
  };
  export default vm;
}
