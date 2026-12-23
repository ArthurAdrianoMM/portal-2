/** The server this page came from, read from the address in the OpenAPI document. */

export const hostOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

/** Served from this computer, or hosted (PUBLIC_URL, docs/HOSTING.md). The same app; only the wording changes. */
export const isLoopback = (url: string): boolean => {
  try {
    return ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(url).hostname);
  } catch {
    return true;
  }
};

/** Where assistants connect. The API's address is `<origin>/api`; MCP is next to it. */
export const mcpUrl = (serverUrl: string): string => new URL('/mcp', new URL(serverUrl, location.href)).href;
