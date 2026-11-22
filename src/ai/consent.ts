export function parseAiEndpoint(baseUrl: string): URL | undefined {
  try {
    const endpoint = new URL(baseUrl);
    if ((endpoint.protocol === "http:" || endpoint.protocol === "https:") &&
        !endpoint.username && !endpoint.password) return endpoint;
  } catch {
    // Error messages from URL parsing can include the original URL.
  }
}

export function isLocalEndpoint(baseUrl: string): boolean {
  const host = parseAiEndpoint(baseUrl)?.hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

export function needsConsent(baseUrl: string, stored: string | undefined): boolean {
  return !isLocalEndpoint(baseUrl) && baseUrl !== stored;
}
