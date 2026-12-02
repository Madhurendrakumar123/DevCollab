// The specs only read process.env; declare just that so the client does not need @types/node.
declare const process: { env: Record<string, string | undefined> };
